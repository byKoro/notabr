# NotaBR — avaliação pública dos 27 estados

Mapa de calor do Brasil com notas de 1 a 10 e resenhas curtas de moradores e visitantes.

## Colocar no ar (GitHub Pages + Supabase, grátis)

### 1. Banco (Supabase)
1. Crie uma conta em supabase.com e um projeto novo (região São Paulo).
2. Abra **SQL Editor**, cole todo o `supabase/schema.sql` e clique em **Run**.
   Isso cria a tabela `reviews` vazia, a view `state_stats` com as médias, as
   regras de segurança e o tempo real. Pode rodar de novo sem perder dados
   (é assim que se aplica uma mudança nova no arquivo).
3. Em **Project Settings → API** (ou **Data API**), copie a **Project URL** e a
   chave **anon / publishable**. Essa chave é pública por natureza; quem protege
   o banco são as regras do SQL. Nunca use a chave `service_role`/secret no site.

### 2. Site (GitHub Pages)
1. Crie um repositório no GitHub e envie esta pasta para a branch `main`.
2. No repositório: **Settings → Secrets and variables → Actions → aba Variables**,
   crie duas variáveis:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
3. **Settings → Pages → Source: GitHub Actions**.
4. Vá em **Actions** e rode o workflow "Publicar no GitHub Pages" (ou faça um push).
   O site sai em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.

### 3. Domínio próprio (opcional)
Em **Settings → Pages → Custom domain**, digite o domínio e crie no seu
registrador os registros DNS que o GitHub indicar. Depois rode o workflow de novo:
ele detecta o domínio e passa a publicar na raiz sozinho.

## Rodar localmente

```bash
cp .env.example .env.local   # e preencha com os dados do Supabase
npm install
npm run dev
```

## Stack

Next.js 15 (App Router) · TypeScript · Tailwind v4 · shadcn/ui (Base UI) · lucide-react ·
react-simple-maps + topojson-client · @tanstack/react-table v8 · recharts ·
react-hook-form + zod · sonner.

## Estrutura

```
public/br-states.json          TopoJSON dos estados (id = sigla AC–TO)
src/lib/states.ts              27 UFs e nomes
src/lib/reviews.ts             tipos, schema zod, médias, escala de calor, data relativa
src/hooks/use-reviews.ts       médias (view), resenhas paginadas, envio e tempo real
src/lib/supabase.ts            cliente Supabase
supabase/schema.sql            tabela, view de médias, validações e regras de segurança
.github/workflows/deploy.yml   build estático e publicação no Pages
src/components/app-shell.tsx   header, layout desktop/mobile, drawer do estado
src/components/brazil-map.tsx  mapa interativo + legenda
src/components/state-panel.tsx resumo, Moradores vs Visitantes, distribuição 1–10, feed
src/components/review-form.tsx formulário (Dialog no desktop / Drawer no mobile)
src/components/ranking-table.tsx ranking ordenável
src/app/estado/[uf]/page.tsx   página de cada estado (/estado/sp/) com título, descrição e prévia própria
src/app/estado/[uf]/og.png/    imagem de prévia por estado, gerada no build
src/components/state-page.tsx  conteúdo da página do estado
src/app/sitemap.ts, robots.ts  sitemap.xml com as 28 páginas e robots.txt
```

## Dados

Tudo fica na tabela `reviews` do Supabase. O banco valida UF, nota (1–10) e
comentário (3–280 caracteres). O site só lê direto da tabela; avaliações novas
passam pela Edge Function `submit-review`, que confere o "não sou um robô"
(Cloudflare Turnstile) antes de gravar. Editar ou apagar só pelo painel do
Supabase (Table Editor).

O site não baixa a tabela inteira: as médias e votos por estado vêm prontos da
view `state_stats` (uma linha por estado) e as resenhas vêm de 30 em 30, já
filtradas no banco (estado, Moradores/Visitantes, últimos 7 dias).

Verificação "não sou um robô":
- Chave pública: `NEXT_PUBLIC_TURNSTILE_SITE_KEY` em `.env.production`.
- Chave secreta: segredo `TURNSTILE_SECRET_KEY` em Supabase → Edge Functions → Secrets
  (nunca no repositório).
- Se usar domínio próprio, adicione-o também na lista de hostnames do widget no Cloudflare.

O mapa usa a geometria de `click_that_hood/brazil-states.geojson`
(Code for America), simplificada para TopoJSON.
