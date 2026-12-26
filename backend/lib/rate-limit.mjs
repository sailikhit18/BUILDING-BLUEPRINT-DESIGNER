/* Simple per-IP limit (in memory) – a second guard beside the per-user daily allowance in Supabase. */
const hits = new Map();
export function clientIP(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim(); // Render puts the visitor's IP here
  return fwd || req.socket.remoteAddress || "unknown";
}
export function rateLimit(req, limit, windowMs) {
  const ip = clientIP(req), now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  if (list.length >= limit) { hits.set(ip, list); return false; }
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return true;
}
