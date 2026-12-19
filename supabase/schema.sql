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
