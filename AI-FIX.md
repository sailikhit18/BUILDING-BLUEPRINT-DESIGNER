# AI repair and deployment - read this first

No new Supabase project, migrations, API folder or Google OAuth setup is required.
This Render app already has real API routes in backend/routes and launches them
through backend/server.mjs. An api/ directory was only needed in the old Vercel
architecture.

## Confirmed live failure

The deployed site https://blueprint-designer.onrender.com/api/health reported:

- Supabase reachable: true; projects table found.
- Qwen configured: true; model qwen-plus.
- Last Qwen call failed with HTTP 401 Unauthorized.

The server was running and reaching Qwen. The key or endpoint is being rejected.
Code alone cannot make an invalid, revoked, expired, wrong-workspace or wrong-region
credential valid.

## Repair your existing Render service (no new deployment service)

1. In Alibaba Cloud Model Studio, open the workspace where the API key was created.
   Confirm the key is active, has text model access, and belongs to the same region
   and billing plan as the compatible-mode API endpoint. Copy the exact base URL
   shown for that workspace. If the old key is invalid, create a new one and only
   revoke the old key after checking any other application that uses it.
2. Render Dashboard > blueprint-designer > Environment:
   - QWEN_API_KEY = actual Model Studio API key, without quotes or Bearer prefix.
   - QWEN_BASE_URL = exact compatible-mode base URL, normally ending in
     /compatible-mode/v1. A full /chat/completions endpoint is also accepted.
   - QWEN_MODEL = qwen-plus, or a supported non-thinking text model with JSON mode.
   - SUPABASE_URL and SUPABASE_ANON_KEY = keep the current working values.
   - AI_ALLOW_GUESTS = false (keep login protection).
3. Save and deploy. The updated render.yaml asks for the provider URL and model
   rather than hard-coding a shared regional URL that could overwrite yours when
   syncing a Blueprint. Verify the live Environment after a Blueprint sync.
4. Confirm the service is a Node Web Service, root is the directory containing
   package.json and backend/, start command node backend/server.mjs or npm start.
5. Open /api/health. Configuration can be ready while authentication still fails.
   Sign in with email/password, open a plan, ask "What size is the living room?"
   using its actual room name. Open /api/health again. Look for:
   qwen.status = last-request-succeeded, qwen.lastCall.ok = true, aiVerified = true.
   API calls may incur provider charges. No anonymous paid test is run by health.
6. If provider-authentication-failed or HTTP 401 persists, recheck the key and
   actual endpoint in the provider console. Do not share the key. For HTTP 400,
   check model/JSON compatibility; 404, model and endpoint; 429, quota/billing.
   The chat now displays explicit categorized errors. Check Render Logs.

Alibaba Cloud's endpoint guidance:
https://www.alibabacloud.com/help/en/model-studio/base-url
https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope

## What was changed

The main site, pages, CSS, images, templates, geometry, renderer, saved-project
logic and existing Google sign-in implementation are retained. Only the unavailable
AI photo-style render panel and related handler/API task are removed; the regular
3D view, walk-through, roof, build animation and furniture remain.

Text AI still requires a genuine Qwen response. No built-in chat fallback was added.
It normalizes the endpoint, distinguishes provider authentication, network,
timeouts and bad responses, never reports success on a failed provider response,
and retains existing grounding and plan-validation checks.

Test locally using npm start, and npm test. Tests use mock credentials and do
not prove a newly configured live key works.
