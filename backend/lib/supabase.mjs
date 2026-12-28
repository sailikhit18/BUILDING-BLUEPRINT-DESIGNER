/* Checks who is calling (Supabase access token) and records one AI request against their daily allowance. */
import { env } from "./env.mjs";
import { clientIP } from "./rate-limit.mjs";

const guestDays = new Map(); // ip -> { day, n }

export async function checkAccess(req, task) {
  const url = env("SUPABASE_URL").replace(/\/+$/, ""), anon = env("SUPABASE_ANON_KEY");
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  // Optional demo mode: let visitors who aren't logged in use Qwen, with a small per-IP daily allowance
  if (!token && env("AI_ALLOW_GUESTS") === "true") {
    const day = new Date().toISOString().slice(0, 10), ip = clientIP(req);
    const rec = guestDays.get(ip)?.day === day ? guestDays.get(ip) : { day, n: 0 };
    if (rec.n >= (Number(env("AI_GUEST_DAILY_LIMIT")) || 20)) return { ok: false, status: 429, error: "Today’s guest AI allowance is used up – log in for more." };
    rec.n++; guestDays.set(ip, rec);
    return { ok: true, who: "guest" };
  }
  if (!url || !anon) return { ok: false, status: 503, error: "Supabase isn’t connected on the server, so Qwen can’t check who you are." };
  if (!token) return { ok: false, status: 401, error: "Log in to use Qwen." };
  const signal = AbortSignal.timeout(6000);
  const who = await fetch(`${url}/auth/v1/user`, { signal, headers: { apikey: anon, Authorization: `Bearer ${token}` } });
  if (!who.ok) return [401, 403].includes(who.status) ? { ok: false, status: 401, error: "Your session has expired or belongs to a different Supabase project - log in again." } : { ok: false, status: 502, error: "Supabase login verification failed - try again shortly." };
  const quota = await fetch(`${url}/rest/v1/rpc/use_qwen_quota`, {
    method: "POST", signal: AbortSignal.timeout(6000),
    headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_task: task, p_limit: Number(env("AI_DAILY_LIMIT")) || 100 }),
  });
  if (!quota.ok) {
    console.warn("Supabase AI allowance check failed:", quota.status);
    return { ok: false, status: 500, error: "Couldn't check the AI allowance - verify the use_qwen_quota function and Qwen migration in the connected Supabase project." };
  }
  if ((await quota.json()) !== true) return { ok: false, status: 429, error: "Daily AI allowance used up – try again tomorrow." };
  return { ok: true, who: "user" };
}
