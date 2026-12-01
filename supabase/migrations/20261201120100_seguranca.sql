-- =====================================================================
-- Benni Cafés · 02 · Segurança (RLS e permissões)
--
-- Regra geral:
--   * Catálogo (cafés publicados, produtores, planos, textos do site,
--     café do mês, posts do Instagram marcados): qualquer um LÊ.
--   * Avise-me: qualquer um INSERE o próprio e-mail; só o dono lê.
--   * Todo o resto (clientes, pedidos, financeiro, estoque, cupons,
--     assinaturas): só o dono, lendo e gravando.
--   * O que o cliente faz no site (comprar, ver os próprios pedidos,
--     validar cupom) vai passar por funções do servidor na fase 2;
--     ele nunca escreve direto nessas tabelas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- "Esta sessão é do dono?"
-- security definer: lê admins sem depender da RLS de admins.
-- Fica no schema privado (fora da API), mas as policies precisam
-- executá-la com o papel de quem consulta, então anon/authenticated
-- recebem USAGE no schema e EXECUTE nela. Para anon devolve sempre false.
-- ---------------------------------------------------------------------
create or replace function privado.e_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()));
$$;

grant usage on schema privado to anon, authenticated;
revoke execute on all functions in schema privado from public, anon, authenticated;
grant execute on function privado.e_admin() to anon, authenticated;

-- Pergunta que a tela de login do painel faz depois de entrar.
create or replace function public.sou_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select privado.e_admin();
$$;
revoke execute on function public.sou_admin() from public, anon;
grant execute on function public.sou_admin() to authenticated;

-- ---------------------------------------------------------------------
-- RLS ligada em TODAS as tabelas
-- ---------------------------------------------------------------------
alter table public.admins             enable row level security;
alter table public.produtores         enable row level security;
alter table public.cafes              enable row level security;
alter table public.planos             enable row level security;
alter table public.conteudo_site      enable row level security;
alter table public.cafe_do_mes        enable row level security;
alter table public.instagram_posts    enable row level security;
alter table public.clientes           enable row level security;
alter table public.cupons             enable row level security;
alter table public.pedidos            enable row level security;
alter table public.pedido_itens       enable row level security;
alter table public.assinaturas        enable row level security;
alter table public.avise_me           enable row level security;
alter table public.lancamentos        enable row level security;
alter table public.estoque_movimentos enable row level security;

-- ---------------------------------------------------------------------
-- Permissões de tabela (a RLS filtra linha; o GRANT decide se o papel
-- chega a tocar a tabela). O Supabase concede tudo a anon e
-- authenticated por padrão; aqui fechamos o que anon não deve nem tentar.
-- ---------------------------------------------------------------------
revoke all on public.admins, public.clientes, public.cupons, public.pedidos,
              public.pedido_itens, public.assinaturas, public.lancamentos,
              public.estoque_movimentos
  from anon;

revoke insert, update, delete, truncate on public.produtores, public.cafes, public.planos,
              public.conteudo_site, public.cafe_do_mes, public.instagram_posts
  from anon;

revoke update, delete, truncate on public.avise_me from anon;
revoke select on public.avise_me from anon;

-- Ninguém além do dono (pelo painel, via RLS) mexe na tabela admins;
-- incluir admin é feito à mão no SQL Editor.
revoke insert, update, delete, truncate on public.admins from authenticated;

-- ---------------------------------------------------------------------
-- admins: cada um vê só a própria linha
-- ---------------------------------------------------------------------
create policy "admin ve a propria linha" on public.admins
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Catálogo: leitura pública, escrita só do dono
-- ---------------------------------------------------------------------
create policy "catalogo: todos leem produtores" on public.produtores
  for select to anon, authenticated using (true);
create policy "catalogo: dono grava produtores" on public.produtores
  for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));

create policy "catalogo: todos leem cafes publicados" on public.cafes
  for select to anon, authenticated using (ativo or (select privado.e_admin()));
create policy "catalogo: dono insere cafes" on public.cafes
  for insert to authenticated with check ((select privado.e_admin()));
create policy "catalogo: dono altera cafes" on public.cafes
  for update to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));
create policy "catalogo: dono apaga cafes" on public.cafes
  for delete to authenticated using ((select privado.e_admin()));

create policy "catalogo: todos leem planos" on public.planos
  for select to anon, authenticated using (ativo or (select privado.e_admin()));
create policy "catalogo: dono grava planos" on public.planos
  for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));

create policy "catalogo: todos leem o site" on public.conteudo_site
  for select to anon, authenticated using (true);
create policy "catalogo: dono grava o site" on public.conteudo_site
  for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));

create policy "catalogo: todos leem o cafe do mes" on public.cafe_do_mes
  for select to anon, authenticated using (true);
create policy "catalogo: dono grava o cafe do mes" on public.cafe_do_mes
  for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));

create policy "catalogo: todos leem posts marcados" on public.instagram_posts
  for select to anon, authenticated using (no_site or (select privado.e_admin()));
create policy "catalogo: dono grava posts" on public.instagram_posts
  for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));

-- ---------------------------------------------------------------------
-- Avise-me: qualquer um se inscreve; só o dono lê e apaga.
-- Inscrição só em café publicado (evita lixo em id inventado).
-- ---------------------------------------------------------------------
create policy "avise-me: qualquer um se inscreve" on public.avise_me
  for insert to anon, authenticated
  with check (
    avisado_em is null
    and exists (select 1 from public.cafes c where c.id = cafe_id and c.ativo)
  );
create policy "avise-me: dono le" on public.avise_me
  for select to authenticated using ((select privado.e_admin()));
create policy "avise-me: dono altera" on public.avise_me
  for update to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));
create policy "avise-me: dono apaga" on public.avise_me
  for delete to authenticated using ((select privado.e_admin()));

-- ---------------------------------------------------------------------
-- Operação: só o dono
-- ---------------------------------------------------------------------
create policy "dono: clientes"    on public.clientes           for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));
create policy "dono: cupons"      on public.cupons             for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));
create policy "dono: pedidos"     on public.pedidos            for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));
create policy "dono: itens"       on public.pedido_itens       for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));
create policy "dono: assinaturas" on public.assinaturas        for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));
create policy "dono: financeiro"  on public.lancamentos        for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));
create policy "dono: estoque"     on public.estoque_movimentos for select to authenticated using ((select privado.e_admin()));
create policy "dono: estoque entra" on public.estoque_movimentos for insert to authenticated with check ((select privado.e_admin()));
-- Movimento de estoque não se edita nem se apaga: corrige-se com outro movimento.
revoke update, delete, truncate on public.estoque_movimentos from authenticated;
