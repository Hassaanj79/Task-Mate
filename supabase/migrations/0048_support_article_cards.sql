-- The website chat shows links to help articles as a card, so it knows where
-- each article is on the company's own website.
begin;

create or replace function public.support_site(p_site text)
returns jsonb language sql security definer stable
set search_path = public as $$
  select coalesce((select jsonb_build_object(
      'state', 'on', 'name', s.name, 'domains', s.domains, 'color', s.color, 'side', s.side, 'greeting', s.greeting, 'intro', s.intro,
      'reply_time', s.reply_time, 'hours', s.hours, 'away', s.away, 'ask_email', s.ask_email, 'ask_rating', s.ask_rating,
      'team', case when s.show_team then (select coalesce(jsonb_agg(support_face(u)), '[]') from (
          select u from support_team(s.id) u where not exists (select 1 from support_away a where a.org_id = s.org_id and a.user_id = u)
            order by u limit 4) t) else '[]' end,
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
