# DUORA Deployment Guide

## 1. Supabase Backend Setup

1. Create or select a Supabase project (configured for this deployment: project ref `qwpztsryweupaiylbegl` in `ap-south-1`).
2. Apply migrations in chronological order (`supabase/migrations/202612180001_core_schema.sql` through `202612180006_edge_rpc_equivalents.sql`).
3. Verify extensions & Realtime:
   - `postgis` extension installed in `extensions` schema.
   - `messages`, `matches`, and `notifications` added to `supabase_realtime` publication.
   - Storage buckets `profile-photos`, `chat-media`, and `verification-selfies` created with owner-scoped RLS policies.
4. Optionally seed starter data via `scripts/seed-demo.sql` (`auth.users`, `auth.identities`, `profiles`, `user_locations`, `profile_photos`, `user_interests`, starter `likes` & `matches`).
5. Edge Functions (`supabase/functions/`): `verify-purchase`, `admin-moderation`, and `process-match-lifecycle` can be deployed with `supabase functions deploy` using the Supabase CLI (their transactional PostgreSQL RPC equivalents are already active on the database via `202612180006_edge_rpc_equivalents.sql`).

## 2. Frontend Deployment (Vercel or Static Host)

1. Connect the repository to Vercel (or any static Vite host).
2. Set Framework Preset to **Vite**, Build Command to `npm run build`, Output Directory to `dist`.
3. Configure Environment Variables (never expose `SUPABASE_SERVICE_ROLE_KEY` in client code):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy and add your production origin to Supabase **Authentication > URL Configuration > Redirect URLs**.
