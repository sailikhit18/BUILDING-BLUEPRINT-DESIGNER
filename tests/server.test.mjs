/* End-to-end test of backend/server.mjs with a fake Qwen and a fake Supabase.
 * The fake Qwen deliberately hallucinates; the test checks the server throws those parts away.
 * Run: node tests/server.test.mjs */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

let nextReply = {};
const calls = [];
const mock = createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c));
  req.on("end", () => {
    calls.push({ url: req.url, auth: req.headers.authorization, body });
    const json = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    if (req.url === "/v1/chat/completions") {
      if (req.headers.authorization !== "Bearer test-key") return json(401, { error: "bad key" });
      return json(200, { choices: [{ message: { content: JSON.stringify(nextReply) } }] });
    }
    if (req.url === "/auth/v1/user") return req.headers.authorization === "Bearer good-token" ? json(200, { id: "u1" }) : json(401, {});
    if (req.url.startsWith("/rest/v1/rpc/use_qwen_quota")) return json(200, true);
    if (req.url === "/auth/v1/health") return json(200, {});
    if (req.url.startsWith("/rest/v1/projects")) return json(200, []);
    json(404, {});
  });
}).listen(0);
const mockPort = mock.address().port;
const port = 8900 + Math.floor(Math.random() * 90);
const server = spawn(process.execPath, [fileURLToPath(new URL("../backend/server.mjs", import.meta.url))], {
  env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", QWEN_API_KEY: "test-key", QWEN_BASE_URL: `http://127.0.0.1:${mockPort}/v1`, QWEN_MODEL: "qwen-test",
    SUPABASE_URL: `http://127.0.0.1:${mockPort}`, SUPABASE_ANON_KEY: "anon", AI_ALLOW_GUESTS: "false" },
  stdio: ["ignore", "pipe", "pipe"],
});
await new Promise((r) => server.stdout.once("data", r));
const base = `http://127.0.0.1:${port}`;
const post = (body, token = "good-token") => fetch(base + "/api/ai", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
try {
  // config never leaks the Qwen key
  const cfg = await (await fetch(base + "/api/config")).json();
  assert.equal(cfg.aiEnabled, true); assert.equal(cfg.aiModel, "qwen-test");
  assert(!JSON.stringify(cfg).includes("test-key"));
  assert.equal(cfg.aiDiagnostic, "");
  // The unused image-model feature has been removed; it may not call a provider or reserve quota.
  const beforeRemoved = calls.length;
  assert.equal((await post({ task: "render" })).status, 400);
  assert.equal(calls.length, beforeRemoved);

  // login required
  let r = await post({ task: "brief", text: "3 bedrooms" }, null);
  assert.equal(r.status, 401);
  r = await post({ task: "brief", text: "3 bedrooms" }, "expired");
  assert.equal(r.status, 401);

  // grounding: a reply full of invented details
  const text = "30x40 east facing plot, 2BHK with attached bathrooms, pooja room in the north-east, kitchen 10x12, no dining room";
  nextReply = {
    plot: { width: 30, length: 40, evidence: "30x40" },
    bedrooms: { count: 3, evidence: "2BHK" },                         // wrong number → dropped
    bathrooms: { count: 2, evidence: "two bathrooms" },               // quote not in text → dropped
    rooms: [
      { type: "puja-room", zone: "north-east", evidence: "pooja room in the north-east" },   // ok
      { type: "kitchen", widthFt: 10, lengthFt: 12, evidence: "kitchen 10x12" },             // ok
      { type: "kitchen", widthFt: 14, lengthFt: 12, evidence: "kitchen 10x12" },             // 14 not in quote → dropped
      { type: "home-gym", evidence: "a large home gym" },                                     // invented → dropped
      { type: "ensuite", attachedTo: "every-bedroom", evidence: "attached bathrooms" },       // ok
      { type: "swimming-pool", evidence: "pool" },                                            // not an allowed type → dropped by schema
    ],
    exclude: [{ type: "dining", evidence: "no dining room" }, { type: "garage", evidence: "garage" }], // second has no negative → dropped
    entranceSide: { side: "east", evidence: "east facing" },
    adjacency: [{ a: "kitchen", b: "dining", want: "next-to", evidence: "kitchen next to dining" }], // not in text → dropped
    style: { value: "spacious", evidence: "luxury villa" },                                         // not in text → dropped
    madeUpField: "should vanish",
  };
  r = await post({ task: "brief", text });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const b = r.body;
  assert.equal(b.source, "Qwen"); assert.equal(b.model, "qwen-test");
  assert.deepEqual(b.plot, { width: 30, length: 40, evidence: "30x40" });
  assert.equal(b.bedrooms, undefined, "invented bedroom count must be dropped");
  assert.equal(b.bathrooms, undefined, "unquoted bathrooms must be dropped");
  assert.deepEqual(b.rooms.map((x) => x.type).sort(), ["ensuite", "kitchen", "puja-room"]);
  assert.equal(b.rooms.find((x) => x.type === "kitchen").widthFt, 10);
  assert.deepEqual(b.exclude.map((x) => x.type), ["dining"]);
  assert.equal(b.entranceSide.side, "east");
  assert.equal(b.adjacency.length, 0); assert.equal(b.style, undefined); assert.equal(b.madeUpField, undefined);
  assert(b.dropped.length >= 6, "dropped items are reported: " + b.dropped.join(" | "));
  // only the user's text went to Qwen (no tokens, no ids)
  const sent = JSON.parse(calls.filter((c) => c.url === "/v1/chat/completions").at(-1).body);
  assert.equal(sent.temperature, 0);
  assert(!JSON.stringify(sent).includes("good-token"));

  // commands: invented room names are removed
  nextReply = { answerKind: "edit", actions: [{ action: "resize_room", room: "Kitchen", direction: "bigger", amountFt: 2 }, { action: "move_room", room: "Ballroom", direction: "north" }] };
  r = await post({ task: "command", text: "make the kitchen bigger", plan: [{ name: "Kitchen" }, { name: "Bedroom 2" }], plot: { width: 30, length: 40 } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.actions.map((a) => a.room), ["Kitchen"]);
  assert.equal(r.body.dropped.length, 1);

  // explain: claims of approval are stripped
  nextReply = { text: "Your bathroom needs a door from the hallway. With that, the plan is fully code-compliant and approved." };
  r = await post({ task: "explain", rule: { id: "D" }, rooms: [] });
  assert(!/approved|compliant/i.test(r.body.text), r.body.text);

  // bad key → clear message
  const bad = spawn(process.execPath, [fileURLToPath(new URL("../backend/server.mjs", import.meta.url))], { env: { ...process.env, PORT: String(port + 1), HOST: "127.0.0.1", QWEN_API_KEY: "wrong", QWEN_BASE_URL: `http://127.0.0.1:${mockPort}/v1/chat/completions/`, SUPABASE_URL: `http://127.0.0.1:${mockPort}/`, SUPABASE_ANON_KEY: "anon" }, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((res) => bad.stdout.once("data", res));
  const rb = await fetch(`http://127.0.0.1:${port + 1}/api/ai`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer good-token" }, body: JSON.stringify({ task: "brief", text: "2 bedrooms" }) });
  const jb = await rb.json();
  assert.equal(rb.status, 502); assert.match(jb.error, /API key/);
  assert.equal(jb.code, "provider-auth"); assert.equal(jb.providerStatus, 401);
  assert.equal(calls.filter(call => call.url === "/v1/chat/completions" && call.auth === "Bearer wrong").length, 1);
  const hb = await (await fetch(`http://127.0.0.1:${port + 1}/api/health?qwen=1`)).json();
  assert.equal(hb.qwen.liveTest, undefined); assert.equal(hb.supabase.schema, "projects table found");
  assert.equal(hb.qwen.status, "provider-authentication-failed");
  assert.equal(hb.aiVerified, false); assert(!JSON.stringify(hb).includes("wrong"));
  bad.kill();

  // health with a working key
  const beforeHealth = calls.filter(call => call.url === "/v1/chat/completions").length;
  const h = await (await fetch(base + "/api/health?qwen=1")).json();
  assert.equal(calls.filter(call => call.url === "/v1/chat/completions").length, beforeHealth);
  nextReply = { ok: true };
  assert.equal(h.supabase.reachable, true);
  assert.equal(h.qwen.status, "last-request-succeeded"); assert.equal(h.aiVerified, true);

  // static files: site, 404, no path escape
  assert.equal((await fetch(base + "/")).status, 200);
  assert.equal((await fetch(base + "/editor.html")).status, 200);
  const editorPage = await (await fetch(base + "/editor.html")).text();
  assert.match(editorPage, /data-3d-canvas/);
  assert.doesNotMatch(editorPage, /data-render-room|data-render-result|data-render-style/);
  assert.equal((await fetch(base + "/nope.html")).status, 404);
  assert.equal((await fetch(base + "/%2e%2e/backend/.env.example")).status, 404);
  assert.equal((await fetch(base + "/api/ai")).status, 405);
  console.log("Server test passed: login check, grounding dropped", b.dropped.length, "invented items, room names checked, approval claims stripped, key errors explained, static files safe.");
} finally {
  server.kill(); mock.close();
}
