/* Qwen through Alibaba Cloud Model Studio's OpenAI-compatible endpoint.
 * QWEN_BASE_URL  e.g. https://dashscope-intl.aliyuncs.com/compatible-mode/v1  (must match the region of the key)
 * QWEN_API_KEY   the Model Studio API key (server only – never sent to the browser)
 * QWEN_MODEL     optional, default qwen-plus
 */
import { env } from "./env.mjs";

// Accept either the provider's base URL or its complete chat-completions URL.
// Never guess a region, silently substitute a provider, or send a key to a redirect.
export function qwenEndpoint() {
  const raw = env("QWEN_BASE_URL").replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  const url = new URL(raw);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) ||
      url.username || url.password || url.search || url.hash) throw new Error("Invalid QWEN_BASE_URL");
  return raw + "/chat/completions";
}
export function qwenConfigIssue() {
  const key = env("QWEN_API_KEY");
  if (!key || /^sk-\.{3}$|^your[-_ ]|^<.+>$/i.test(key)) return "Set QWEN_API_KEY to your actual Model Studio API key in Render Environment.";
  if (!env("QWEN_BASE_URL")) return "Set QWEN_BASE_URL to the OpenAI-compatible endpoint from the same Qwen workspace and region as the key.";
  try { qwenEndpoint(); } catch { return "QWEN_BASE_URL must be a valid HTTPS OpenAI-compatible API URL, with no query or credentials."; }
  return "";
}
export const qwenConfigured = () => !qwenConfigIssue();
export const lastCall = { at: 0, ok: null, status: 0, ms: 0, error: "" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Calls Qwen once (plus one retry on a timeout, 429 or 5xx) and returns the parsed JSON object. */
export async function askQwen({ system, user, maxTokens = 1400 }) {
  const issue = qwenConfigIssue();
  if (issue) throw Object.assign(new Error(issue), { code: "config" });
  const endpoint = qwenEndpoint();
  const body = JSON.stringify({
    model: env("QWEN_MODEL") || "qwen-plus",
    response_format: { type: "json_object" },
    enable_thinking: false,
    temperature: 0, // the same request gives the same answer – no creative guessing
    top_p: 0.1,
    max_tokens: maxTokens,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
  });
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    try {
      const response = await fetch(endpoint, {
        method: "POST", body, signal: AbortSignal.timeout(22000),
        redirect: "error",
        headers: { Authorization: "Bearer " + env("QWEN_API_KEY"), "Content-Type": "application/json" },
      });
      Object.assign(lastCall, { at: Date.now(), status: response.status, ms: Date.now() - t0 });
      if (!response.ok) {
        // Do not expose upstream response bodies: they may contain request data or credentials.
        await response.body?.cancel().catch(() => {});
        throw Object.assign(new Error(`Qwen HTTP ${response.status}`), { code: "http", status: response.status });
      }
      const data = await response.json();
      const text = data.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text.trim()) throw Object.assign(new Error("Empty model reply"), { code: "shape" });
      const json = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""));
      if (!json || typeof json !== "object" || Array.isArray(json)) throw Object.assign(new Error("Reply was not a JSON object"), { code: "shape" });
      Object.assign(lastCall, { ok: true, error: "" });
      return json;
    } catch (err) {
      // DOMException.code is numeric and read-only; classify explicitly.
      const code = ["http", "config", "shape"].includes(err?.code) ? err.code :
        err?.name === "TimeoutError" || err?.name === "AbortError" ? "timeout" :
        err instanceof SyntaxError ? "json" : "network";
      lastErr = Object.assign(new Error(code === "http" ? `Qwen HTTP ${err.status}` : `Qwen ${code}`), { code, status: err.status });
      Object.assign(lastCall, { at: Date.now(), status: code === "http" ? err.status : 0, ms: Date.now() - t0, ok: false, error: lastErr.message });
      console.warn("Qwen request failed:", code, code === "http" ? err.status : "");
      // Never retry credentials, model names or malformed requests. Retry a transient failure once.
      if (attempt === 0 && (["timeout", "network", "json"].includes(code) || (code === "http" && (err.status === 429 || err.status >= 500)))) { await sleep(500); continue; }
      break;
    }
  }
  throw lastErr;
}
