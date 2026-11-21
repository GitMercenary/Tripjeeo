-- Tidy-ups from the security review.

-- 1. Staff and reception can read bookings but not the guest's secret link token (access_token). Only the
--    server (service_role) sees it. Column grants: a NEW bookings column must be added to this grant to be
--    readable by logged-in users.
revoke select on public.bookings from authenticated;
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'bookings' and column_name <> 'access_token';
  execute format('grant select (%s) on public.bookings to authenticated', cols);
end $$;

-- 2. Tables made after the blanket revoke in 0003 got Supabase's default grants back. RLS already blocks them;
--    remove the grants too, so nothing depends on a policy alone.
revoke all on public.outbox from anon, authenticated;
grant select on public.outbox to authenticated;          -- owner only, via the RLS policy in 0006
revoke all on public.sync_runs from anon, authenticated;
grant select on public.sync_runs to authenticated;       -- owner/staff only, via the RLS policy in 0005
revoke all on all sequences in schema public from anon, authenticated;
