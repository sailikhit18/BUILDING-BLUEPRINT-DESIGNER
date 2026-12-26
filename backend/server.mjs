/* Blueprint Designer – web server for Render (or any Node 20+ host).
 *
 * One process serves the whole site:
 *   /               the static website in ../frontend
 *   GET  /api/config   public settings for the browser (Supabase URL + anon key, whether AI is on)
 *   GET  /api/health   deployment configuration check
 *   POST /api/ai       the Qwen proxy: checks the login and daily allowance, keeps the key secret
 *
 * No npm packages are needed. Settings come from environment variables (see backend/.env.example).
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./lib/env.mjs";
import { handleConfig } from "./routes/config.mjs";
import { handleHealth } from "./routes/health.mjs";
import { handleAI } from "./routes/ai.mjs";
import { rateLimit } from "./lib/rate-limit.mjs";

loadEnv(new URL("./.env", import.meta.url));

const ROOT = fileURLToPath(new URL("../frontend/", import.meta.url));
const PORT = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || "0.0.0.0";
const MAX_BODY = 64 * 1024;

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json",
};
const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

// A tiny response helper so the route files read like Express handlers: res.status(200).json({...})
function wrap(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (data) => {
    if (!res.headersSent) res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(data));
    return res;
  };
  return res;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error("Request too large"), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = normalize(join(ROOT, rel));
  if (!file.startsWith(ROOT) || file.split(sep).some((p) => p.startsWith(".") && p.length > 1)) return notFound(res);
  let info;
  try { info = await stat(file); } catch { return notFound(res); }
  if (info.isDirectory()) return serveStatic(req, res, rel.replace(/\/?$/, "/"));
  const type = TYPES[extname(file).toLowerCase()];
  if (!type) return notFound(res);
  const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
  res.setHeader("Content-Type", type);
  res.setHeader("ETag", etag);
  // HTML, scripts and styles are re-checked on every visit so a new deploy shows up at once; images are cached for a day
  res.setHeader("Cache-Control", /\.(jpg|jpeg|png|webp|svg|woff2|ico)$/i.test(file) ? "public, max-age=86400" : "no-cache");
  if (req.headers["if-none-match"] === etag) { res.statusCode = 304; return res.end(); }
  if (req.method === "HEAD") return res.end();
  res.end(await readFile(file));
}

async function notFound(res) {
  res.statusCode = 404;
  try {
    const page = await readFile(join(ROOT, "404.html"));
    res.setHeader("Content-Type", TYPES[".html"]);
    res.end(page);
  } catch { res.end("Not found"); }
}

const server = createServer(async (req, res) => {
  wrap(res);
  for (const [k, v] of Object.entries(SECURITY)) res.setHeader(k, v);
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;
  try {
    if (path.startsWith("/api/")) {
      if (path === "/api/config" && req.method === "GET") return handleConfig(req, res);
      if (path === "/api/health" && req.method === "GET") return await handleHealth(req, res, url);
      if (path === "/api/ai") {
        if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
        if (!rateLimit(req, 40, 60_000)) return res.status(429).json({ error: "Too many AI requests – wait a minute and try again." });
        const raw = await readBody(req);
        let body;
        try { body = JSON.parse(raw || "{}"); } catch { return res.status(400).json({ error: "Bad JSON" }); }
        return await handleAI(req, res, body);
      }
      return res.status(404).json({ error: "Unknown API route" });
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.statusCode = 405; return res.end(); }
    if (path === "/favicon.ico") return await serveStatic(req, res, "/css/plan.svg");
    return await serveStatic(req, res, path);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(err.status || 500).json({ error: err.status === 413 ? "Request too large" : "Server error" });
  }
});

server.listen(PORT, HOST, () => {
  const ai = process.env.QWEN_API_KEY ? `Qwen configured (${process.env.QWEN_MODEL || "qwen-plus"})` : "Qwen not configured";
  const db = process.env.SUPABASE_URL ? "Supabase on" : "Supabase off – accounts stay in this browser";
  console.log(`Blueprint Designer is running on http://localhost:${PORT}  ·  ${db}  ·  ${ai}`);
});
