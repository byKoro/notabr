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

-- Segurança: qualquer visitante pode ler e enviar; ninguém pode editar ou apagar
-- pelo site (só você, pelo painel do Supabase).
alter table public.reviews enable row level security;

drop policy if exists "Leitura pública" on public.reviews;
create policy "Leitura pública" on public.reviews
  for select to anon, authenticated using (true);

drop policy if exists "Envio público" on public.reviews;
create policy "Envio público" on public.reviews
  for insert to anon, authenticated with check (true);

-- O site só pode preencher estas 4 colunas: id e data são sempre do servidor,
-- então ninguém consegue inventar a data de uma avaliação.
revoke all on public.reviews from anon, authenticated;
grant select on public.reviews to anon, authenticated;
grant insert (target_state, origin_state, rating, comment)
  on public.reviews to anon, authenticated;

-- Tempo real: avaliações novas aparecem para quem está com o site aberto.
do $$
begin
  alter publication supabase_realtime add table public.reviews;
exception when duplicate_object then null;
end $$;
