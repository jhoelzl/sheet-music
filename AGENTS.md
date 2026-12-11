# Agent instructions

This repository is a React + Vite + Supabase sheet-music app (`app/`) with its
Supabase project in `supabase/`. See `README.md` for the feature overview and
setup, and `app/README.md` for app and iOS details.

## Local development

`app/.env` may contain 1Password `op://` references for `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY`. Vite does not resolve `op://` references, so a plain
`npm run dev` renders a blank page (`Invalid supabaseUrl: Must be a valid HTTP or
HTTPS URL.`). Run development and builds through the 1Password CLI:

```sh
cd app
op run --env-file=.env -- npm run dev
```

Use the same wrapper for `build`, `preview` and `ios:sync`. If `op` is
unavailable, put real values in `app/.env.local`. See `app/README.md`.

## Workflow

The app update and database migration workflow, including when to ask for
approval before touching a shared database or device, is in
`.github/copilot-instructions.md`.
