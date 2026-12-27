-- ============================================================
-- Documents: rich text written together, with pages inside pages, sharing,
-- comments, versions and activity. Requires 0040. Safe to apply before or
-- after deploying the matching app version; until it is applied, documents are
-- not available and their page says so.
-- ============================================================

create table public.docs (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  project_id   uuid references public.projects(id) on delete set null,
  -- A page inside another. root_id is the document at the top, whose access
  -- applies to every page below it; null on the document itself.
  parent_id    uuid references public.docs(id) on delete cascade,
  root_id      uuid references public.docs(id) on delete cascade,
  title        text not null default '' check (char_length(title) <= 300),
  icon         text check (char_length(icon) <= 16),
  -- The text as of the last save, for reading, copies and versions. The
  -- editor itself works from doc_updates.
  content      jsonb check (octet_length(content::text) <= 4194304),
  excerpt      text not null default '' check (char_length(excerpt) <= 300),
  seq          bigint not null default 0,
  -- Who can open it besides its maker, the admins and doc_members, and what
  -- they may do.
  audience     text not null default 'workspace' check (audience in ('private','project','workspace')),
  role         text not null default 'edit' check (role in ('view','comment','edit')),
  public_token text unique,
  created_by   uuid references public.profiles(id) on delete set null,
  updated_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  archived_at  timestamptz,
  check ((parent_id is null) = (root_id is null))
);
create index docs_org_idx on public.docs(org_id, updated_at desc);
create index docs_root_idx on public.docs(root_id);
create index docs_parent_idx on public.docs(parent_id);
create index docs_project_idx on public.docs(project_id);

alter table public.notifications add column doc_id uuid references public.docs(id) on delete cascade;
create index notifications_doc_idx on public.notifications(doc_id) where doc_id is not null;

