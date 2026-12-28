/* POST /api/ai  { task: "brief" | "command" | "repair" | "explain", ... }
 * Every reply carries `source: "Qwen"` and, when something was thrown away, `dropped: [...]`
 * so the browser can show exactly what the AI contributed. */
import { qwenConfigIssue, askQwen } from "../lib/qwen.mjs";
import { checkAccess } from "../lib/supabase.mjs";
import { TASKS, coerce, groundBrief, groundActions } from "../lib/tasks.mjs";
import { env } from "../lib/env.mjs";

const FAIL = {
  timeout: "Qwen took too long to answer.",
  network: "The server couldn’t reach Qwen.",
  json: "Qwen’s reply wasn’t valid JSON.",
  shape: "Qwen’s reply didn’t match the expected form.",
  config: "QWEN_BASE_URL is set incorrectly on the server.",
};
const httpFail = (s) => s === 401 || s === 403 ? `Qwen rejected the API key (HTTP ${s}). In Render Environment, verify QWEN_API_KEY is an active Model Studio key, and QWEN_BASE_URL matches the key's region, workspace and billing plan. Save and redeploy.`
  : s === 404 ? "Qwen didn’t recognise the model or URL (check QWEN_MODEL and QWEN_BASE_URL)."
  : s === 400 ? "Qwen rejected the request (HTTP 400). Check that QWEN_MODEL is an available text model supporting JSON responses."
  : s === 429 ? "Qwen is rate-limiting this key - check your provider quota and try later." : `Qwen returned an error (HTTP ${s}).`;

export async function handleAI(req, res, body) {
  if (!body || typeof body.task !== "string" || JSON.stringify(body).length > 60000) return res.status(400).json({ error: "Invalid request" });
  if (!Object.hasOwn(TASKS, body.task)) return res.status(400).json({ error: "Unknown task" });
  const issue = qwenConfigIssue();
  if (issue) return res.status(503).json({ error: issue, code: "not-configured" });
  const task = TASKS[body.task];
  const access = await checkAccess(req, body.task).catch(() => ({ ok: false, status: 502, error: "Couldn’t reach Supabase to check your login." }));
  if (!access.ok) return res.status(access.status).json({ error: access.error, code: "access" });

  const input = {
    text: String(body.text || "").slice(0, 1200),
    plan: Array.isArray(body.plan) ? body.plan.slice(0, 60) : [],
    rooms: Array.isArray(body.rooms) ? body.rooms.slice(0, 60) : [],
    rule: body.rule || {},
    plot: body.plot && typeof body.plot === "object" ? { width: Number(body.plot.width) || undefined, length: Number(body.plot.length) || undefined } : {},
  };
  let out;
  try {
    out = await askQwen({ system: task.system, user: task.user(input), maxTokens: task.maxTokens });
  } catch (err) {
    const msg = err.code === "http" ? httpFail(err.status) : FAIL[err.code] || "Qwen could not return a usable reply.";
    const code = err.code === "http" && [401, 403].includes(err.status) ? "provider-auth"
      : err.code === "http" && err.status === 429 ? "provider-rate-limit" : err.code || "error";
    return res.status(502).json({ error: msg, code, ...(err.code === "http" ? { providerStatus: err.status } : {}) });
  }
  const shaped = coerce(out, task.schema);
  const model = env("QWEN_MODEL") || "qwen-plus";
  if (!shaped) return res.status(502).json({ error: FAIL.shape, code: "shape" });

  if (body.task === "brief") {
    const { brief, dropped } = groundBrief(shaped, input.text);
    return res.status(200).json({ ...brief, dropped, source: "Qwen", model });
  }
  if (body.task === "command") {
    const names = input.plan.map((r) => r && r.name).filter(Boolean);
    const { actions, dropped } = groundActions(shaped.actions || [], names);
    if (Array.isArray(out.actions) && out.actions.length !== shaped.actions.length) dropped.push("An action had an invalid or unsupported format");
    const subject = shaped.subject && names.some((n) => n.toLowerCase() === shaped.subject.toLowerCase()) ? shaped.subject : undefined;
    let advice;
    if (shaped.answerKind === "advice" && typeof shaped.advice === "string") {
      const candidate = shaped.advice.trim();
      if (!/\d|\b(approved|compliant|complies|structurally safe|guarantee|code requires|must be)\b/i.test(candidate)) advice = candidate;
    }
    return res.status(200).json({ answerKind: shaped.answerKind, subject, actions, dropped, advice, source: "Qwen", model });
  }
  if (body.task === "repair") {
    const names = input.rooms.map((r) => r && r.name).filter(Boolean);
    const ideas = (shaped.ideas || []).slice(0, 3).map((i) => ({ why: String(i.why || "").slice(0, 200), actions: groundActions(i.actions || [], names).actions.slice(0, 6) })).filter((i) => i.actions.length);
    return res.status(200).json({ ideas, source: "Qwen", model });
  }
  // explain: strip any claim of approval/compliance the model slipped in anyway
  let text = String(shaped.text || "").slice(0, 600);
  if (/\b(approved|compliant|complies|code[- ]compliant|structurally safe|legal)\b/i.test(text)) text = text.replace(/[^.]*\b(approved|compliant|complies|code[- ]compliant|structurally safe|legal)\b[^.]*\.?/gi, "").trim();
  return res.status(200).json({ text, source: "Qwen", model });
}
