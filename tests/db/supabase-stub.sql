-- Minimal stand-in for what Supabase provides, so the real migrations run in PGlite.
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key, phone text, email text, created_at timestamptz not null default now()
);
-- Same mechanism Supabase uses: PostgREST puts the JWT sub into request.jwt.claim(s).
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;
do $$ begin create role anon nologin noinherit; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin noinherit; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin noinherit bypassrls; exception when duplicate_object then null; end $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
-- Supabase's default: new public tables are granted to the API roles (0003 revokes this).
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
