-- Tablet remote + server-side drawing (adds only; nothing existing is removed)
create table if not exists app.pairs(
  id text primary key,
  tok_hash text unique not null,
  label text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_seen timestamptz,
  draws int not null default 0
);
create table if not exists app.draw_reqs(req text primary key, result jsonb not null, at timestamptz not null default now());
revoke all on app.pairs, app.draw_reqs from public, anon, authenticated;

create or replace function app.pair_id(p_pair text) returns text
language sql stable security definer set search_path = '' as $$
  select p.id from app.pairs p
   where p.tok_hash = encode(extensions.digest(coalesce(p_pair, ''), 'sha256'), 'hex')
     and p.revoked_at is null and p.expires_at > now();
$$;

-- who can still be drawn for a prize (same rules as the browser's pool())
create or replace function app.draw_pool(p_prize text)
returns table(pid text, pname text, dept text, emp text, num int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare cfg jsonb; pz jsonb; nmax int; nmode boolean; keep boolean; donorok boolean; chk boolean; depts jsonb;
begin
  select x.data into cfg from app.docs x where x.path = 'meta/config'; cfg := coalesce(cfg, '{}'::jsonb);
  select x.data into pz from app.docs x where x.path = 'prizes/' || coalesce(p_prize, '');
  if pz is null then return; end if;
  nmax := floor(coalesce(case when cfg->>'numMax' ~ '^[0-9.]+$' then (cfg->>'numMax')::numeric end, 0));
  nmode := coalesce(cfg->>'mode', '') = 'number' and nmax > 0;
  keep := coalesce(pz->>'keepWinners', 'false') = 'true';
  donorok := coalesce(cfg->>'donorRedraw', 'false') = 'true';
  chk := coalesce(cfg->>'checkedInOnly', 'false') = 'true';
  depts := case when jsonb_typeof(pz->'depts') = 'array' then pz->'depts' else '[]'::jsonb end;
  return query
  with base as (
    select 'n' || g::text as bid, g::text || ' 號' as bname, ''::text as bdept, ''::text as bemp, g as bnum
      from generate_series(1, least(2000, nmax)) g where nmode
    union all
    select x.id, x.data->>'name', coalesce(x.data->>'dept', ''), coalesce(x.data->>'empNo', ''), null::int
      from app.docs x
     where not nmode and x.col = 'people'
       and coalesce(x.data->>'eligible', 'true') <> 'false'
       and (not chk or coalesce(x.data->>'checkedIn', 'false') = 'true')
       and (jsonb_array_length(depts) = 0 or depts ? coalesce(x.data->>'dept', ''))
  ), dr as (select d.data as dd from app.docs d where d.col = 'draws')
  select b.bid, b.bname, b.bdept, b.bemp, b.bnum from base b
   where not exists (select 1 from dr where dr.dd->>'prizeId' = p_prize and coalesce(dr.dd->>'status', '') <> 'void' and dr.dd->>'personId' = b.bid)
     and (keep or not exists (select 1 from dr where dr.dd->>'status' = 'won' and dr.dd->>'personId' = b.bid))
     and (keep or donorok or not exists (select 1 from dr where dr.dd->>'status' = 'donated' and dr.dd->>'personId' = b.bid));
end $$;

create or replace function app.prize_left(p_prize text) returns int
language sql stable security definer set search_path = '' as $$
  select greatest(0, coalesce((select case when x.data->>'qty' ~ '^[0-9]+$' then (x.data->>'qty')::int else 0 end
                                 from app.docs x where x.path = 'prizes/' || coalesce(p_prize, '')), 0)
                     - (select count(*)::int from app.docs d where d.col = 'draws' and d.data->>'prizeId' = p_prize and d.data->>'status' = 'won'));
$$;

-- the one place winners are chosen: locked, secure random, saved before anyone sees them, a repeated request gets the same answer
create or replace function app.do_draw(p_prize text, p_n int, p_req text, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; pz jsonb; lft int; n int; bt text; t0 bigint; docs jsonb := '[]'::jsonb; names jsonb := '[]'::jsonb;
        rec record; i int := 0; did text; d jsonb; opn record; k int := 0;
begin
  if p_req is null or length(p_req) < 8 or length(p_req) > 64 then return jsonb_build_object('ok', false, 'err', 'bad'); end if;
  select q.result into r from app.draw_reqs q where q.req = p_req;
  if r is not null then return r || jsonb_build_object('repeat', true); end if;
  perform pg_advisory_xact_lock(hashtext('lucky-draw:draw'));
  select q.result into r from app.draw_reqs q where q.req = p_req;
  if r is not null then return r || jsonb_build_object('repeat', true); end if;
  select x.data into pz from app.docs x where x.path = 'prizes/' || coalesce(p_prize, '') for update;
  if pz is null then return jsonb_build_object('ok', false, 'err', 'prize'); end if;
  lft := app.prize_left(p_prize);
  if lft = 0 then
    r := jsonb_build_object('ok', false, 'err', 'done');
    insert into app.draw_reqs(req, result) values (p_req, r);
    return r;
  end if;
  n := least(greatest(coalesce(p_n, lft), 1), lft);
  bt := encode(extensions.gen_random_bytes(9), 'hex');
  t0 := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  for rec in select * from app.draw_pool(p_prize) order by extensions.gen_random_bytes(16) limit n loop
    did := encode(extensions.gen_random_bytes(9), 'hex');
    d := jsonb_build_object('prizeId', p_prize, 'prizeName', pz->>'name', 'amount', pz->'amount',
                            'personId', rec.pid, 'personName', rec.pname, 'dept', rec.dept, 'empNo', rec.emp,
                            'at', t0 + i, 'batch', bt, 'status', 'won', 'by', p_by);
    if rec.num is not null then d := d || jsonb_build_object('num', rec.num); end if;
    insert into app.docs(path, col, id, data) values ('draws/' || did, 'draws', did, d);
    docs := docs || jsonb_build_array(d || jsonb_build_object('id', did));
    names := names || jsonb_build_array(rec.pname);
    i := i + 1;
  end loop;
  if i = 0 then return jsonb_build_object('ok', false, 'err', 'empty'); end if;
  for opn in select x.path from app.docs x
              where x.col = 'draws' and x.data->>'prizeId' = p_prize and x.data->>'status' = 'donated' and coalesce(x.data->>'refilledBy', '') = ''
              order by x.data->>'donatedAt' nulls last limit i loop
    update app.docs set data = data || jsonb_build_object('refilledBy', docs->k->>'id', 'refilledName', docs->k->>'personName'), updated_at = now()
     where path = opn.path;
    k := k + 1;
  end loop;
  insert into app.docs(path, col, id, data)
  values ('meta/stage', 'meta', 'stage', jsonb_build_object('prizeId', p_prize, 'phase', 'revealed', 'batch', bt, 'winners', names, 'at', t0, 'by', p_by, 'n', i))
  on conflict (path) do update set data = excluded.data, updated_at = now();
  r := jsonb_build_object('ok', true, 'batch', bt, 'n', i, 'left', lft - i, 'docs', docs);
  insert into app.draw_reqs(req, result) values (p_req, r);
  delete from app.draw_reqs q where q.at < now() - interval '2 days';
  return r;
end $$;

-- staff (back end or the stage's control bar)
create or replace function public.adm_draw(p_token text, p_prize text, p_n int, p_req text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.sess_ok(p_token) then return jsonb_build_object('ok', false, 'err', 'auth'); end if;
  return app.do_draw(p_prize, p_n, p_req, 'staff');
end $$;

-- tablet: may only draw the prize staff put on stage, all its places at once; never sees names
create or replace function public.tab_draw(p_pair text, p_prize text, p_req text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pid text; st jsonb; r jsonb;
begin
  pid := app.pair_id(p_pair);
  if pid is null then return jsonb_build_object('ok', false, 'err', 'pair'); end if;
  select x.data into st from app.docs x where x.path = 'meta/stage';
  if coalesce(st->>'prizeId', '') = '' or st->>'prizeId' <> coalesce(p_prize, '') then
    return jsonb_build_object('ok', false, 'err', 'moved');
  end if;
  r := app.do_draw(p_prize, null, p_req, 'tablet');
  update app.pairs set last_seen = now(),
         draws = draws + case when r->>'ok' = 'true' and r->>'repeat' is null then 1 else 0 end
   where id = pid;
  return jsonb_build_object('ok', r->'ok', 'err', r->'err', 'n', r->'n', 'left', r->'left', 'batch', r->'batch');
end $$;

create or replace function public.tab_status(p_pair text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pid text; ex timestamptz; st jsonb; cfg jsonb; pz jsonb; pr text; pc int := 0;
begin
  select p.id, p.expires_at into pid, ex from app.pairs p
   where p.tok_hash = encode(extensions.digest(coalesce(p_pair, ''), 'sha256'), 'hex') and p.revoked_at is null and p.expires_at > now();
  if pid is null then return jsonb_build_object('ok', false, 'err', 'pair'); end if;
  update app.pairs set last_seen = now() where id = pid;
  select x.data into st from app.docs x where x.path = 'meta/stage'; st := coalesce(st, '{}'::jsonb);
  select x.data into cfg from app.docs x where x.path = 'meta/config'; cfg := coalesce(cfg, '{}'::jsonb);
  pr := st->>'prizeId';
  select x.data into pz from app.docs x where x.path = 'prizes/' || coalesce(pr, '');
  if pz is not null then select count(*) into pc from app.draw_pool(pr); end if;
  return jsonb_build_object('ok', true, 'title', cfg->>'title', 'sub', cfg->>'sub',
    'prize', case when pz is null then null else jsonb_build_object('id', pr, 'name', pz->>'name', 'theme', pz->>'theme',
               'qty', pz->'qty', 'left', app.prize_left(pr), 'pool', pc, 'bonus', coalesce(pz->>'type', '') = 'bonus') end,
    'phase', coalesce(st->>'phase', 'idle'), 'batch', st->>'batch', 'shown', st->>'shown', 'by', st->>'by', 'at', st->'at',
    'now', (extract(epoch from now()) * 1000)::bigint, 'exp', (extract(epoch from ex) * 1000)::bigint);
end $$;

create or replace function public.adm_pair_new(p_token text, p_hours int, p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text; i text; h int; ex timestamptz;
begin
  if not app.sess_ok(p_token) then return jsonb_build_object('ok', false, 'err', 'auth'); end if;
  h := greatest(1, least(coalesce(p_hours, 12), 48));
  t := encode(extensions.gen_random_bytes(24), 'hex'); i := encode(extensions.gen_random_bytes(6), 'hex'); ex := now() + make_interval(hours => h);
  insert into app.pairs(id, tok_hash, label, expires_at)
  values (i, encode(extensions.digest(t, 'sha256'), 'hex'), left(btrim(coalesce(p_label, '')), 40), ex);
  return jsonb_build_object('ok', true, 'id', i, 'token', t, 'exp', (extract(epoch from ex) * 1000)::bigint);
end $$;

create or replace function public.adm_pair_list(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.sess_ok(p_token) then return jsonb_build_object('ok', false, 'err', 'auth'); end if;
  return jsonb_build_object('ok', true, 'now', (extract(epoch from now()) * 1000)::bigint, 'pairs', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'draws', p.draws,
             'created', (extract(epoch from p.created_at) * 1000)::bigint, 'exp', (extract(epoch from p.expires_at) * 1000)::bigint,
             'seen', (extract(epoch from p.last_seen) * 1000)::bigint, 'revoked', p.revoked_at is not null,
             'active', p.revoked_at is null and p.expires_at > now()) order by p.created_at desc)
      from app.pairs p where p.created_at > now() - interval '7 days'), '[]'::jsonb));
end $$;

-- p_id null revokes every live pairing
create or replace function public.adm_pair_revoke(p_token text, p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not app.sess_ok(p_token) then return jsonb_build_object('ok', false, 'err', 'auth'); end if;
  update app.pairs set revoked_at = now() where revoked_at is null and (p_id is null or id = p_id);
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'n', n);
end $$;

revoke all on function app.pair_id(text), app.draw_pool(text), app.prize_left(text), app.do_draw(text, int, text, text) from public, anon, authenticated;
revoke all on function public.adm_draw(text, text, int, text), public.tab_draw(text, text, text), public.tab_status(text),
  public.adm_pair_new(text, int, text), public.adm_pair_list(text), public.adm_pair_revoke(text, text) from public, authenticated;
grant execute on function public.adm_draw(text, text, int, text), public.tab_draw(text, text, text), public.tab_status(text),
  public.adm_pair_new(text, int, text), public.adm_pair_list(text), public.adm_pair_revoke(text, text) to anon, service_role;
