-- The website chat shows who is online right now, rather than everyone who hasn't
-- set themselves to offline. Asked again every minute while the chat is open.
begin;

create function public.support_faces(p_site text)
returns jsonb language sql security definer stable
set search_path = public as $$
  select coalesce((select jsonb_agg(support_face(t.u) || '{"online": true}' order by t.u) from (
      select u from support_sites s, support_team(s.id) u
        where s.key = p_site and s.enabled and s.show_team and support_is_on(s.org_id, u)
        order by u limit 4) t), '[]');
$$;
revoke execute on function public.support_faces(text) from public;
grant execute on function public.support_faces(text) to anon, authenticated;

create or replace function public.support_site(p_site text)
returns jsonb language sql security definer stable
set search_path = public as $$
  select coalesce((select jsonb_build_object(
      'state', 'on', 'name', s.name, 'domains', s.domains, 'color', s.color, 'side', s.side, 'greeting', s.greeting, 'intro', s.intro,
      'reply_time', s.reply_time, 'hours', s.hours, 'away', s.away, 'ask_email', s.ask_email, 'ask_rating', s.ask_rating,
      'team', support_faces(s.key),
      'prompts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'body', p.body, 'page', p.page, 'seconds', p.seconds,
            'sender', support_face(p.sender_id)) order by p.page = '', p.created_at), '[]')
          from support_prompts p where p.site_id = s.id and p.enabled),
      'articles', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'summary', a.summary, 'topic', a.topic, 'source_url', a.source_url)
            order by a.topic, a.title), '[]')
          from (select * from support_articles where org_id = s.org_id and published and (site_id is null or site_id = s.id)
                order by topic, title limit 300) a))
    from support_sites s where s.key = p_site and s.enabled), '{"state":"off"}');
$$;

commit;
