-- A help article can also be on the company's own website: the address to send
-- to customers instead of the one here.
begin;

alter table public.support_articles
  add column source_url text check (source_url is null or (source_url ~ '^https://[^\s<>"]+$' and char_length(source_url) <= 500));
create unique index support_articles_source_idx on public.support_articles(org_id, source_url);
grant insert (source_url), update (source_url) on public.support_articles to authenticated;

create or replace function public.support_article(p_site text, p_id uuid)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare a support_articles%rowtype;
begin
  update support_articles x set views = views + 1 from support_sites s
    where s.key = p_site and s.enabled and x.id = p_id and x.published and x.org_id = s.org_id and (x.site_id is null or x.site_id = s.id)
    returning x.* into a;
  if a.id is null then return null; end if;
  return jsonb_build_object('id', a.id, 'title', a.title, 'summary', a.summary, 'topic', a.topic, 'body', a.body, 'updated_at', a.updated_at,
    'source_url', a.source_url);
end; $$;

commit;
