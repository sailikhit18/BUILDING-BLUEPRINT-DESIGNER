# Connect Blueprint Designer to Supabase, Qwen and Render

This release serves the frontend and the Qwen API together as one Node web service. You can use your existing Supabase project and GitHub repository. Keep a backup of your repository before replacing its files.

## 1. Review your existing Supabase project

Select the existing project that contains your Blueprint Designer accounts and saved projects. In SQL Editor, run this read-only check:

```sql
select
  to_regclass('public.projects') is not null as projects_table,
  to_regclass('public.profiles') is not null as profiles_table,
  to_regclass('public.ai_usage') is not null as ai_usage_table,
  exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ai_usage'
      and column_name = 'provider') as qwen_provider_column,
  to_regprocedure('public.use_qwen_quota(text,integer)') is not null as qwen_function,
  to_regclass('public.designer_profiles') is not null as designer_profiles_table,
  to_regprocedure('public.delete_my_designer_account(text)') is not null as profile_function;
```

You previously reported all seven results as true after applying the profile migration. If this is the same project, do not rerun any migrations. Confirm its Project URL matches the one you plan to put in Render.

For a new, empty Supabase project, run the three files under `database/migrations` in filename order using SQL Editor. If upgrading a different existing project, inspect which migrations were already applied before running missing ones. Do not run the initial migration over an existing database without reviewing its state.

Get the Project URL and the publishable (or legacy anon) API key from Supabase. The publishable/anon key is public and subject to RLS. Never use a service-role or secret key as `SUPABASE_ANON_KEY`.

## 2. Prepare your existing GitHub repository

1. Extract the ZIP. Open its inner `blueprint-designer` folder. It contains `package.json`, `render.yaml`, `frontend`, `backend` and `database`.
2. In your existing GitHub checkout, create a branch for this update. Copy the contents of the extracted folder into the repository's application root. Retain the repository's `.git` directory and review any existing local changes first.
3. Inspect the changed files. Do not commit API keys, `backend/.env`, or other secrets. Commit and push your branch.
4. Run `npm.cmd test` on Windows, or `npm test` on macOS/Linux, from the folder containing `package.json`. Node 20 or newer is required. For a local site preview run `npm.cmd start` and open http://localhost:4173. AI needs the server credentials below.

## 3. Configure Render

Create a **Web Service** from the GitHub repository. If the repository contains multiple applications, set Render's Root Directory to the folder that directly contains `backend/server.mjs` and `package.json`. For an existing Render service, update the same service's repository/branch and root directory instead.

- Runtime: Node, version 22 recommended.
- Build command: `npm install`.
- Start command: `node backend/server.mjs`.
- Health check path: `/api/health`.

The server listens on Render's `PORT`. The supplied `render.yaml` is an alternative for creating a service through Render Blueprint. Do not create a duplicate if you already have the right Render service.

Add the following in **Render → your service → Environment**. Use the values from your own projects:

| Variable | Value |
|---|---|
| SUPABASE_URL | Existing Supabase Project URL, without a trailing slash |
| SUPABASE_ANON_KEY | That project's publishable or legacy anon key |
| QWEN_API_KEY | Your Alibaba Cloud Model Studio API key, stored as a secret |
| QWEN_BASE_URL | Your key's matching region/workspace OpenAI-compatible base URL, ending in `/compatible-mode/v1` |
| QWEN_MODEL | Optional; defaults to `qwen-plus`. Select a text model enabled for your key with JSON output support. |
| AI_DAILY_LIMIT | Optional; default 100 requests per signed-in user in a rolling 24-hour period |
| AI_ALLOW_GUESTS | `false`, requiring a Supabase login for AI |

The server accepts the compatible-mode base URL or the complete /chat/completions URL and normalizes it. Use the exact endpoint from the Model Studio workspace; do not guess the region. Alibaba Cloud API keys are region-specific. Check the provider's current endpoint table and workspace settings. Qwen usage is subject to the provider's pricing and account limits.

Save the variables and deploy the commit containing this release. Changing a Render service can make it publicly reachable at its service URL. Keep the Qwen key out of GitHub and browser code.

## 4. Configure sign-in redirects

Copy the actual HTTPS Render URL, for example `https://YOUR-SERVICE.onrender.com`. In Supabase **Authentication → URL Configuration**, set the Site URL to that origin and add:

- `https://YOUR-SERVICE.onrender.com/login.html?confirmed=1`
- `https://YOUR-SERVICE.onrender.com/login.html?reset=1`
- `https://YOUR-SERVICE.onrender.com/login.html?oauth=1` if using OAuth.

Replace YOUR-SERVICE in every URL. Keep old Vercel redirect URLs if the old deployment is still in use. Configure the Email provider and email-confirmation setting according to your preference. OAuth providers also require their own Supabase configuration.

## 5. Verify end to end

1. In Render **Deploys**, open the deploy for the commit you pushed and wait until it is live.
2. Open `https://YOUR-SERVICE.onrender.com/api/health`. Check `qwen.configured`, `supabase.reachable` and `supabase.schema`. This checks configuration and the projects table, not the provider API key or quota function.
3. Sign in with an existing Supabase account, open a saved project, save an edit, and confirm it appears in a separate signed-in browser session.
4. Open **Use AI** and ask a question such as “What size is the living room?” using the exact room name on the canvas. A successful reply is labelled “Interpreted by Qwen”; measurements are calculated from the plan. Try renaming the same room, then use Undo.
5. If Qwen cannot respond, the chat displays an error rather than using an offline AI. In Render Logs check the request time. An authentication error suggests a wrong key or regional endpoint; a model error suggests a wrong or unavailable model; a quota error may indicate that the Supabase Qwen migration is missing or that the daily limit has been reached.

A configured badge indicates settings are present. Only a successful signed-in request confirms the provider call. AI suggestions and interpretations can still be wrong. Check the room list, dimensions and validation results. The six checks are preliminary geometric checks, not structural certification or local building approval. The optional AI photo-style render panel has been removed. The 3D geometry viewer works without any AI provider. For the confirmed HTTP 401 provider error, follow AI-FIX.md; a working provider key and matching endpoint are required.

References:
- https://render.com/docs/web-services
- https://render.com/docs/configure-environment-variables
- https://supabase.com/docs/guides/auth/redirect-urls
- https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope
