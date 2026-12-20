-- NotaBR — banco de avaliações (Supabase / Postgres)
-- Cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar mais de uma vez.

create table if not exists public.reviews (
  id            uuid primary key default gen_random_uuid(),
  target_state  text not null,
  origin_state  text not null,
  rating        smallint not null,
  comment       text not null,
  created_at    timestamptz not null default now(),

  constraint reviews_target_uf check (target_state in (
    'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
    'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
  constraint reviews_origin_uf check (origin_state in (
    'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
    'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
  constraint reviews_rating_range check (rating between 1 and 10),
  constraint reviews_comment_len check (char_length(btrim(comment)) between 3 and 280)
);

create index if not exists reviews_target_created_idx
  on public.reviews (target_state, created_at desc);

-- Segurança: qualquer visitante pode ler. Avaliações novas só entram pela
-- Edge Function submit-review (supabase/functions/submit-review), que confere o
-- "não sou um robô" (Cloudflare Turnstile) e grava com a chave de servidor.
-- Ninguém edita ou apaga pelo site (só você, pelo painel do Supabase).
alter table public.reviews enable row level security;

drop policy if exists "Leitura pública" on public.reviews;
create policy "Leitura pública" on public.reviews
  for select to anon, authenticated using (true);

drop policy if exists "Envio público" on public.reviews;

revoke all on public.reviews from anon, authenticated;
grant select on public.reviews to anon, authenticated;

-- Tempo real: avaliações novas aparecem para quem está com o site aberto.
do $$
begin
  alter publication supabase_realtime add table public.reviews;
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- Médias e feed paginado
-- O site não baixa mais todas as avaliações: as médias por estado vêm prontas
-- da view state_stats (27 linhas) e as resenhas vêm em páginas de 30.

-- Morador = avaliou o próprio estado. Coluna calculada pelo banco, para o
-- feed poder filtrar Moradores/Visitantes direto na consulta.
alter table public.reviews
  add column if not exists is_resident boolean
  generated always as (origin_state = target_state) stored;

-- Feed geral: mais recentes primeiro (id desempata avaliações no mesmo instante).
create index if not exists reviews_created_id_idx
  on public.reviews (created_at desc, id desc);

-- Uma linha por estado avaliado: votos e soma das notas de moradores e de
-- visitantes (a média de qualquer recorte sai de soma ÷ votos) e quantos votos
-- cada nota de 1 a 10 recebeu. security_invoker: respeita a RLS da tabela.
create or replace view public.state_stats
with (security_invoker = true) as
select
  target_state,
  count(*) filter (where is_resident)::int                as res_count,
  coalesce(sum(rating) filter (where is_resident), 0)::int     as res_sum,
  count(*) filter (where not is_resident)::int            as vis_count,
  coalesce(sum(rating) filter (where not is_resident), 0)::int as vis_sum,
  array[
    count(*) filter (where rating = 1), count(*) filter (where rating = 2),
    count(*) filter (where rating = 3), count(*) filter (where rating = 4),
    count(*) filter (where rating = 5), count(*) filter (where rating = 6),
    count(*) filter (where rating = 7), count(*) filter (where rating = 8),
    count(*) filter (where rating = 9), count(*) filter (where rating = 10)
  ]::int[]                                                as dist
from public.reviews
group by target_state;

revoke all on public.state_stats from anon, authenticated;
grant select on public.state_stats to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Uma avaliação por estado por dia
-- Cada aparelho (identificado por um hash do código aleatório que o site guarda
-- no navegador) só avalia um mesmo estado uma vez por dia, no horário de Brasília. O hash fica numa tabela
-- separada, que ninguém lê pelo site, para não aparecer junto das resenhas.

create table if not exists public.review_limits (
  voter         text not null,
  target_state  text not null,
  day           date not null,
  created_at    timestamptz not null default now(),
  primary key (voter, target_state, day)
);

create index if not exists review_limits_day_idx on public.review_limits (day);

alter table public.review_limits enable row level security;
revoke all on public.review_limits from anon, authenticated;

-- Chamada só pela Edge Function (chave de servidor): marca o voto do dia e grava
-- a avaliação na mesma transação. Se a pessoa já avaliou esse estado hoje, a
-- chave primária barra com unique_violation (23505) e nada é gravado.
-- p_voter nulo (site antigo, sem código do aparelho) grava sem limite.
create or replace function public.submit_review(
  p_voter text,
  p_target text,
  p_origin text,
  p_rating smallint,
  p_comment text
)
returns setof public.reviews
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_voter is not null then
    -- limpeza: hashes de dias passados não servem mais para nada
    delete from public.review_limits where day < today - 1;
    insert into public.review_limits (voter, target_state, day)
      values (p_voter, p_target, today);
  end if;

  return query
    with ins as (
      insert into public.reviews (target_state, origin_state, rating, comment)
      values (p_target, p_origin, p_rating, p_comment)
      returning *
    )
    select * from ins;
end $$;

revoke all on function public.submit_review(text, text, text, smallint, text)
  from public, anon, authenticated;
grant execute on function public.submit_review(text, text, text, smallint, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Respostas e reações (👍/👎) nas avaliações
-- Qualquer visitante responde a uma avaliação (com o "não sou um robô") e dá
-- joinha para cima ou para baixo (um por aparelho, pode trocar ou tirar).
-- Tudo entra pela Edge Function submit-review com a chave de servidor.
-- As contagens ficam prontas em colunas de reviews, mantidas por gatilhos, para
-- o feed não precisar de outra consulta.

alter table public.reviews add column if not exists up_count    int not null default 0;
alter table public.reviews add column if not exists down_count  int not null default 0;
alter table public.reviews add column if not exists reply_count int not null default 0;

create table if not exists public.review_replies (
  id          uuid primary key default gen_random_uuid(),
  review_id   uuid not null references public.reviews (id) on delete cascade,
  comment     text not null,
  created_at  timestamptz not null default now(),
  constraint review_replies_comment_len check (char_length(btrim(comment)) between 3 and 280)
);

-- Estado de quem respondeu (aparece como o selo "De SP" / "Morador").
-- Nulo só nas respostas gravadas antes de o campo existir.
alter table public.review_replies add column if not exists origin_state text;
do $$
begin
  alter table public.review_replies add constraint review_replies_origin_uf check (origin_state in (
    'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
    'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'));
exception when duplicate_object then null;
end $$;

create index if not exists review_replies_review_idx
  on public.review_replies (review_id, created_at);

alter table public.review_replies enable row level security;

drop policy if exists "Leitura pública" on public.review_replies;
create policy "Leitura pública" on public.review_replies
  for select to anon, authenticated using (true);

revoke all on public.review_replies from anon, authenticated;
grant select on public.review_replies to anon, authenticated;

-- Um voto por aparelho por avaliação. voter = mesmo hash do limite diário;
-- a tabela não é lida pelo site.
create table if not exists public.review_votes (
  review_id   uuid not null references public.reviews (id) on delete cascade,
  voter       text not null,
  value       smallint not null,
  created_at  timestamptz not null default now(),
  primary key (review_id, voter),
  constraint review_votes_value check (value in (-1, 1))
);

alter table public.review_votes enable row level security;
revoke all on public.review_votes from anon, authenticated;

-- Recontam a avaliação afetada a cada mudança (inclusive apagar pelo painel).
create or replace function public.recount_review_votes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  rid uuid := coalesce(new.review_id, old.review_id);
begin
  update public.reviews r set
    up_count   = (select count(*) from public.review_votes v where v.review_id = rid and v.value = 1),
    down_count = (select count(*) from public.review_votes v where v.review_id = rid and v.value = -1)
  where r.id = rid;
  return null;
end $$;

drop trigger if exists review_votes_recount on public.review_votes;
create trigger review_votes_recount
  after insert or update or delete on public.review_votes
  for each row execute function public.recount_review_votes();

create or replace function public.recount_review_replies()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  rid uuid := coalesce(new.review_id, old.review_id);
begin
  update public.reviews r set
    reply_count = (select count(*) from public.review_replies x where x.review_id = rid)
  where r.id = rid;
  return null;
end $$;

drop trigger if exists review_replies_recount on public.review_replies;
create trigger review_replies_recount
  after insert or delete on public.review_replies
  for each row execute function public.recount_review_replies();

revoke all on function public.recount_review_votes() from public, anon, authenticated;
revoke all on function public.recount_review_replies() from public, anon, authenticated;

-- Chamada só pela Edge Function: p_value 1 (👍), -1 (👎) ou 0 (tira o voto).
-- Devolve as contagens novas; nenhuma linha se a avaliação não existe.
create or replace function public.react_review(p_voter text, p_review uuid, p_value smallint)
returns table (up_count int, down_count int)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.reviews where id = p_review) then
    return;
  end if;
  if p_value = 0 then
    delete from public.review_votes where review_id = p_review and voter = p_voter;
  else
    insert into public.review_votes (review_id, voter, value)
      values (p_review, p_voter, p_value)
      on conflict (review_id, voter) do update set value = excluded.value;
  end if;
  return query select r.up_count, r.down_count from public.reviews r where r.id = p_review;
end $$;

revoke all on function public.react_review(text, uuid, smallint) from public, anon, authenticated;
grant execute on function public.react_review(text, uuid, smallint) to service_role;

-- ---------------------------------------------------------------------------
-- Avisos de resposta (sininho no site e notificação do navegador)
-- O site não tem login: quem escreveu é reconhecido pelo mesmo hash do código
-- do aparelho usado no limite diário. Quando alguém responde a uma avaliação,
-- o autor dela e quem já respondeu na conversa (menos quem acabou de
-- responder) ganham um aviso. Nada disso é lido pelo site direto: os avisos
-- passam pela Edge Function, que sabe o hash do aparelho.
-- Avaliações e respostas gravadas antes disto não têm autor e não geram aviso.

create table if not exists public.review_authors (
  review_id  uuid primary key references public.reviews (id) on delete cascade,
  voter      text not null
);

create table if not exists public.reply_authors (
  reply_id   uuid primary key references public.review_replies (id) on delete cascade,
  review_id  uuid not null references public.reviews (id) on delete cascade,
  voter      text not null
);

create index if not exists reply_authors_review_idx on public.reply_authors (review_id);

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  voter       text not null,
  review_id   uuid not null references public.reviews (id) on delete cascade,
  reply_id    uuid not null references public.review_replies (id) on delete cascade,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  unique (voter, reply_id)
);

create index if not exists notifications_voter_idx
  on public.notifications (voter, created_at desc);

-- Assinaturas de notificação do navegador (Web Push), uma por navegador.
create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  voter       text not null,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);

create index if not exists push_subscriptions_voter_idx on public.push_subscriptions (voter);

alter table public.review_authors enable row level security;
alter table public.reply_authors enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
revoke all on public.review_authors from anon, authenticated;
revoke all on public.reply_authors from anon, authenticated;
revoke all on public.notifications from anon, authenticated;
revoke all on public.push_subscriptions from anon, authenticated;

-- submit_review agora também guarda quem escreveu a avaliação.
create or replace function public.submit_review(
  p_voter text,
  p_target text,
  p_origin text,
  p_rating smallint,
  p_comment text
)
returns setof public.reviews
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  r public.reviews;
begin
  if p_voter is not null then
    -- limpeza: hashes de dias passados não servem mais para nada
    delete from public.review_limits where day < today - 1;
    insert into public.review_limits (voter, target_state, day)
      values (p_voter, p_target, today);
  end if;

  insert into public.reviews (target_state, origin_state, rating, comment)
    values (p_target, p_origin, p_rating, p_comment)
    returning * into r;

  if p_voter is not null then
    insert into public.review_authors (review_id, voter) values (r.id, p_voter);
  end if;

  return next r;
end $$;

-- Grava a resposta, guarda o autor e avisa a conversa. Devolve a resposta e as
-- assinaturas de navegador de quem foi avisado, para a Edge Function mandar
-- a notificação. Avaliação inexistente: foreign_key_violation (23503).
create or replace function public.reply_review(
  p_voter text,
  p_review uuid,
  p_origin text,
  p_comment text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  x public.review_replies;
  target text;
  pushes jsonb;
begin
  insert into public.review_replies (review_id, comment, origin_state)
    values (p_review, p_comment, p_origin)
    returning * into x;

  if p_voter is not null then
    insert into public.reply_authors (reply_id, review_id, voter)
      values (x.id, p_review, p_voter);
  end if;

  insert into public.notifications (voter, review_id, reply_id)
    select distinct v.voter, p_review, x.id
    from (
      select voter from public.review_authors where review_id = p_review
      union
      select voter from public.reply_authors where review_id = p_review
    ) v
    where v.voter is distinct from p_voter
  on conflict do nothing;

  select target_state into target from public.reviews where id = p_review;

  select coalesce(jsonb_agg(jsonb_build_object(
           'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    into pushes
    from public.push_subscriptions s
    join public.notifications n on n.voter = s.voter and n.reply_id = x.id;

  return jsonb_build_object(
    'reply', jsonb_build_object(
      'id', x.id, 'review_id', x.review_id, 'origin_state', x.origin_state,
      'comment', x.comment, 'created_at', x.created_at),
    'target_state', target,
    'pushes', pushes
  );
end $$;

-- Avisos do aparelho, mais novos primeiro, com o texto da resposta e o estado
-- da avaliação. p_mark_read marca todos como lidos depois de listar.
create or replace function public.list_notifications(p_voter text, p_mark_read boolean default false)
returns table (
  id uuid,
  review_id uuid,
  reply_id uuid,
  target_state text,
  origin_state text,
  comment text,
  own_review boolean,
  created_at timestamptz,
  read boolean
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
    select n.id, n.review_id, n.reply_id, r.target_state, x.origin_state, x.comment,
           exists (select 1 from public.review_authors a
                   where a.review_id = n.review_id and a.voter = p_voter),
           n.created_at, n.read_at is not null
    from public.notifications n
    join public.reviews r on r.id = n.review_id
    join public.review_replies x on x.id = n.reply_id
    where n.voter = p_voter
    order by n.created_at desc
    limit 30;

  if p_mark_read then
    update public.notifications set read_at = now()
      where voter = p_voter and read_at is null;
  end if;
end $$;

revoke all on function public.reply_review(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.reply_review(text, uuid, text, text) to service_role;
revoke all on function public.list_notifications(text, boolean) from public, anon, authenticated;
grant execute on function public.list_notifications(text, boolean) to service_role;
