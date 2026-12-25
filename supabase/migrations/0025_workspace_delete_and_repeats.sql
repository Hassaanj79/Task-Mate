-- ============================================================
-- Two fixes. Requires 0024. Safe to apply before or after deploying the
-- matching app version.
--   1. Deleting a workspace failed with "Cannot remove the last owner".
--   2. The next copy of a repeating task sent no emails and ran no
--      "task is created" automations.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Deleting a workspace deletes its members with it. By then the workspace
-- row is gone, which is how this tells it apart from removing the last owner.
-- Otherwise the body is identical to 0016.
-- ------------------------------------------------------------
create or replace function public.enforce_member_role_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'INSERT' or tg_op = 'UPDATE') then
    if new.role = 'owner'
       and exists (select 1 from organization_members where org_id = new.org_id)
       and not has_org_role(new.org_id, array['owner']) then
      raise exception 'Only an owner can grant the owner role';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner'
     and (select count(*) from organization_members where org_id = old.org_id and role = 'owner') <= 1 then
    raise exception 'Cannot remove the last owner of a workspace';
  end if;

  if tg_op = 'DELETE' and old.role = 'owner'
     and exists (select 1 from organizations where id = old.org_id)
     and (select count(*) from organization_members where org_id = old.org_id and role = 'owner') <= 1 then
    raise exception 'Cannot remove the last owner of a workspace';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end; $$;

-- ------------------------------------------------------------
-- 2. The new tasks made when the caller just finished these ones. Each is
-- handed out once, so it is announced once however many requests ask.
-- ------------------------------------------------------------
create function public.claim_repeats(p_tasks uuid[])
returns setof uuid language sql security definer
set search_path = public as $$
  update activity_log a
  set meta = a.meta || '{"announced": true}'::jsonb
  where a.task_id = any(p_tasks)
    and a.action = 'repeated'
    and a.actor_id = auth.uid()
    and a.created_at > now() - interval '10 minutes'
    and not a.meta ? 'announced'
    and can_write_task(a.task_id)
  returning (a.meta->>'next_task_id')::uuid;
$$;
revoke execute on function public.claim_repeats(uuid[]) from public, anon;
grant  execute on function public.claim_repeats(uuid[]) to authenticated;
