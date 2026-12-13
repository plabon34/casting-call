# Casting Call

A responsive casting directory concept for performers and production teams in Bangladesh.

## Supabase backend

The production backend is the Supabase project `nrcmbxbykprjndqlqdto` in Singapore. It uses PostgreSQL, a private `talent-photos` Storage bucket, and the `casting-api` Edge Function. The browser only receives the project's publishable key; the service role key stays in the Edge Function environment.

The schema and private photo bucket are provisioned in Supabase. The migration is in `supabase/migrations/20261213090000_casting_backend.sql`. The Edge Function source and its catalog/registration data are in `supabase/functions/casting-api/`.

To deploy the Edge Function from PowerShell, run `.\supabase\deploy-edge.ps1`. It prompts for a Supabase personal access token using hidden input and keeps it in the process environment only for the deployment command. Never commit a token or paste it into chat.

The admin site uses Supabase Auth. The first account has been created and added to `public.admin_allowlist`. An account must be email-confirmed and allowlisted before the API grants admin access. Keep casting registration details and photographs private. The function must be deployed before the Pages login form can reach the backend.

## GitHub Pages

To build the site locally, run `node build-pages.mjs`. The generated site is written to `dist/pages`; it loads published casting content from the Supabase Edge Function and falls back to the bundled catalog if that API is unavailable.
