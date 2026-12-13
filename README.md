# Casting Call

A responsive casting directory concept for performers and production teams in Bangladesh.

## Supabase backend

The backend is Supabase project `nrcmbxbykprjndqlqdto` in Singapore. The site uses Supabase Auth, PostgreSQL, and a private `talent-photos` Storage bucket through the Data API. Row Level Security restricts private records and all writes to confirmed emails in `public.admin_allowlist`; the browser only receives the project's publishable key.

The database schema and private photo bucket are provisioned. The initial migration is `supabase/migrations/20261213090000_casting_backend.sql`; browser access policies are in `supabase/migrations/20261213100000_browser_admin_rls.sql`.

The first admin account has been created and added to `public.admin_allowlist`. Admin sign-in uses Supabase Auth. Registration details and photographs remain private; public directory edits contain only fields intended for publication.

## GitHub Pages

To build the site locally, run `node build-pages.mjs`. The generated site is written to `dist/pages`; it loads public directory edits from Supabase and falls back to the bundled catalog if the Data API is unavailable.
