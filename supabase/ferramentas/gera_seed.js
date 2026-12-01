// Gera a migration de dados iniciais a partir de dados.json (extraído do protótipo).
const fs = require('fs');
const [, , entrada, saida] = process.argv;
const d = JSON.parse(fs.readFileSync(entrada, 'utf8'));

const cafes = d.cafes.map((c, i) => ({
  id: c.id, nome: c.nome, perfil: c.perfil, regiao: c.regiao || '', altitude: c.altitude || '',
  variedade: c.variedade || '', processo: c.processo || '', torra: c.torra || '', sca: c.sca ?? null,
  notas: c.notas || [], descricao: c.descricao || '', unidade: c.unidade || null, preco: c.preco,
  precos: c.precos || null, ficha: c.ficha || null, foto: c.foto || null, cor: c.cor,
  ativo: !!c.ativo, destaque: !!c.destaque, ordem: i + 1,
}));
const site = { ...d.site, instagram_mostrar_no_site: true };
const produtores = d.produtores.map((p, i) => ({ ...p, ordem: i + 1 }));
const planos = Object.entries(d.planos).map(([id, p]) => ({ id, nome: p.nome, descricao: p.desc, precos: p.precos }));
const posts = d.posts.map((p, i) => ({ img: p.img, legenda: p.legenda, cafe_id: p.cafeId || null, no_site: !!p.noSite, ordem: i + 1, dias: Math.round((Date.now() - new Date(p.data)) / 864e5) }));
const cupons = d.cupons.filter(c => ['BEMVINDO10', 'AMIGO5'].includes(c.codigo))
  .map(c => ({ codigo: c.codigo, tipo: c.tipo, valor: c.valor, limite: c.limite, primeira: !!c.primeira, embalagem: !!c.embalagem }));

const doc = JSON.stringify({ site, produtores, cafes, planos, posts, cupons, cafe_do_mes: d.cafeDoMes }, null, 1);
if (doc.includes('$dados$')) throw new Error('marcador de dollar-quote aparece nos dados');

const sql = `-- =====================================================================
-- Benni Cafés · 05 · Dados iniciais
-- Gerado a partir do protótipo (dadosPadrao em prototipo/index.html, 01/12/2026).
-- Entram só os dados REAIS do negócio: cafés, preços, produtor, textos e
-- contatos do site, planos, cupons em uso e posts do Instagram.
-- NÃO entram os clientes, pedidos, assinantes e lançamentos de exemplo.
--
-- ⚠️ Estoque começa em ZERO em todos os cafés (o do protótipo era inventado).
--    No primeiro dia o dono lança a torra em Estoque › Entrada; até lá o
--    site mostra os cafés como esgotados.
-- Os cupons entram com 0 usos e sem data para vencer.
-- =====================================================================

with d as (select $dados$${doc}$dados$::jsonb as j)
, s as (
  insert into public.conteudo_site (id, dados, frete_gratis)
  select 1, j->'site', 200 from d
  on conflict (id) do nothing
  returning 1
)
, p as (
  insert into public.produtores (id, nome, fazenda, cidade, historia, foto, ordem)
  select x->>'id', x->>'nome', coalesce(x->>'fazenda', ''), coalesce(x->>'cidade', ''),
         coalesce(x->>'historia', ''), x->>'foto', (x->>'ordem')::int
    from d, jsonb_array_elements(j->'produtores') x
  on conflict (id) do nothing
  returning 1
)
, pl as (
  insert into public.planos (id, nome, descricao, precos)
  select x->>'id', x->>'nome', coalesce(x->>'descricao', ''), x->'precos'
    from d, jsonb_array_elements(j->'planos') x
  on conflict (id) do nothing
  returning 1
)
, cu as (
  insert into public.cupons (codigo, tipo, valor, limite, primeira, embalagem)
  select x->>'codigo', x->>'tipo', (x->>'valor')::numeric, (x->>'limite')::int,
         (x->>'primeira')::boolean, (x->>'embalagem')::boolean
    from d, jsonb_array_elements(j->'cupons') x
  on conflict (codigo) do nothing
  returning 1
)
insert into public.cafes (id, nome, perfil, regiao, altitude, variedade, processo, torra, sca,
                          notas, descricao, unidade, preco, precos, ficha, foto, cor, ativo, destaque, ordem)
select x->>'id', x->>'nome', x->>'perfil', x->>'regiao', x->>'altitude', x->>'variedade',
       x->>'processo', x->>'torra', (x->>'sca')::smallint,
       array(select jsonb_array_elements_text(x->'notas')),
       x->>'descricao', x->>'unidade', (x->>'preco')::numeric,
       nullif(x->'precos', 'null'::jsonb), nullif(x->'ficha', 'null'::jsonb),
       x->>'foto', x->>'cor', (x->>'ativo')::boolean, (x->>'destaque')::boolean, (x->>'ordem')::int
  from d, jsonb_array_elements(j->'cafes') x
on conflict (id) do nothing;

-- Depende dos cafés já gravados (chave estrangeira), por isso fica separado.
with d as (select $dados$${JSON.stringify({ posts, cafe_do_mes: d.cafeDoMes })}$dados$::jsonb as j)
, m as (
  insert into public.cafe_do_mes (mes, cafe_id)
  select date_trunc('month', current_date)::date, j->>'cafe_do_mes' from d
  on conflict (mes) do nothing
  returning 1
)
insert into public.instagram_posts (img, legenda, cafe_id, no_site, data, ordem)
select x->>'img', x->>'legenda', x->>'cafe_id', (x->>'no_site')::boolean,
       current_date - (x->>'dias')::int, (x->>'ordem')::int
  from d, jsonb_array_elements(j->'posts') x;
`;
fs.writeFileSync(saida, sql);
console.log('ok', cafes.length, 'cafés,', posts.length, 'posts,', cupons.length, 'cupons');
