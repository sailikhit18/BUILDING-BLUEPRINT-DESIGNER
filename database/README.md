# Database (Supabase)

**Set-up:** Supabase → SQL Editor → New query → paste `schema.sql` → Run. Safe to run more than once.

`schema.sql` is the three files in `migrations/` joined together. With the Supabase CLI you can use `supabase db push` with `migrations/` instead.

| Table / function | Purpose | Who can access |
| --- | --- | --- |
| `profiles` | name, created automatically at sign-up (trigger on `auth.users`) | each user: own row |
| `projects` | saved floor plans – the plan is JSON in `data` | each user: own rows (select/insert/update/delete) |
| `ai_usage` | one row per Qwen request | each user: read own rows; written only by `use_qwen_quota` |
| `designer_profiles` | Profile page: location, country, bio, photo | each user: own row |
| `use_qwen_quota(task, limit)` | records a Qwen request and returns false once the user passes `limit` in 24 h | logged-in users (called by the server with the user’s token) |
| `delete_my_designer_account('DELETE')` | deletes the caller’s account and everything in it | logged-in users |

Row-level security is on for every table. The website only ever uses the **anon/publishable** key; never put the `service_role` key in this project.

Tested on PostgreSQL 16 with a stand-in `auth` schema: runs twice without errors; a user cannot see or change another user’s projects; the allowance stops at the limit and rejects unknown tasks.
