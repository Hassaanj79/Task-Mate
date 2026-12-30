-- ============================================================
-- Teams: the modules a group of people has. Requires 0075, which stays as it is.
-- Apply it before or after deploying the matching app version. Run it once, as a whole.
--
-- A member or viewer can be in one team. What they have is what their team has,
-- with their own exceptions on top; it is kept in the "access" column that
-- everything already goes by. A viewer never gets more than view, whatever the
-- team has. Owners and admins have everything, so they are in no team.
--
-- Nothing changes for anyone until they are put in a team. Whoever is in a team
-- that is deleted keeps what they had.
-- ============================================================
begin;

create table public.teams (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  access     jsonb not null default '{}' check (access_ok(access)),
  created_at timestamptz not null default now()
);
create unique index teams_name on public.teams (org_id, lower(name));
alter table public.teams enable row level security;
revoke all on public.teams from anon, authenticated;
grant select, insert, delete on public.teams to authenticated;
-- Not org_id: a team stays in its workspace.
grant update (name, access) on public.teams to authenticated;
create policy "teams: admins manage" on public.teams for all to authenticated
  using (has_org_role(org_id, array['owner','admin'])) with check (has_org_role(org_id, array['owner','admin']));

-- own_access: what differs from the team for this person.
alter table public.organization_members
  add column team_id uuid references public.teams(id) on delete set null,
  add column own_access jsonb not null default '{}' constraint organization_members_own_access_ok check (access_ok(own_access));
alter table public.invitations
  add column team_id uuid references public.teams(id) on delete set null,
  add column own_access jsonb not null default '{}' constraint invitations_own_access_ok check (access_ok(own_access));
create index organization_members_team on public.organization_members (team_id) where team_id is not null;
create index invitations_team on public.invitations (team_id) where team_id is not null;

create function public.access_from_team()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_team teams%rowtype;
begin
  if new.role in ('owner','admin') then new.team_id := null; end if;
  if new.team_id is null then
    -- Out of a team, or the team was deleted: "access" is what they have.
    new.own_access := '{}';
    return new;
  end if;
  select * into v_team from teams where id = new.team_id and org_id = new.org_id;
  if v_team.id is null then raise exception 'That team isn''t in this workspace.' using errcode = 'P0001'; end if;
  new.access := v_team.access || new.own_access;
  return new;
end; $$;
create trigger trg_member_team before insert or update on public.organization_members
  for each row execute function public.access_from_team();
create trigger trg_invitation_team before insert or update on public.invitations
  for each row execute function public.access_from_team();

-- A change to a team is a change for everyone in it, and for who is invited to it.
create function public.team_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update organization_members set team_id = new.id where team_id = new.id;
  update invitations set team_id = new.id where team_id = new.id and status = 'pending';
  return null;
end; $$;
create trigger trg_team_changed after update of access on public.teams
  for each row when (old.access is distinct from new.access) execute function public.team_changed();
revoke execute on function public.access_from_team(), public.team_changed() from public, anon, authenticated;

-- Whoever joins comes in the team they were invited to.
do $do$
declare
  v_was text := $a$(org_id, user_id, role, access)
  values (inv.org_id, auth.uid(), inv.role, inv.access)$a$;
  v_now text := $b$(org_id, user_id, role, access, team_id, own_access)
  values (inv.org_id, auth.uid(), inv.role, inv.access, inv.team_id, inv.own_access)$b$;
  v_def text := pg_get_functiondef('public.accept_invitation(text)'::regprocedure);
begin
  if position(v_was in v_def) = 0 then raise exception 'accept_invitation is not as expected; nothing was changed. Is 0075 applied?'; end if;
  execute replace(v_def, v_was, v_now);
end; $do$;

commit;
