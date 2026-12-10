-- Five project stages with real detail: Discovery, Design, Build (in three tiers), Final checks, Launch and hand over.
-- Each stage has start and finish dates, a description the client reads, and a short checklist of steps
-- (each step: to do, doing or done), so the client sees exactly where things are inside a stage.
alter table public.stages
  add column if not exists start_date date,
  add column if not exists end_date date,
  add column if not exists detail text not null default '' check (length(detail) <= 2000),
  add column if not exists steps jsonb not null default '[]'::jsonb;  -- [{ "t": "Kickoff call", "s": "todo" | "doing" | "done" }]

-- The standard plan. Edit the text here to change what new clients start with.
create or replace function public.stage_template() returns jsonb language sql immutable as $$ select '[
  {"name": "Discovery", "detail": "We get to know your business and the site you are picturing: who it is for, what it needs to do, the look you like and how you want it built. We also gather every account we will need, so nothing holds up the build.",
   "steps": ["Kickoff call: your goals, customers and ideas", "Sites you like and the look and feel you want", "Pages and features agreed", "Accounts gathered: domain, hosting or Shopify, email, payments", "Content plan: logo, photos and text"]},
  {"name": "Design", "detail": "We build a rough design concept showing the basic layout of your key pages. You tell us what you like and what you would change, and we refine it until it feels right.",
   "steps": ["Rough layout of the homepage", "Layouts for the other key pages", "Your feedback: what you like and what to change", "Design approved"]},
  {"name": "Build", "detail": "We build the real site from the approved design, in three tiers.",
   "steps": ["Tier 1 · Foundation: pages, structure and theme", "Tier 2 · Features and content: products, forms, payments and connections", "Tier 3 · Polish: phone layouts, speed and finishing touches"]},
  {"name": "Final checks", "detail": "Before anything goes live we test everything, and you get a last look.",
   "steps": ["Tested on phones, tablets and computers", "Forms, checkout and emails tested", "Speed and Google (SEO) checks", "Your final review and sign-off"]},
  {"name": "Launch and hand over", "detail": "We put your site live on your domain and hand it over: how it works, your logins and what happens next.",
   "steps": ["Domain connected and site live", "Walkthrough of your site", "Logins and files handed over", "Your 30 free days of edits start"]}
]'::jsonb $$;

-- Replaces a client's stages with the standard plan. Stages before `cur` are done (with every step done),
-- `cur` is current, the rest upcoming. Dates already set on matching stages are kept.
create or replace function public.apply_stage_plan(client uuid, cur int) returns void
language plpgsql security definer set search_path = public as $$
declare t jsonb := public.stage_template(); i int; old public.stages; olds public.stages[]; st text;
begin
  olds := array(select s from public.stages s where s.client_id = client);
  delete from public.stages where client_id = client;
  for i in 0 .. jsonb_array_length(t) - 1 loop
    st := case when i < cur then 'done' when i = cur then 'current' else 'upcoming' end;
    old := null;
    select * into old from unnest(olds) o where lower(o.name) like lower(left(t->i->>'name', 5)) || '%' limit 1;
    insert into public.stages (client_id, position, name, when_text, status, start_date, end_date, detail, steps)
    values (client, i, t->i->>'name', coalesce(old.when_text, ''), st, old.start_date, old.end_date,
      coalesce(nullif(old.detail, ''), t->i->>'detail'),
      case when jsonb_array_length(coalesce(old.steps, '[]'::jsonb)) > 0 and st <> 'done' then old.steps
        else (select jsonb_agg(jsonb_build_object('t', x, 's', case when st = 'done' then 'done' else 'todo' end)) from jsonb_array_elements_text(t->i->'steps') x) end);
  end loop;
end $$;
revoke all on function public.apply_stage_plan(uuid, int) from public, anon, authenticated;
grant execute on function public.apply_stage_plan(uuid, int) to service_role;

-- The control center's "Use the 5-stage plan" button. Keeps where the project is.
create or replace function public.use_stage_plan(client uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.clients; curname text; cur int;
begin
  if not public.is_staff() then raise exception 'not allowed'; end if;
  select * into c from public.clients where id = client;
  if c.id is null then raise exception 'not found'; end if;
  select lower(name) into curname from public.stages where client_id = client and status = 'current' order by position limit 1;
  cur := case
    when c.phase = 'live' then 5
    when c.phase = 'final' then 3
    when curname like 'disc%' then 0
    when curname like 'design%' then 1
    when curname like 'build%' then 2
    when curname like 'final%' then 3
    when curname like 'launch%' then 4
    when c.phase = 'build' then 2
    else 0 end;
  perform public.apply_stage_plan(client, cur);
end $$;
revoke all on function public.use_stage_plan(uuid) from public, anon;
grant execute on function public.use_stage_plan(uuid) to authenticated;

-- Move every client still on the old four default stages (or none) to the new plan, keeping where they are.
do $$ declare r record; curname text; cur int; begin
  for r in select c.* from public.clients c
    where not exists (select 1 from public.stages s where s.client_id = c.id and s.name not in ('Discover', 'Design', 'Build', 'Launch and hand over'))
  loop
    select lower(name) into curname from public.stages where client_id = r.id and status = 'current' order by position limit 1;
    cur := case when r.phase = 'live' then 5 when r.phase = 'final' then 3 when curname like 'disc%' then 0 when curname like 'design%' then 1
      when curname like 'build%' then 2 when curname like 'launch%' then 4 when r.phase = 'build' then 2 else 0 end;
    perform public.apply_stage_plan(r.id, cur);
  end loop;
end $$;

notify pgrst, 'reload schema';