create table public.doc_members (
  doc_id     uuid not null references public.docs(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  role       text not null check (role in ('view','comment','edit')),
  created_at timestamptz not null default now(),
  primary key (doc_id, user_id)
);
create index doc_members_user_idx on public.doc_members(user_id);

-- What a person may do with a document: 0 nothing, 1 read, 2 comment, 3 edit,
-- 4 share and delete.
create function public.doc_role_of(p_doc uuid, p_user uuid)
returns integer language sql security definer stable
set search_path = public as $$
  select case
    when d.created_by = p_user or m.role in ('owner','admin') then 4
    else greatest(
      (select case dm.role when 'edit' then 3 when 'comment' then 2 else 1 end
         from doc_members dm where dm.doc_id = d.id and dm.user_id = p_user),
      case
        when d.audience = 'private' then 0
        when d.audience = 'project' and not exists (
          select 1 from projects p where p.id = d.project_id
            and (p.visibility = 'workspace' or p.created_by = p_user
                 or exists (select 1 from project_members pm where pm.project_id = p.id and pm.user_id = p_user))) then 0
        -- Guests only read what is open to everyone.
        when m.role = 'guest' then 1
        else case d.role when 'edit' then 3 when 'comment' then 2 else 1 end
      end)
    end
  from docs page
  join docs d on d.id = coalesce(page.root_id, page.id)
  join organization_members m on m.org_id = d.org_id and m.user_id = p_user
  where page.id = p_doc;
$$;
revoke execute on function public.doc_role_of(uuid, uuid) from public, anon, authenticated;

create function public.doc_role(p_doc uuid)
returns integer language sql security definer stable
set search_path = public as $$ select coalesce(doc_role_of(p_doc, auth.uid()), 0); $$;
revoke execute on function public.doc_role(uuid) from public, anon;
grant  execute on function public.doc_role(uuid) to authenticated;

-- ------------------------------------------------------------
-- What people write, as small numbered changes that merge in any order (Yjs).
-- Only push_doc and compact_doc add them, one at a time per document, so the
-- numbers have no gaps.
-- ------------------------------------------------------------
create table public.doc_updates (
  doc_id     uuid not null references public.docs(id) on delete cascade,
  seq        bigint not null,
  data       text not null check (char_length(data) <= 8388608),
  created_at timestamptz not null default now(),
  primary key (doc_id, seq)
);

create table public.doc_versions (
  id         uuid primary key default gen_random_uuid(),
  doc_id     uuid not null references public.docs(id) on delete cascade,
  title      text not null,
  content    jsonb not null,
  -- Who wrote it last, and when.
  user_id    uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null
);
create index doc_versions_doc_idx on public.doc_versions(doc_id, created_at desc);

create table public.doc_comments (
  id          uuid primary key default gen_random_uuid(),
  doc_id      uuid not null references public.docs(id) on delete cascade,
  parent_id   uuid references public.doc_comments(id) on delete cascade,
  author_id   uuid references public.profiles(id) on delete set null,
  body        jsonb not null check (octet_length(body::text) <= 65536),
  -- The words it is about.
  quote       text check (char_length(quote) <= 500),
  resolved_at timestamptz,
  created_at  timestamptz not null default now()
);
create index doc_comments_doc_idx on public.doc_comments(doc_id, created_at);
create index doc_comments_parent_idx on public.doc_comments(parent_id);

create table public.doc_activity (
  id         bigint generated always as identity primary key,
  doc_id     uuid not null references public.docs(id) on delete cascade,
  actor_id   uuid references public.profiles(id) on delete set null,
  action     text not null,
  meta       jsonb,
  created_at timestamptz not null default now()
);
create index doc_activity_doc_idx on public.doc_activity(doc_id, created_at desc);

alter table public.docs         enable row level security;
alter table public.doc_members  enable row level security;
alter table public.doc_updates  enable row level security;
alter table public.doc_versions enable row level security;
alter table public.doc_comments enable row level security;
alter table public.doc_activity enable row level security;
create policy "docs: read" on public.docs for select to authenticated using (doc_role(id) >= 1);
create policy "doc members: read" on public.doc_members for select to authenticated using (doc_role(doc_id) >= 1);
create policy "doc updates: read" on public.doc_updates for select to authenticated using (doc_role(doc_id) >= 1);
create policy "doc versions: read" on public.doc_versions for select to authenticated using (doc_role(doc_id) >= 3);
create policy "doc comments: read" on public.doc_comments for select to authenticated using (doc_role(doc_id) >= 1);
create policy "doc activity: read" on public.doc_activity for select to authenticated using (doc_role(doc_id) >= 1);
-- Everything is changed through the functions below.
revoke all on public.docs, public.doc_members, public.doc_updates, public.doc_versions,
              public.doc_comments, public.doc_activity from anon, authenticated;
grant select on public.docs, public.doc_members, public.doc_updates, public.doc_versions,
                public.doc_comments, public.doc_activity to authenticated;

create function public.need_doc_role(p_doc uuid, p_role integer)
returns void language plpgsql stable
set search_path = public as $$
begin
  if doc_role(p_doc) < p_role then
    raise exception 'You don''t have access to do that.' using errcode = '42501';
  end if;
end; $$;
revoke execute on function public.need_doc_role(uuid, integer) from public, anon, authenticated;

create function public.log_doc(p_doc uuid, p_action text, p_meta jsonb default null)
returns void language sql
set search_path = public as $$
  insert into doc_activity (doc_id, actor_id, action, meta) values (p_doc, auth.uid(), p_action, p_meta);
$$;
revoke execute on function public.log_doc(uuid, text, jsonb) from public, anon, authenticated;

create function public.create_doc(p_org uuid, p_project uuid default null, p_parent uuid default null, p_title text default '')
returns uuid language plpgsql security definer
set search_path = public as $$
declare
  v_id   uuid := gen_random_uuid();
  parent docs%rowtype;
begin
  if p_parent is not null then
    perform need_doc_role(p_parent, 3);
    select * into parent from docs where id = p_parent;
    if parent.archived_at is not null then raise exception 'That document is in the trash.' using errcode = 'P0001'; end if;
    insert into docs (id, org_id, project_id, parent_id, root_id, title, created_by, updated_by)
      values (v_id, parent.org_id, parent.project_id, parent.id, coalesce(parent.root_id, parent.id),
              coalesce(p_title, ''), auth.uid(), auth.uid());
  else
    if not has_org_role(p_org, array['owner','admin','member'])
       or (p_project is not null and not (can_write_project(p_project) and project_in_org(p_project, p_org))) then
      raise exception 'You don''t have access to do that.' using errcode = '42501';
    end if;
    insert into docs (id, org_id, project_id, title, audience, created_by, updated_by)
      values (v_id, p_org, p_project, coalesce(p_title, ''),
              case when p_project is null then 'workspace' else 'project' end, auth.uid(), auth.uid());
  end if;
  perform log_doc(v_id, 'created');
  return v_id;
end; $$;

create function public.rename_doc(p_doc uuid, p_title text, p_icon text)
returns void language plpgsql security definer
set search_path = public as $$
declare d docs%rowtype;
begin
  perform need_doc_role(p_doc, 3);
  select * into d from docs where id = p_doc for update;
  update docs set title = btrim(coalesce(p_title, '')), icon = nullif(p_icon, ''), updated_at = now(), updated_by = auth.uid()
    where id = p_doc;
  if d.title <> btrim(coalesce(p_title, '')) then
    perform log_doc(p_doc, 'renamed', jsonb_build_object('from', d.title, 'to', btrim(p_title)));
  end if;
end; $$;

-- Saves one change. `current` is false when others saved since p_base: the
-- change is kept, and the caller sends the text again once it has theirs.
create function public.push_doc(p_doc uuid, p_base bigint, p_data text, p_content jsonb, p_excerpt text)
returns table (seq bigint, "current" boolean) language plpgsql security definer
set search_path = public as $$
declare
  d docs%rowtype;
  v bigint;
begin
  perform need_doc_role(p_doc, 3);
  select * into d from docs where id = p_doc for update;
  if d.archived_at is not null then raise exception 'This document is in the trash.' using errcode = 'P0001'; end if;
  v := d.seq;
  if p_data is not null then
    v := v + 1;
    insert into doc_updates (doc_id, seq, data) values (p_doc, v, p_data);
  end if;
  if p_base = d.seq and p_content is not null then
    -- Keep what was there, once per ten minutes of writing.
    if d.content is not null and d.content is distinct from p_content
       and not exists (select 1 from doc_versions x where x.doc_id = p_doc and x.created_at > now() - interval '10 minutes') then
      insert into doc_versions (doc_id, title, content, user_id, created_at)
        values (p_doc, d.title, d.content, d.updated_by, d.updated_at);
      delete from doc_versions where id in (
        select x.id from doc_versions x where x.doc_id = p_doc order by x.created_at desc offset 100);
    end if;
    update docs set seq = v, content = p_content, excerpt = left(coalesce(p_excerpt, ''), 300),
                    updated_at = now(), updated_by = auth.uid() where id = p_doc;
  else
    update docs set seq = v, updated_at = now(), updated_by = auth.uid() where id = p_doc;
  end if;
  if p_data is not null and not exists (
    select 1 from doc_activity a where a.doc_id = p_doc and a.actor_id = auth.uid()
      and a.action = 'edited' and a.created_at > now() - interval '30 minutes') then
    perform log_doc(p_doc, 'edited');
  end if;
  return query select v, p_base = d.seq;
end; $$;

-- Swaps many small changes for one with the same result. Only for a caller
-- that has all of them.
create function public.compact_doc(p_doc uuid, p_seq bigint, p_data text)
returns boolean language plpgsql security definer
set search_path = public as $$
begin
  perform need_doc_role(p_doc, 3);
  perform 1 from docs where id = p_doc and seq = p_seq for update;
  if not found or p_seq = 0 then return false; end if;
  delete from doc_updates where doc_id = p_doc;
  insert into doc_updates (doc_id, seq, data) values (p_doc, p_seq, p_data);
  return true;
end; $$;

-- Tells someone, if they can open the document.
create function public.notify_doc(p_doc uuid, p_user uuid, p_type text, p_body text)
returns void language sql
set search_path = public as $$
  insert into notifications (org_id, recipient_id, actor_id, type, doc_id, body)
    select d.org_id, p_user, auth.uid(), p_type, d.id, p_body from docs d
    where d.id = p_doc and p_user <> auth.uid() and coalesce(doc_role_of(p_doc, p_user), 0) >= 1;
$$;

-- Someone was tagged in the text: told once a day per document.
create function public.mention_in_doc(p_doc uuid, p_user uuid)
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_doc_role(p_doc, 3);
  if not exists (select 1 from notifications n where n.doc_id = p_doc and n.recipient_id = p_user
                   and n.actor_id = auth.uid() and n.type = 'mention' and n.created_at > now() - interval '1 day') then
    perform notify_doc(p_doc, p_user, 'mention', null);
  end if;
end; $$;

create function public.comment_on_doc(
  p_doc uuid, p_body jsonb, p_quote text default null, p_parent uuid default null, p_mentions uuid[] default '{}', p_text text default ''
)
returns uuid language plpgsql security definer
set search_path = public as $$
declare
  v_id     uuid;
  v_top    uuid;
  v_person uuid;
begin
  perform need_doc_role(p_doc, 2);
  if p_parent is not null then
    -- Replies hang off the first comment, whichever one was answered.
    select coalesce(parent_id, id) into v_top from doc_comments where id = p_parent and doc_id = p_doc;
    if v_top is null then raise exception 'That comment was deleted.' using errcode = 'P0001'; end if;
  end if;
  if p_body is null or jsonb_typeof(p_body) <> 'object' then raise exception 'Write something first.' using errcode = 'P0001'; end if;
  insert into doc_comments (doc_id, parent_id, author_id, body, quote)
    values (p_doc, v_top, auth.uid(), p_body, case when v_top is null then left(p_quote, 500) end)
    returning id into v_id;
  perform log_doc(p_doc, 'commented');
  for v_person in select distinct x from unnest(p_mentions[1:50]) x where x is not null loop
    perform notify_doc(p_doc, v_person, 'mention', left(p_text, 140));
  end loop;
  -- The document's maker, and the others in the thread.
  for v_person in
    select d.created_by from docs d where d.id = p_doc and d.created_by is not null
    union
    select c.author_id from doc_comments c where (c.id = v_top or c.parent_id = v_top) and c.author_id is not null
    except
    select x from unnest(p_mentions) x
  loop
    perform notify_doc(p_doc, v_person, 'doc_comment', 'commented on');
  end loop;
  return v_id;
end; $$;

create function public.resolve_doc_comment(p_comment uuid, p_resolved boolean)
returns void language plpgsql security definer
set search_path = public as $$
declare v_doc uuid;
begin
  select doc_id into v_doc from doc_comments where id = p_comment and parent_id is null;
  perform need_doc_role(v_doc, 2);
  update doc_comments set resolved_at = case when p_resolved then now() end where id = p_comment;
  perform log_doc(v_doc, case when p_resolved then 'resolved' else 'reopened' end);
end; $$;

create function public.delete_doc_comment(p_comment uuid)
returns void language plpgsql security definer
set search_path = public as $$
declare c doc_comments%rowtype;
begin
  select * into c from doc_comments where id = p_comment;
  -- One's own while still able to comment; anyone's with full access.
  perform need_doc_role(c.doc_id, case when c.author_id = auth.uid() then 2 else 4 end);
  delete from doc_comments where id = p_comment;
end; $$;

create function public.set_doc_access(p_doc uuid, p_audience text, p_role text)
returns void language plpgsql security definer
set search_path = public as $$
declare d docs%rowtype;
begin
  perform need_doc_role(p_doc, 4);
  select * into d from docs where id = p_doc and root_id is null for update;
  if d.id is null then raise exception 'Pages are shared with their document.' using errcode = 'P0001'; end if;
  if p_audience = 'project' and d.project_id is null then
    raise exception 'This document isn''t in a project.' using errcode = 'P0001';
  end if;
  update docs set audience = p_audience, role = p_role where id = p_doc;
  perform log_doc(p_doc, 'access', jsonb_build_object('audience', p_audience, 'role', p_role));
end; $$;

-- A null role takes the person off the list.
create function public.share_doc(p_doc uuid, p_user uuid, p_role text)
returns void language plpgsql security definer
set search_path = public as $$
declare
  d   docs%rowtype;
  old text;
begin
  perform need_doc_role(p_doc, 4);
  select * into d from docs where id = p_doc and root_id is null;
  if d.id is null then raise exception 'Pages are shared with their document.' using errcode = 'P0001'; end if;
  if p_role is null then
    delete from doc_members where doc_id = p_doc and user_id = p_user;
    if found then perform log_doc(p_doc, 'unshared', jsonb_build_object('user', p_user)); end if;
    return;
  end if;
  if not exists (select 1 from organization_members m where m.org_id = d.org_id and m.user_id = p_user) then
    raise exception 'They aren''t in this workspace.' using errcode = 'P0001';
  end if;
  select role into old from doc_members where doc_id = p_doc and user_id = p_user;
  insert into doc_members (doc_id, user_id, role) values (p_doc, p_user, p_role)
    on conflict (doc_id, user_id) do update set role = excluded.role;
  if old is distinct from p_role then
    perform log_doc(p_doc, 'shared', jsonb_build_object('user', p_user, 'role', p_role));
  end if;
  if old is null then perform notify_doc(p_doc, p_user, 'doc_shared', 'shared a document with you:'); end if;
end; $$;

-- Turning the public link off and on again makes a new address.
create function public.set_doc_public(p_doc uuid, p_on boolean)
returns text language plpgsql security definer
set search_path = public as $$
declare v text;
begin
  perform need_doc_role(p_doc, 4);
  update docs set public_token = case when p_on then coalesce(public_token, replace(gen_random_uuid()::text, '-', '')) end
    where id = p_doc and root_id is null returning public_token into v;
  if not found then raise exception 'Pages are shared with their document.' using errcode = 'P0001'; end if;
  perform log_doc(p_doc, case when p_on then 'public_on' else 'public_off' end);
  return v;
end; $$;

-- To the trash and back, with the pages inside. A document needs full access;
-- a page inside one, only editing.
create function public.archive_doc(p_doc uuid, p_archive boolean)
returns void language plpgsql security definer
set search_path = public as $$
declare
  d      docs%rowtype;
  v_when timestamptz := case when p_archive then now() end;
begin
  select * into d from docs where id = p_doc;
  perform need_doc_role(p_doc, case when d.root_id is null then 4 else 3 end);
  if not p_archive and exists (select 1 from docs p where p.id = d.parent_id and p.archived_at is not null) then
    raise exception 'Restore the page it is in first.' using errcode = 'P0001';
  end if;
  with recursive below(id) as (
    select p_doc union select c.id from docs c join below b on c.parent_id = b.id)
  -- Only what went in together comes back out.
  update docs set archived_at = v_when where id in (select id from below)
    and (case when p_archive then archived_at is null else archived_at = d.archived_at end);
  perform log_doc(p_doc, case when p_archive then 'archived' else 'restored' end);
end; $$;

create function public.delete_doc(p_doc uuid)
returns void language plpgsql security definer
set search_path = public as $$
begin
  perform need_doc_role(p_doc, 4);
  delete from docs where id = p_doc and archived_at is not null;
  if not found then raise exception 'Move it to the trash first.' using errcode = 'P0001'; end if;
end; $$;

-- For the public link: the document and its pages, nothing about people.
create function public.get_public_doc(p_token text, p_page uuid default null)
returns jsonb language sql security definer stable
set search_path = public as $$
  select jsonb_build_object('id', page.id, 'title', page.title, 'icon', page.icon, 'content', page.content,
    'pages', (select jsonb_agg(jsonb_build_object('id', x.id, 'parent_id', x.parent_id, 'title', x.title, 'icon', x.icon)
                               order by x.created_at)
              from docs x where (x.id = d.id or x.root_id = d.id) and x.archived_at is null))
  from docs d
  join docs page on page.id = coalesce(p_page, d.id) and (page.id = d.id or page.root_id = d.id) and page.archived_at is null
  where d.public_token = p_token and d.archived_at is null;
$$;
revoke execute on function public.get_public_doc(text, uuid) from public;
grant  execute on function public.get_public_doc(text, uuid) to anon, authenticated;

create function public.doc_is_public(p_doc uuid)
returns boolean language sql security definer stable
set search_path = public as $$
  select exists (select 1 from docs page join docs d on d.id = coalesce(page.root_id, page.id)
                 where page.id = p_doc and d.public_token is not null
                   and d.archived_at is null and page.archived_at is null);
$$;
revoke execute on function public.doc_is_public(uuid) from public;
grant  execute on function public.doc_is_public(uuid) to anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'create_doc(uuid, uuid, uuid, text)', 'rename_doc(uuid, text, text)', 'push_doc(uuid, bigint, text, jsonb, text)',
    'compact_doc(uuid, bigint, text)', 'mention_in_doc(uuid, uuid)',
    'comment_on_doc(uuid, jsonb, text, uuid, uuid[], text)', 'resolve_doc_comment(uuid, boolean)',
    'delete_doc_comment(uuid)', 'set_doc_access(uuid, text, text)', 'share_doc(uuid, uuid, text)',
    'set_doc_public(uuid, boolean)', 'archive_doc(uuid, boolean)', 'delete_doc(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.notify_doc(uuid, uuid, text, text) from public, anon, authenticated;

-- Comments show up for everyone as they're written.
alter publication supabase_realtime add table public.doc_comments;

-- ------------------------------------------------------------
-- Pictures: doc-images/{org}/{doc}/{file}.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('doc-images', 'doc-images', false, 10485760,
          array['image/png','image/jpeg','image/gif','image/webp','image/avif'])
  on conflict (id) do nothing;
create policy "doc-images read" on storage.objects for select using (
  bucket_id = 'doc-images' and (public.doc_is_public(((storage.foldername(name))[2])::uuid)
    or (auth.uid() is not null and public.doc_role(((storage.foldername(name))[2])::uuid) >= 1)));
create policy "doc-images write" on storage.objects for insert to authenticated with check (
  bucket_id = 'doc-images' and public.doc_role(((storage.foldername(name))[2])::uuid) >= 3);

-- ------------------------------------------------------------
-- Live editing: the private channel "doc:{id}". Readers may listen and show
-- that they're there; only editors may send changes.
-- ------------------------------------------------------------
create function public.doc_topic_role(p_topic text)
returns integer language plpgsql stable
set search_path = public as $$
begin
  if p_topic !~ '^doc:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return 0; end if;
  return doc_role(substr(p_topic, 5)::uuid);
end; $$;
revoke execute on function public.doc_topic_role(text) from public, anon;
grant  execute on function public.doc_topic_role(text) to authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute $p$create policy "docs: listen" on realtime.messages for select to authenticated
      using (public.doc_topic_role(realtime.topic()) >= 1)$p$;
    execute $p$create policy "docs: send" on realtime.messages for insert to authenticated
      with check (public.doc_topic_role(realtime.topic()) >= case when extension = 'presence' then 1 else 3 end)$p$;
  end if;
end $$;
