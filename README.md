# Blueprint Designer (Smart Building Blueprint) – v8

Design a home floor plan in the browser: describe it in plain words or start from one of 113 layouts, edit rooms, walls, doors and furniture, run six design checks, walk through it in 3D and download a PDF sheet.

**AI troubleshooting:** see [AI-FIX.md](AI-FIX.md) for the confirmed live HTTP 401 error and its remedy. The unavailable photo-style AI render has been removed; regular 3D is unchanged.

**Deploy it:** follow [DEPLOY.md](DEPLOY.md) (Supabase + Qwen + Render, step by step).
**Run it locally:** `npm start` → http://localhost:4173 (Node 20+, no `npm install` needed).

## Project structure

```
blueprint-designer/
├── frontend/                 ← everything the browser loads (plain HTML/CSS/JS, no build step)
│   ├── index.html            homepage (scroll story + live 3D build)
│   ├── login.html, signup.html, profile.html
│   ├── dashboard.html        My workspace
│   ├── requirements.html     new plan: plot + rooms
│   ├── templates.html        113 ranked layouts
│   ├── editor.html           the floor-plan editor (Use AI, Validate plan, 3D, PDF)
│   ├── 404.html, sw.js       not-found page, offline cache
│   ├── css/                  styles.css (base) · pages.css (app pages) · home.css (homepage) · images
│   └── js/
│       ├── config.js         optional local settings (normally empty)
│       ├── backend.js        talks to Supabase: accounts, Google sign-in, cloud sync
│       ├── app.js            pages, accounts, workspace, templates page
│       ├── home.js           homepage motion (scroll story, 3D build, carousel)
│       ├── editor.js         the editor
│       ├── ai.js             AI architect: reads the brief, builds & scores layouts, checks requirements, chat
│       ├── plan-core.js      plan engine: geometry, the six checks, repair engine
│       ├── catalog.js        room types, NBC 2016 minimums, furniture
│       ├── templates.js, template-layouts.js   the 113 layouts
│       ├── view3d.js         WebGL 3D (orbit, walk-through, roof, build animation)
│       ├── iso-icons.js      isometric icons and previews
│       └── plan-files.js     PDF / JSON export and import
├── backend/                  ← the server (Node 20+, zero dependencies)
│   ├── server.mjs            serves frontend/ and the API
│   ├── routes/ config.mjs · health.mjs · ai.mjs
│   ├── lib/ qwen.mjs (Qwen client) · supabase.mjs (login + allowance) · tasks.mjs (prompts, schemas, grounding) · env.mjs · rate-limit.mjs
│   └── .env.example          the settings to fill in
├── database/                 ← Supabase
│   ├── schema.sql            the whole database in one file – paste into the SQL Editor
│   ├── migrations/           the same, as separate migrations (for the Supabase CLI)
│   └── README.md
├── tests/                    node tests (see below)
├── render.yaml               Render blueprint (one web service)
└── package.json
```

## How AI requests are handled
1. **Qwen interprets AI requests.** It extracts a structured brief or selects an action. The browser plan engine draws layouts, computes measurements and runs checks. Provider failures are shown to the user.
2. **Every item must quote your words.** The server throws away anything whose quote isn’t in your description, and any number (bedrooms, sizes) that isn’t in that quote.
3. **Checklist, not claims.** Each layout lists your requirements with ✓ / ≈ / ✗ as measured by the engine (rooms, counts, sizes, directions, entrance side, “no X”, “next to”), plus the extras the AI added – labelled **AI added**. Tick **Only what I asked** to get no extras.
4. **Chat edits** may only name rooms that exist in your plan, run through the editor’s own commands, and are checked before they’re kept. Answers about sizes, costs and checks are computed by the app, never by the model.
5. The server filters some unsupported approval claims. AI interpretations and general suggestions can still be wrong, so review the plan and the checks before relying on them.

## Tests
```bash
npm test
```
- `tests/run-ai-tests.cjs` – 26 briefs × 3 styles + 600 deliberately broken plans; writes `tests/RESULTS.md`
- `tests/brief-fidelity.mjs` – the brief parser and requirement checker
- `tests/grounding-and-scenes.mjs` – 3D scenes for every template, chat grounding
- `tests/qwen-required.mjs` – provider failures, plan grounding and protection from stale edits
- `tests/server.test.mjs` – the server against a fake Qwen that hallucinates on purpose, and a fake Supabase

## The six design checks
| | Check |
| --- | --- |
| A | Room sizes on the 2-ft grid |
| B | No overlapping rooms |
| C | Minimum room size – area and width (NBC 2016 for habitable rooms, kitchens, bathrooms, WCs) |
| D | Every room has a door, entrance or archway |
| E | Inside the plot |
| F | Every room reachable from the main entrance (not through a bedroom or bathroom) |

This is a conceptual planning tool. Have a licensed professional review any plan before you build.
