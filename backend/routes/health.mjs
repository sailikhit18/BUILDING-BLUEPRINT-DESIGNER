/* GET /api/health reports configuration and connectivity without issuing a paid AI request. */
import { env } from "../lib/env.mjs";
import { qwenConfigured, qwenConfigIssue, lastCall } from "../lib/qwen.mjs";

export async function handleHealth(req, res, url) {
  const out = {
    ok: false,
    server: { node: process.version, uptimeSec: Math.round(process.uptime()) },
    qwen: { configured: qwenConfigured(), endpointSet: Boolean(env("QWEN_BASE_URL")), keySet: Boolean(env("QWEN_API_KEY")), model: env("QWEN_MODEL") || "qwen-plus (default)",
      status: !qwenConfigured() ? "configuration-error" : lastCall.ok === true ? "last-request-succeeded" :
        [401, 403].includes(lastCall.status) ? "provider-authentication-failed" : lastCall.ok === false ? "last-request-failed" : "not-tested",
      diagnostic: qwenConfigIssue() || ([401, 403].includes(lastCall.status) ? "Verify the active Model Studio API key and its exact workspace/region/billing-plan endpoint in Render. A configured key is not necessarily valid." : undefined),
      lastCall: lastCall.at ? { ok: lastCall.ok, httpStatus: lastCall.status, ms: lastCall.ms, error: lastCall.error || undefined, secondsAgo: Math.round((Date.now() - lastCall.at) / 1000) } : "no AI request yet" },
    supabase: { urlSet: Boolean(env("SUPABASE_URL")), anonKeySet: Boolean(env("SUPABASE_ANON_KEY")), reachable: null, schema: null },
    aiDailyLimit: Number(env("AI_DAILY_LIMIT")) || 100,
    guestsMayUseAI: env("AI_ALLOW_GUESTS") === "true",
  };
  if (out.supabase.urlSet && out.supabase.anonKeySet) {
    try {
      const h = { apikey: env("SUPABASE_ANON_KEY") }, signal = AbortSignal.timeout(6000);
      const r = await fetch(`${env("SUPABASE_URL").replace(/\/+$/, "")}/auth/v1/health`, { headers: h, signal });
      out.supabase.reachable = r.ok;
      const t = await fetch(`${env("SUPABASE_URL").replace(/\/+$/, "")}/rest/v1/projects?select=id&limit=1`, { headers: h, signal: AbortSignal.timeout(6000) });
      out.supabase.schema = t.ok ? "projects table found" : `projects table missing – run database/schema.sql (HTTP ${t.status})`;
    } catch (e) { out.supabase.reachable = false; out.supabase.schema = String(e.message || e); }
  }
  out.ok = out.qwen.configured && out.supabase.reachable === true && out.supabase.schema === "projects table found";
  // Keep health lightweight and distinguish service configuration from a real provider response.
  out.aiVerified = out.qwen.configured && lastCall.ok === true;
  res.status(200).json(out);
}
