/* Public settings for the browser. Only PUBLIC values: the Supabase URL and anon (publishable) key are meant
 * to be visible – row-level security in the database protects the data. The Qwen key is never sent. */
import { env } from "../lib/env.mjs";
import { qwenConfigured, qwenConfigIssue } from "../lib/qwen.mjs";
export function handleConfig(req, res) {
  const supabase = Boolean(env("SUPABASE_URL") && env("SUPABASE_ANON_KEY"));
  res.status(200).json({
    supabaseUrl: env("SUPABASE_URL"),
    supabaseAnonKey: env("SUPABASE_ANON_KEY"),
    aiEnabled: qwenConfigured() && (supabase || env("AI_ALLOW_GUESTS") === "true"),
    aiEndpoint: "/api/ai",
    aiProvider: qwenConfigured() ? "Qwen" : "",
    aiModel: qwenConfigured() ? (env("QWEN_MODEL") || "qwen-plus") : "",
    aiNeedsLogin: env("AI_ALLOW_GUESTS") !== "true",
    aiDiagnostic: qwenConfigIssue() || (!supabase && env("AI_ALLOW_GUESTS") !== "true" ? "Supabase configuration is required for signed-in AI." : ""),
  });
}
