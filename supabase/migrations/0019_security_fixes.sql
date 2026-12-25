-- ============================================================
-- Security fixes. Independent of 0020; safe to apply on its own, and the
-- app version deployed before it keeps working.
--   S1  apply_automation_action trusted the caller-supplied actor
--   S2  invitations were matched on profiles.email, which users could edit
-- ============================================================

-- ------------------------------------------------------------
-- S1: the RPC checked that p_actor could write the task, but never that the
-- CALLER could, nor that the action came from a real rule. A read-only guest
-- could pass an admin's id and edit tasks or comment as them.
--
-- The original body moves to a private function; the public name becomes a
-- guard in front of it. The signature is unchanged.
-- ------------------------------------------------------------
alter function public.apply_automation_action(uuid, uuid, uuid, jsonb)
  rename to apply_automation_action_impl;
revoke execute on function public.apply_automation_action_impl(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated;

create function public.apply_automation_action(
  p_org    uuid,
  p_task   uuid,
  p_actor  uuid,
  p_action jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() is null only for the scheduled job (anon has no EXECUTE).
  if auth.uid() is not null then
    if not can_write_task(p_task) then
      raise exception 'Not allowed to run automations on this task';
    end if;
    -- Acting as someone else is only valid for an action that person saved
    -- in an enabled rule covering this task.
    if p_actor is distinct from auth.uid() and not exists (
      select 1
      from automations a
      join tasks t on t.id = p_task and t.org_id = a.org_id
      where a.org_id = p_org
        and a.enabled
        and a.created_by = p_actor
        and (a.project_id is null or a.project_id = t.project_id)
        and exists (select 1 from jsonb_array_elements(a.actions) e where e = p_action)
    ) then
      raise exception 'Action does not match an enabled automation';
    end if;
  end if;

  perform apply_automation_action_impl(p_org, p_task, p_actor, p_action);
end;
$$;
revoke execute on function public.apply_automation_action(uuid, uuid, uuid, jsonb) from public, anon;
grant  execute on function public.apply_automation_action(uuid, uuid, uuid, jsonb) to authenticated;

-- ------------------------------------------------------------
-- S2: take the email from the auth system (and only once confirmed), never
-- from the user-editable profile row.
-- ------------------------------------------------------------
create function public.current_verified_email()
returns text language sql security definer stable
set search_path = public as $$
  select lower(u.email) from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null;
$$;
revoke execute on function public.current_verified_email() from public, anon;
grant  execute on function public.current_verified_email() to authenticated;

drop policy if exists "invites: invitee can read own" on public.invitations;
create policy "invites: invitee can read own" on public.invitations
  for select to authenticated using (
    status = 'pending' and lower(email) = current_verified_email()
  );

create or replace function public.accept_invitation(p_token text)
returns uuid language plpgsql security definer
set search_path = public as $$
declare
  inv     invitations%rowtype;
  v_email text;
begin
  select * into inv from invitations where token = p_token;
  if inv.id is null then
    raise exception 'Invitation not found';
  end if;
  if inv.status <> 'pending' then
    raise exception 'Invitation is no longer valid';
  end if;
  if inv.expires_at is not null and inv.expires_at < now() then
    raise exception 'Invitation has expired';
  end if;

  v_email := current_verified_email();
  if v_email is null then
    raise exception 'Confirm your email address first';
  end if;
  if v_email <> lower(inv.email) then
    raise exception 'Invitation was issued to a different email';
  end if;

  insert into organization_members (org_id, user_id, role)
  values (inv.org_id, auth.uid(), inv.role)
  on conflict (org_id, user_id) do nothing;

  update invitations set status = 'accepted' where id = inv.id;
  return inv.org_id;
end; $$;

-- Co-members see profiles.email, so it must not be spoofable either.
create function public.protect_profile_email()
returns trigger language plpgsql
set search_path = public as $$
begin
  if auth.uid() is not null and new.email is distinct from old.email then
    raise exception 'Email cannot be changed from the profile';
  end if;
  return new;
end; $$;
revoke execute on function public.protect_profile_email() from public, anon, authenticated;
create trigger trg_profiles_protect_email
  before update on public.profiles
  for each row execute function public.protect_profile_email();
