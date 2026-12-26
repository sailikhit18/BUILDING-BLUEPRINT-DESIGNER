/* Blueprint Designer – optional settings.
 *
 * On Render (or with npm start) you don’t need to edit this file: /api/config reads the environment variables
 * (SUPABASE_URL, SUPABASE_ANON_KEY, QWEN_API_KEY) and turns the cloud features on automatically.
 *
 * For local testing against Supabase (e.g. `npx serve .`), you can paste the PUBLIC values here:
 *   supabaseUrl      Supabase → Project Settings → API → Project URL
 *   supabaseAnonKey  Supabase → Project Settings → API → anon / publishable key (safe in the browser: RLS protects the data)
 * Never put the service-role key or the Qwen key in this file.
 * Without server configuration the editor works locally, while AI requests report that Qwen is unavailable.
 */
window.BP_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  aiEndpoint: "", // set automatically by /api/config when the server has Qwen
};
