grant usage on schema private to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_blocked(uuid, uuid) to authenticated;
grant execute on function private.is_matched(uuid, uuid) to authenticated;
grant execute on function private.has_premium(uuid) to authenticated;
