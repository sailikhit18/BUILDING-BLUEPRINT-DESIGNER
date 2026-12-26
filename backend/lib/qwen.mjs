/* Qwen through Alibaba Cloud Model Studio's OpenAI-compatible endpoint.
 * QWEN_BASE_URL  e.g. https://dashscope-intl.aliyuncs.com/compatible-mode/v1  (must match the region of the key)
 * QWEN_API_KEY   the Model Studio API key (server only – never sent to the browser)
 * QWEN_MODEL     optional, default qwen-plus
 */
import { env } from "./env.mjs";

export const qwenConfigured = () => Boolean(env("QWEN_API_KEY") && env("QWEN_BASE_URL"));
export const lastCall = { at: 0, ok: null, status: 0, ms: 0, error: "" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Calls Qwen once (plus one retry on a timeout, 429 or 5xx) and returns the parsed JSON object. */
export async function askQwen({ system, user, maxTokens = 1400 }) {
  const base = env("QWEN_BASE_URL").replace(/\/+$/, "");
  if (!/^https:\/\//.test(base) && !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(base + "/")) throw Object.assign(new Error("QWEN_BASE_URL must start with https://"), { code: "config" });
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
      const response = await fetch(base + "/chat/completions", {
        method: "POST", body, signal: AbortSignal.timeout(22000),
        headers: { Authorization: "Bearer " + env("QWEN_API_KEY"), "Content-Type": "application/json" },
      });
      Object.assign(lastCall, { at: Date.now(), status: response.status, ms: Date.now() - t0 });
      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).slice(0, 300);
        lastErr = Object.assign(new Error(`Qwen HTTP ${response.status}`), { code: "http", status: response.status, detail });
        console.warn("Qwen HTTP", response.status);
        if (response.status === 429 || response.status >= 500) { await sleep(700); continue; }
        throw lastErr;
      }
      const data = await response.json();
      const text = data.choices?.[0]?.message?.content || "";
      const json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
      if (!json || typeof json !== "object" || Array.isArray(json)) throw Object.assign(new Error("Reply was not a JSON object"), { code: "shape" });
      Object.assign(lastCall, { ok: true, error: "" });
      return json;
    } catch (err) {
      lastErr = err.code ? err : Object.assign(err, { code: err.name === "TimeoutError" ? "timeout" : err instanceof SyntaxError ? "json" : "network" });
      Object.assign(lastCall, { at: Date.now(), ok: false, error: `${lastErr.code}: ${lastErr.message}`.slice(0, 200) });
      if (lastErr.code === "http" && !(lastErr.status === 429 || lastErr.status >= 500)) break;
      if (lastErr.code === "config") break;
      if (attempt === 0 && (lastErr.code === "timeout" || lastErr.code === "network")) { await sleep(500); continue; }
      if (attempt === 0 && lastErr.code === "json") continue;
    }
  }
  throw lastErr;
}
