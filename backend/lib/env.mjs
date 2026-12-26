/* Reads backend/.env (KEY=value lines) for local runs. On Render the variables come from the dashboard,
 * and real environment variables always win over the file. */
import { readFileSync } from "node:fs";
export function loadEnv(url) {
  let text;
  try { text = readFileSync(url, "utf8"); } catch { return; }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith("#")) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
/** Trimmed setting, or "" */
export const env = (k) => String(process.env[k] ?? "").trim();
