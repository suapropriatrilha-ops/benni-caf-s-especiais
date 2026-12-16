// Aplica as migrations do Benni num Postgres em memória (PGlite) com um
// "esqueleto" do Supabase (papéis, auth.uid(), storage) e testa permissões e regras.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Uso: cd supabase/testes && npm install && npm test
const pasta = process.argv[2] || fileURLToPath(new URL('../migrations/', import.meta.url));
const db = new PGlite({ extensions: { pgcrypto } });
let ok = 0, falhas = 0;
const passou = (n) => { ok++; console.log('  ✓', n); };
const falhou = (n, e) => { falhas++; console.log('  ✗', n, '→', e); };

async function espera(nome, fn, cond) {
  try { const r = await fn(); const v = cond(r); v === true ? passou(nome) : falhou(nome, v); }
  catch (e) { falhou(nome, 'erro: ' + e.message); }
}
async function esperaErro(nome, fn, trecho) {
  try { await fn(); falhou(nome, 'não deu erro'); }
  catch (e) { e.message.includes(trecho) ? passou(nome + '  [' + e.message + ']') : falhou(nome, e.message); }
}
const UID_DONO = '11111111-1111-1111-1111-111111111111';
const UID_CLIENTE = '22222222-2222-2222-2222-222222222222';
async function como(papel, uid, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid || ''}', false); set role ${papel};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
const q = async (sql, p) => (await db.query(sql, p)).rows;

// ---- esqueleto do Supabase ----
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema storage; create schema extensions; create extension pgcrypto schema extensions;
  create table auth.users (id uuid primary key, email text, encrypted_password text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  insert into auth.users (id, email) values ('${UID_DONO}', 'dono@benni'), ('${UID_CLIENTE}', 'cli@x');
`);

console.log('Migrations:');
for (const f of fs.readdirSync(pasta).filter(f => f.endsWith('.sql')).sort()) {
  try { await db.exec(fs.readFileSync(path.join(pasta, f), 'utf8')); passou(f); }
  catch (e) { falhou(f, e.message); process.exit(1); }
}
await db.exec(`insert into public.admins values ('${UID_DONO}', 'Dono')`);

console.log('Troca obrigatória de senha (08/12):');
await db.exec(`update public.admins set trocar_senha = true where user_id = '${UID_DONO}'`);
await espera('conta marcada não é dona para o banco', () => como('authenticated', UID_DONO, () => q('select public.sou_admin() a, public.preciso_trocar_senha() t')), r => (r[0].a === false && r[0].t === true) || JSON.stringify(r));
await espera('senha_trocada() sozinha não desliga a marca', () => como('authenticated', UID_DONO, async () => { await q('select public.senha_trocada()'); return q('select public.preciso_trocar_senha() t'); }), r => r[0].t === true || JSON.stringify(r));
await db.exec(`update auth.users set encrypted_password = 'nova' where id = '${UID_DONO}'`);
await espera('trocar a senha no Auth desliga a marca e devolve o painel', () => como('authenticated', UID_DONO, () => q('select public.sou_admin() a, public.preciso_trocar_senha() t')), r => (r[0].a === true && r[0].t === false) || JSON.stringify(r));

console.log('Dados iniciais:');
await espera('11 cafés, todos com estoque 0', () => q('select count(*)::int n, sum(estoque)::int s from cafes'), r => r[0].n === 11 && r[0].s === 0 || JSON.stringify(r));
await espera('preço 250 g do Nº 4 = 53,33 e tabela por peso', () => q(`select preco, precos->>'500' p500 from cafes where id='n4'`), r => r[0].preco === '53.33' && r[0].p500 === '100' || JSON.stringify(r));
await espera('site com WhatsApp e frete grátis 200', () => q(`select dados->>'whatsapp' w, frete_gratis from conteudo_site`), r => r[0].w === '(11) 96194-2708' && r[0].frete_gratis === '200.00' || JSON.stringify(r));
await espera('café do mês = n4', () => q('select cafe_id from cafe_do_mes'), r => r[0]?.cafe_id === 'n4' || JSON.stringify(r));
await espera('2 cupons, 4 posts, 2 planos, 1 produtor', () => q('select (select count(*) from cupons)::int c,(select count(*) from instagram_posts)::int p,(select count(*) from planos)::int pl,(select count(*) from produtores)::int pr'), r => (r[0].c === 2 && r[0].p === 4 && r[0].pl === 2 && r[0].pr === 1) || JSON.stringify(r));

console.log('Visitante (anon):');
await espera('vê os cafés publicados', () => como('anon', null, () => q('select count(*)::int n from cafes')), r => r[0].n === 10 || JSON.stringify(r)); // 16/12: kit degustação desativado
await espera('vê os textos do site', () => como('anon', null, () => q('select count(*)::int n from conteudo_site')), r => r[0].n === 1 || JSON.stringify(r));
await espera('lê apresentação, harmonização e etiqueta dos cafés', () => como('anon', null, () => q(`select apresentacao->>'faixa' f, jsonb_array_length(harmonizacao->'dicas') d, etiqueta->>'validade' v from cafes where id='n4'`)), r => (r[0].f === 'Frutas Amarelas' && r[0].d === 0 && /6 meses/.test(r[0].v)) || JSON.stringify(r));
await espera('lê os títulos da inicial', () => como('anon', null, () => q(`select jsonb_array_length(dados->'titulos') n, dados#>>'{aviso,texto}' a from conteudo_site`)), r => (r[0].n === 8 && /toda semana/.test(r[0].a)) || JSON.stringify(r));
await esperaErro('não lê clientes', () => como('anon', null, () => q('select * from clientes')), 'permission denied');
await esperaErro('não lê pedidos', () => como('anon', null, () => q('select * from pedidos')), 'permission denied');
await esperaErro('não lê cupons', () => como('anon', null, () => q('select * from cupons')), 'permission denied');
await esperaErro('não lê financeiro', () => como('anon', null, () => q('select * from lancamentos')), 'permission denied');
await esperaErro('não altera café', () => como('anon', null, () => q(`update cafes set preco=1 where id='n4'`)), 'permission denied');
await espera('se inscreve no avise-me', () => como('anon', null, () => q(`insert into avise_me (cafe_id, email) values ('n9','a@b.com')`)), () => true);
await esperaErro('avise-me não aceita e-mail torto', () => como('anon', null, () => q(`insert into avise_me (cafe_id, email) values ('n9','sem-arroba')`)), 'check constraint');
await esperaErro('não lê a lista do avise-me', () => como('anon', null, () => q('select * from avise_me')), 'permission denied');
await esperaErro('não chama ação do painel', () => como('anon', null, () => q(`select registrar_venda('feira','[{"cafe_id":"n4","qtd":1}]','Pix')`)), 'permission denied');

console.log('Cliente logado que não é dono:');
await espera('não vê clientes (0 linhas)', () => como('authenticated', UID_CLIENTE, () => q('select count(*)::int n from clientes')), r => r[0].n === 0 || JSON.stringify(r));
await espera('sou_admin() = false', () => como('authenticated', UID_CLIENTE, () => q('select sou_admin() v')), r => r[0].v === false || JSON.stringify(r));
await esperaErro('não registra venda', () => como('authenticated', UID_CLIENTE, () => q(`select registrar_venda('feira','[{"cafe_id":"n4","qtd":1}]','Pix')`)), 'Só a equipe Benni');
await esperaErro('não altera café', () => como('authenticated', UID_CLIENTE, () => q(`update cafes set preco=1 where id='n4' returning id`).then(r => { if (!r.length) throw new Error('permission denied (0 linhas)'); })), 'permission denied');
await esperaErro('não se promove a dono', () => como('authenticated', UID_CLIENTE, () => q(`insert into admins values ('${UID_CLIENTE}','eu')`)), 'permission denied');

console.log('Dono:');
const D = (sql) => como('authenticated', UID_DONO, () => q(sql));
await espera('sou_admin() = true', () => D('select sou_admin() v'), r => r[0].v === true || JSON.stringify(r));
await espera('vê o avise-me', () => D('select count(*)::int n from avise_me'), r => r[0].n === 1 || JSON.stringify(r));
await espera('lança torra: +2,5 kg do Nº 4 (estoque em gramas)', async () => { await D(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n4',2500,'Torra','Lote 1')`); return D(`select estoque from cafes where id='n4'`); }, r => r[0].estoque === 2500 || JSON.stringify(r));
await esperaErro('não muda o estoque direto', () => D(`update cafes set estoque=99 where id='n4'`), 'O estoque muda só por');
await espera('edita o preço normalmente', () => D(`update cafes set descricao=descricao||'' where id='n4' returning id`), r => r.length === 1 || JSON.stringify(r));
let venda;
await espera('venda na feira: 3 × Nº 4 250 g = R$ 159,99 e baixa 750 g', async () => { venda = (await D(`select registrar_venda('feira','[{"cafe_id":"n4","qtd":2},{"cafe_id":"n4","qtd":1}]','Dinheiro') id`))[0].id; return D(`select l.valor, c.estoque from lancamentos l, cafes c where l.id='${venda}' and c.id='n4'`); }, r => (r[0].valor === '159.99' && r[0].estoque === 1750) || JSON.stringify(r));
await esperaErro('venda sem saldo é barrada com o motivo', () => D(`select registrar_venda('feira','[{"cafe_id":"n4","qtd":50}]','Pix')`), 'tem só 1,75 kg');
await espera('apagar a venda devolve os 750 g', async () => { await D(`select apagar_lancamento('${venda}')`); return D(`select estoque from cafes where id='n4'`); }, r => r[0].estoque === 2500 || JSON.stringify(r));
let ped;
await espera('cria cliente e pedido (2 × Nº 4) aguardando', async () => {
  const c = (await D(`insert into clientes (nome,email) values ('Ana','ana@x.com') returning id`))[0].id;
  ped = (await D(`insert into pedidos (cliente_id, subtotal, total) values ('${c}', 106.66, 106.66) returning id`))[0].id;
  await D(`insert into pedido_itens (pedido_id,cafe_id,qtd,peso,moagem,preco_unit) values (${ped},'n4',2,250,'Moído',53.33)`);
  return [{ ped }];
}, r => r[0].ped === 1001 || JSON.stringify(r));
await espera('marcar pago baixa 2 × 250 g', async () => { await D(`select mudar_status_pedido(${ped},'pago')`); return D(`select estoque from cafes where id='n4'`); }, r => r[0].estoque === 2000 || JSON.stringify(r));
await esperaErro('"torrando" não existe mais', () => D(`select mudar_status_pedido(${ped},'torrando')`), 'Situação desconhecida');
await espera('moendo não baixa de novo', async () => { await D(`select mudar_status_pedido(${ped},'moendo')`); return D(`select estoque from cafes where id='n4'`); }, r => r[0].estoque === 2000 || JSON.stringify(r));
await esperaErro('enviado sem rastreio é barrado', () => D(`select mudar_status_pedido(${ped},'enviado')`), 'rastreio');
await espera('enviado com rastreio grava em maiúsculas', async () => { await D(`select mudar_status_pedido(${ped},'enviado','qb123br')`); return D(`select rastreio, pago_em is not null p from pedidos where id=${ped}`); }, r => (r[0].rastreio === 'QB123BR' && r[0].p) || JSON.stringify(r));
await espera('cancelar devolve os 500 g', async () => { await D(`select mudar_status_pedido(${ped},'cancelado')`); return D(`select estoque from cafes where id='n4'`); }, r => r[0].estoque === 2500 || JSON.stringify(r));
await espera('cancelar de novo não devolve em dobro', async () => { await D(`select mudar_status_pedido(${ped},'cancelado')`); return D(`select estoque from cafes where id='n4'`); }, r => r[0].estoque === 2500 || JSON.stringify(r));
await espera('ajuste "agora é 1 kg" gera movimento de -1500 g', async () => { await D(`select ajustar_estoque('n4',1000,'contagem')`); return D(`select estoque, (select qtd from estoque_movimentos where motivo='Ajuste' order by id desc limit 1) q from cafes where id='n4'`); }, r => (r[0].estoque === 1000 && r[0].q === -1500) || JSON.stringify(r));
await esperaErro('movimento não se apaga', () => D(`delete from estoque_movimentos`), 'permission denied');
await esperaErro('cupom de 150% é recusado', () => D(`insert into cupons (codigo,tipo,valor) values ('X','%',150)`), 'cupons_porcentagem_ate_100');
await esperaErro('pedido não aceita a situação antiga "torrando"', () => D(`update pedidos set status='torrando'`), 'pedidos_status_check');
await esperaErro('apresentação precisa ser objeto', () => D(`update cafes set apresentacao='[1]' where id='n4'`), 'cafes_apresentacao_objeto');
await espera('dono grava barras e harmonização', () => D(`update cafes set ficha=jsonb_set(ficha,'{perfil,corpo}','80'), harmonizacao='{"combina":["Bolo"],"dicas":[]}' where id='n4' returning ficha#>>'{perfil,corpo}' c`), r => r[0].c === '80' || JSON.stringify(r));
await esperaErro('café novo com estoque já preenchido é recusado', () => D(`insert into cafes (id,nome,perfil,preco,estoque) values ('n10','Teste','frutados',10,5)`), 'começa com estoque zero');

console.log('Estoque em gramas (08/12):');
await espera('drip de um café: venda de 2 tira 20 g do café, não do drip', async () => { await D(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n4',100,'Torra','drip')`); const a = await D(`select id,estoque from cafes where id in ('n4','drip') order by id`); const v = (await D(`select registrar_venda('whatsapp','[{"cafe_id":"drip","qtd":2,"sabor":"n4"}]','Pix') id`))[0].id; const b = await D(`select id,estoque from cafes where id in ('n4','drip') order by id`); await D(`select apagar_lancamento('${v}')`); await D(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n4',-100,'Ajuste','drip')`); return [a, b]; }, ([a, b]) => (b[0].estoque === a[0].estoque && b[1].estoque === a[1].estoque - 20) || JSON.stringify([a, b]));
await esperaErro('venda de drip sem dizer o café é recusada', () => D(`select registrar_venda('whatsapp','[{"cafe_id":"drip","qtd":1}]','Pix')`), 'Escolha de qual café é o drip');
await espera('venda de 1 × 500 g baixa 500 g e cobra o pacote de 500', async () => { const v=(await D(`select registrar_venda('whatsapp','[{"cafe_id":"n4","qtd":1,"peso":500}]','Pix') id`))[0].id; const r=await D(`select l.valor, l.itens->0->>'peso' p, c.estoque from lancamentos l, cafes c where l.id='${v}' and c.id='n4'`); await D(`select apagar_lancamento('${v}')`); return r; }, r => (r[0].estoque === 500 && r[0].p === '500' && Number(r[0].valor) > 53.33) || JSON.stringify(r));
await espera('fmt_kg: 1250 → 1,25 · 1000 → 1 · 50 → 0,05', () => q(`select privado.fmt_kg(1250) a, privado.fmt_kg(1000) b, privado.fmt_kg(50) c`), r => (r[0].a === '1,25' && r[0].b === '1' && r[0].c === '0,05') || JSON.stringify(r));

console.log('Loja online (frete e pagamento):');
const S = (sql) => como('service_role', null, () => q(sql));
const IT = (o) => "'" + JSON.stringify(o).replace(/'/g, "''") + "'::jsonb";
const CLI = IT({ nome: 'Bia Souza', email: 'Bia@Teste.com', cpf: '123.456.789-09', telefone: '(11) 90000-0000' });
const ENT = IT({ cep: '01310-100', cidade: 'São Paulo', uf: 'sp', rua: 'Av. Paulista', numero: '1000', bairro: 'Bela Vista', servico: { id: 1, nome: 'PAC', empresa: 'Correios', prazo: 6 } });
await esperaErro('visitante não orça direto no banco', () => como('anon', null, () => q(`select orcar_carrinho('[{"cafe_id":"n4","qtd":1}]')`)), 'permission denied');
await esperaErro('logado também não cria pedido direto', () => como('authenticated', UID_CLIENTE, () => q(`select criar_pedido_site('[]','',${CLI},${ENT},0,'Pix')`)), 'permission denied');
await espera('orçamento: 2 × Nº 4 250 g = 106,66 com o preço do banco', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 2, peso: 250, moagem: 'Moído' }])}) o`), r => (r[0].o.subtotal === 106.66 && r[0].o.gratis === false && r[0].o.itens[0].preco_unit === 53.33) || JSON.stringify(r[0].o));
await espera('preço do navegador é ignorado (manda 1 real, cobra 53,33)', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 1, peso: 250, preco: 1 }])}) o`), r => r[0].o.subtotal === 53.33 || JSON.stringify(r[0].o));
await espera('cupom BEMVINDO10 tira 10%', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 2, peso: 250 }])}, 'bemvindo10', 'bia@teste.com') o`), r => (r[0].o.desconto === 10.67 && r[0].o.base === 95.99 && r[0].o.cupom === 'BEMVINDO10') || JSON.stringify(r[0].o));
await espera('a partir de R$ 200 o frete fica grátis (2 × 500 g = 200)', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 2, peso: 500 }])}) o`), r => r[0].o.gratis === true || JSON.stringify(r[0].o));
await esperaErro('sem estoque: avisa quanto tem', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 3, peso: 250 }, { cafe_id: 'n4', qtd: 2, peso: 500 }])})`), 'tem só 1 kg');
await esperaErro('tamanho que não existe', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 1, peso: 750 }])})`), 'vai de 50 a 600 g');
await esperaErro('café que não está à venda', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'nao-existe', qtd: 1 }])})`), 'não está mais à venda');
await esperaErro('cupom inexistente', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 1, peso: 250 }])}, 'XYZ')`), 'Não encontramos o cupom XYZ');
await esperaErro('pedido com CPF incompleto', () => S(`select criar_pedido_site(${IT([{ cafe_id: 'n4', qtd: 1, peso: 250 }])}, '', ${IT({ nome: 'X', email: 'x@y.com', cpf: '123' })}, ${ENT}, 19.9, 'Pix')`), 'CPF precisa ter 11');
let pA, pB;
await espera('cria pedido aguardando: 106,66 − 10,67 + 19,90 de frete', async () => { pA = (await S(`select criar_pedido_site(${IT([{ cafe_id: 'n4', qtd: 2, peso: 250, moagem: 'Moído' }])}, 'BEMVINDO10', ${CLI}, ${ENT}, 19.9, 'Pix') o`))[0].o; return S(`select p.status, p.total, p.frete, c.email, c.cpf, p.entrega->>'uf' uf, (select count(*)::int from pedido_itens where pedido_id=p.id) n from pedidos p join clientes c on c.id=p.cliente_id where p.id=${pA.id}`); }, r => (r[0].status === 'aguardando' && r[0].total === '115.89' && r[0].frete === '19.90' && r[0].email === 'bia@teste.com' && r[0].cpf === '12345678909' && r[0].uf === 'SP' && r[0].n === 1) || JSON.stringify(r));
await espera('criar o pedido não baixa estoque', () => q(`select estoque from cafes where id='n4'`), r => r[0].estoque === 1000 || JSON.stringify(r));
await espera('frete grátis zera o frete mesmo cotado', async () => { pB = (await S(`select criar_pedido_site(${IT([{ cafe_id: 'n4', qtd: 2, peso: 500 }])}, '', ${CLI}, ${ENT}, 25, 'Cartão') o`))[0].o; return [pB]; }, r => (r[0].frete === 0 && r[0].total === 200) || JSON.stringify(r));
await espera('mesmo e-mail reaproveita o cliente', () => q(`select count(distinct cliente_id)::int n from pedidos where id in (${pA.id}, ${pB.id})`), r => r[0].n === 1 || JSON.stringify(r));
await espera('valor diferente não marca pago e registra o problema', async () => { const v = (await S(`select registrar_pagamento_mp(${pA.id}, 'mp-1', 'approved', 'accredited', 50, 'pix') v`))[0].v; const p = (await q(`select status from pedidos where id=${pA.id}`))[0]; const l = (await q(`select problema from pagamentos_mp order by id desc limit 1`))[0]; return [{ v, s: p.status, prob: l.problema }]; }, r => (r[0].v === 'valor_diferente' && r[0].s === 'aguardando' && /NÃO foi marcado/.test(r[0].prob)) || JSON.stringify(r));
await espera('pagamento aprovado: pago, estoque baixa 500 g, cupom conta 1', async () => { const v = (await S(`select registrar_pagamento_mp(${pA.id}, 'mp-2', 'approved', 'accredited', 115.89, 'pix') v`))[0].v; return q(`select '${v}' v, p.status, p.pagamento, p.mp_pagamento_id, p.pago_em is not null pg, (select estoque from cafes where id='n4') e, (select usos from cupons where codigo='BEMVINDO10') u from pedidos p where id=${pA.id}`); }, r => (r[0].v === 'pago' && r[0].status === 'pago' && r[0].pagamento === 'Pix' && r[0].mp_pagamento_id === 'mp-2' && r[0].pg && r[0].e === 500 && r[0].u === 1) || JSON.stringify(r));
await espera('o mesmo aviso de novo não baixa nem conta em dobro', async () => { const v = (await S(`select registrar_pagamento_mp(${pA.id}, 'mp-2', 'approved', 'accredited', 115.89, 'pix') v`))[0].v; return q(`select '${v}' v, (select estoque from cafes where id='n4') e, (select usos from cupons where codigo='BEMVINDO10') u`); }, r => (r[0].v === 'ja_pago' && r[0].e === 500 && r[0].u === 1) || JSON.stringify(r));
await espera('segundo pagamento aprovado vira alerta de cobrança em dobro', () => S(`select registrar_pagamento_mp(${pA.id}, 'mp-3', 'approved', 'accredited', 115.89, 'master') v`), r => r[0].v === 'duplicado' || JSON.stringify(r));
await esperaErro('cupom de primeira compra recusado para quem já comprou', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 1, peso: 250 }])}, 'BEMVINDO10', 'BIA@teste.com')`), 'vale só na primeira compra');
await espera('cartão recusado cancela o pedido aguardando', async () => { const v = (await S(`select registrar_pagamento_mp(${pB.id}, 'mp-4', 'rejected', 'cc_rejected_insufficient_amount', 200, 'visa') v`))[0].v; return q(`select '${v}' v, status from pedidos where id=${pB.id}`); }, r => (r[0].v === 'cancelado' && r[0].status === 'cancelado') || JSON.stringify(r));
await espera('estorno não muda o pedido, mas fica anotado', async () => { const v = (await S(`select registrar_pagamento_mp(${pA.id}, 'mp-2', 'refunded', '', 115.89, 'pix') v`))[0].v; return q(`select '${v}' v, status from pedidos where id=${pA.id}`); }, r => (r[0].v === 'estorno' && r[0].status === 'pago') || JSON.stringify(r));
await espera('aviso de pagamento sem pedido fica registrado', () => S(`select registrar_pagamento_mp(999999, 'mp-9', 'approved', '', 10, 'pix') v`), r => r[0].v === 'sem_pedido' || JSON.stringify(r));
await espera('cliente vê a situação com número + chave', () => como('anon', null, () => q(`select status_pedido_site(${pA.id}, '${pA.chave}') s`)), r => (r[0].s.status === 'pago' && r[0].s.nome === 'Bia' && r[0].s.itens[0].qtd === 2) || JSON.stringify(r));
await espera('chave errada não mostra nada', () => como('anon', null, () => q(`select status_pedido_site(${pA.id}, gen_random_uuid()) s`)), r => r[0].s === null || JSON.stringify(r));
await esperaErro('visitante não lê o registro de pagamentos', () => como('anon', null, () => q('select * from pagamentos_mp')), 'permission denied');
await espera('dono lê o registro de pagamentos', () => D('select count(*)::int n from pagamentos_mp'), r => r[0].n === 7 || JSON.stringify(r));
await espera('painel continua mudando a situação (moendo)', async () => { await D(`select mudar_status_pedido(${pA.id},'moendo')`); return q(`select status, (select estoque from cafes where id='n4') e from pedidos where id=${pA.id}`); }, r => (r[0].status === 'moendo' && r[0].e === 500) || JSON.stringify(r));

const P1 = IT([{ cafe_id: 'n4', qtd: 1, peso: 250 }]);
const cli = (email, extra) => IT({ nome: 'Teste Origem', email, cpf: '12345678909', ...extra });
const oriDe = (email) => q(`select origem, origem_detalhe d from clientes where email='${email}'`);
await espera('"Como conheceu": cliente novo fica com Instagram', async () => { await S(`select criar_pedido_site(${P1}, '', ${cli('o1@x.com', { origem: 'instagram' })}, ${ENT}, 19.9, 'Pix')`); return oriDe('o1@x.com'); }, r => (r[0].origem === 'instagram' && r[0].d === '') || JSON.stringify(r));
await espera('"Outro" guarda o texto digitado', async () => { await S(`select criar_pedido_site(${P1}, '', ${cli('o2@x.com', { origem: 'outro', origem_detalhe: 'Vi na cafeteria do bairro' })}, ${ENT}, 19.9, 'Pix')`); return oriDe('o2@x.com'); }, r => (r[0].origem === 'outro' && r[0].d === 'Vi na cafeteria do bairro') || JSON.stringify(r));
await espera('sem resposta fica "site"; opção inventada também', async () => { await S(`select criar_pedido_site(${P1}, '', ${cli('o3@x.com', { origem: 'hacker' })}, ${ENT}, 19.9, 'Pix')`); return oriDe('o3@x.com'); }, r => r[0].origem === 'site' || JSON.stringify(r));
await espera('cliente "site" que responde depois passa a ter a origem', async () => { await S(`select criar_pedido_site(${P1}, '', ${cli('o3@x.com', { origem: 'google' })}, ${ENT}, 19.9, 'Pix')`); return oriDe('o3@x.com'); }, r => r[0].origem === 'google' || JSON.stringify(r));
await espera('origem anotada pelo dono não é sobrescrita', async () => { await D(`insert into clientes (nome,email,origem) values ('Da Feira','o4@x.com','feira')`); await S(`select criar_pedido_site(${P1}, '', ${cli('o4@x.com', { origem: 'instagram' })}, ${ENT}, 19.9, 'Pix')`); return oriDe('o4@x.com'); }, r => r[0].origem === 'feira' || JSON.stringify(r));

console.log('Minha conta (código por e-mail):');
const AN = (sql) => como('anon', null, () => q(sql));
await esperaErro('anon não consegue gerar código (só o servidor)', () => AN(`select conta_pedir_codigo('o1@x.com')`), 'permission denied');
await espera('e-mail sem compra: não gera código', () => S(`select conta_pedir_codigo('ninguem@x.com') r`), r => r[0].r.enviar === false || JSON.stringify(r));
let cod1 = (await S(`select conta_pedir_codigo(' O1@X.com ') r`))[0].r;
await espera('e-mail com compra: código de 6 números', async () => cod1, r => (r.enviar === true && /^[0-9]{6}$/.test(r.codigo) && r.nome === 'Teste') || JSON.stringify(r));
await espera('código fica guardado só como hash', () => q(`select count(*)::int n from privado.acesso_codigos where codigo_hash = '${cod1.codigo}' or codigo_hash like '%${cod1.codigo}%'`), r => r[0].n === 0 || 'achou o código cru');
await esperaErro('anon não lê a tabela de códigos', () => AN(`select * from privado.acesso_codigos`), 'permission denied');
const errado = cod1.codigo === '000000' ? '111111' : '000000';
await espera('código errado: avisa', () => AN(`select conta_entrar('o1@x.com', '${errado}') r`), r => /Código errado/.test(r[0].r.erro) || JSON.stringify(r));
const ent = (await AN(`select conta_entrar('o1@x.com', '${cod1.codigo.slice(0,3)} ${cod1.codigo.slice(3)}') r`))[0].r;
await espera('código certo (com espaço no meio) entra', async () => ent, r => /^[0-9a-f]{64}$/.test(r.token || '') || JSON.stringify(r));
await espera('o mesmo código não serve duas vezes', () => AN(`select conta_entrar('o1@x.com', '${cod1.codigo}') r`), r => !!r[0].r.erro || JSON.stringify(r));
await espera('com o token: vê os próprios pedidos e nada da outra cliente', () => AN(`select conta_dados('${ent.token}') r`), r => (r[0].r.email === 'o1@x.com' && r[0].r.pedidos.length === 1 && r[0].r.pedidos[0].itens[0].qtd === 1) || JSON.stringify(r[0].r));
await espera('token inventado não vê nada', () => AN(`select conta_dados('abc') r`), r => r[0].r === null || JSON.stringify(r));
await espera('Pix abandonado (cancelado sem pagar) não aparece', async () => { await S(`update pedidos set status='cancelado' where cliente_id=(select id from clientes where email='o1@x.com')`); return AN(`select conta_dados('${ent.token}') r`); }, r => r[0].r.pedidos.length === 0 || JSON.stringify(r[0].r));
await AN(`select conta_sair('${ent.token}')`);
await espera('depois de sair o token não vale mais', () => AN(`select conta_dados('${ent.token}') r`), r => r[0].r === null || JSON.stringify(r));
const cod2 = (await S(`select conta_pedir_codigo('o2@x.com') r`))[0].r;
for (let i = 0; i < 5; i++) await AN(`select conta_entrar('o2@x.com', '${cod2.codigo === '000000' ? '111111' : '000000'}')`);
await espera('5 tentativas erradas: nem o código certo vale mais', () => AN(`select conta_entrar('o2@x.com', '${cod2.codigo}') r`), r => /5 tentativas/.test(r[0].r.erro || '') || JSON.stringify(r));
await S(`select conta_pedir_codigo('o2@x.com')`); await S(`select conta_pedir_codigo('o2@x.com')`);
await espera('no máximo 3 códigos a cada 15 minutos', () => S(`select conta_pedir_codigo('o2@x.com') r`), r => /3 códigos/.test(r[0].r.erro || '') || JSON.stringify(r));

console.log('Pix vencido e e-mails do pedido:');
const novoPed = async (email, pag) => (await S(`select criar_pedido_site(${P1}, '', ${cli(email, {})}, ${ENT}, 19.9, '${pag}') r`))[0].r;
const pv = await novoPed('pv@x.com', 'Pix'), pn = await novoPed('pn@x.com', 'Pix'), pc = await novoPed('pc@x.com', 'Cartão');
await q(`update pedidos set criado_em = now() - interval '40 minutes' where id in (${pv.id}, ${pc.id})`);
await q(`update pedidos set criado_em = now() - interval '20 minutes' where id = ${pn.id}`);
await espera('Pix com mais de 35 min é cancelado; recente e cartão em análise ficam', async () => { await q('select privado.cancelar_pix_vencidos()'); return q(`select id, status from pedidos where id in (${pv.id}, ${pn.id}, ${pc.id}) order by id`); },
  r => (r.find(x => x.id === pv.id).status === 'cancelado' && r.find(x => x.id === pn.id).status === 'aguardando' && r.find(x => x.id === pc.id).status === 'aguardando') || JSON.stringify(r));
await espera('Pix cancelado não gera e-mail', () => q(`select count(*)::int n from privado.emails_fila where pedido_id = ${pv.id}`), r => r[0].n === 0 || r[0].n);
await S(`select registrar_pagamento_mp(${pn.id}, 'mp-fila-1', 'approved', 'accredited', ${pn.total}, 'pix')`);
await S(`select registrar_pagamento_mp(${pn.id}, 'mp-fila-1', 'approved', 'accredited', ${pn.total}, 'pix')`);
await espera('pagou: entra "Pedido confirmado" uma vez só (aviso repetido não duplica)', () => q(`select tipo, para from privado.emails_fila where pedido_id = ${pn.id}`), r => (r.length === 1 && r[0].tipo === 'confirmado' && r[0].para === 'pn@x.com') || JSON.stringify(r));
await D(`select mudar_status_pedido(${pn.id}, 'enviado', 'br999')`);
await espera('enviado: entra "Pedido enviado"', () => q(`select tipo from privado.emails_fila where pedido_id = ${pn.id} order by id`), r => r.map(x => x.tipo).join(',') === 'confirmado,enviado' || JSON.stringify(r));
await D(`select mudar_status_pedido(${pn.id}, 'entregue', null)`);
await espera('entregue: entra "Pedido entregue"', () => q(`select tipo from privado.emails_fila where pedido_id = ${pn.id} order by id`), r => r.map(x => x.tipo).join(',') === 'confirmado,enviado,entregue' || JSON.stringify(r));
await esperaErro('anon não pega a fila', () => AN('select emails_pegar()'), 'permission denied');
await esperaErro('dono logado também não (só o servidor)', () => D('select emails_pegar()'), 'permission denied');
const peg = (await S('select emails_pegar() r'))[0].r.filter(m => m.pedido.id === pn.id);
await espera('servidor pega os e-mails com o pedido completo', async () => peg, r => (r.length === 3 && r[1].pedido.rastreio === 'BR999' && r[0].pedido.itens.length === 1 && r[0].pedido.nome === 'Teste') || JSON.stringify(r));
await espera('quem já foi pego não sai de novo na mesma hora', async () => (await S('select emails_pegar() r'))[0].r.filter(m => m.pedido.id === pn.id), r => r.length === 0 || JSON.stringify(r));
await S(`select email_resultado(${peg[0].id}, '')`); await S(`select email_resultado(${peg[1].id}, 'Resend fora do ar')`); await S(`select email_resultado(${peg[2].id}, '')`);
await espera('falha volta para a fila; enviado não volta', async () => (await S('select emails_pegar() r'))[0].r.filter(m => m.pedido.id === pn.id).map(m => m.tipo), r => r.join(',') === 'enviado' || JSON.stringify(r));

console.log('Envios (Melhor Envio):');
const REM = { nome: 'Gerson Benni', documento: '123.456.789-09', telefone: '(11) 90000-0000', email: 'g@benni.com', rua: 'Rua A', numero: '10', complemento: '', bairro: 'Centro', cidade: 'São Carlos', uf: 'sp', cep: '13560-000' };
const salvaCfg = (quem, cfg) => quem(`select salvar_envio_config(${IT(cfg)}) c`);
await esperaErro('visitante não lê a configuração de envio', () => AN('select * from privado.envio_config'), 'permission denied');
await esperaErro('visitante não lê envios', () => AN('select * from envios'), 'permission denied');
await esperaErro('visitante não chama ler_envio_config', () => AN('select ler_envio_config()'), 'permission denied');
await esperaErro('cliente logado não salva a configuração', () => salvaCfg((s) => como('authenticated', UID_CLIENTE, () => q(s)), { remetente: REM }), 'Só a equipe Benni');
await espera('dono salva remetente; CEP, CPF e UF voltam normalizados', async () => { await salvaCfg(D, { remetente: REM, servicos: [1, 2], opcionais: { aviso: true, mao_propria: false } }); return D('select ler_envio_config() c'); },
  r => (r[0].c.remetente.cep === '13560000' && r[0].c.remetente.documento === '12345678909' && r[0].c.remetente.uf === 'SP' && r[0].c.servicos.join() === '1,2' && r[0].c.opcionais.aviso === true && r[0].c.opcionais.mao_propria === false) || JSON.stringify(r[0].c));
await esperaErro('documento de 9 dígitos é recusado com o motivo', () => salvaCfg(D, { remetente: { ...REM, documento: '123456789' } }), 'CPF (11 números) ou CNPJ (14 números)');
await esperaErro('CEP do remetente incompleto é recusado', () => salvaCfg(D, { remetente: { ...REM, cep: '1356' } }), 'CEP da loja precisa ter 8 números');
await espera('servidor lê a configuração', () => S('select privado.config_envio_servidor() c'), r => r[0].c.remetente.nome === 'Gerson Benni' || JSON.stringify(r));
await esperaErro('dono logado não chama a função do servidor', () => D('select privado.config_envio_servidor()'), 'permission denied');
await espera('Edge Functions leem pela API (public.config_envio_servidor, só servidor)', () => S('select config_envio_servidor() c'), r => r[0].c.opcionais.aviso === true || JSON.stringify(r));
await esperaErro('dono logado não chama a versão da API', () => D('select config_envio_servidor()'), 'permission denied');
await esperaErro('visitante não chama a versão da API', () => AN('select config_envio_servidor()'), 'permission denied');

await D(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n4',5000,'Torra','Lote envios')`);
const pedMoendo = async (email) => { const p = await novoPed(email, 'Pix'); await S(`select registrar_pagamento_mp(${p.id}, 'mp-${email}', 'approved', 'accredited', ${p.total}, 'pix')`); await D(`select mudar_status_pedido(${p.id},'moendo')`); return p; };
const ME1 = 'aaaaaaaa-0000-0000-0000-000000000001', ME2 = 'aaaaaaaa-0000-0000-0000-000000000002', ME3 = 'aaaaaaaa-0000-0000-0000-000000000003';
const novoEnvio = (ped, me) => S(`insert into envios (pedido_id, me_id, servico_id, servico_nome, preco, status) values (${ped}, '${me}', 1, 'PAC', 18.40, 'carrinho') returning status`);
const AE = (me, st, ras = '') => S(`select (privado.aplicar_envio('${me}', '${st}', '${ras}', 'https://rastreio/${ras}', 'webhook', '{"x":1}'::jsonb)).status s`);
const pe1 = await pedMoendo('envio1@x.com'), pe2 = await pedMoendo('envio2@x.com'), pe3 = await pedMoendo('envio3@x.com');
await espera('servidor cria envio no carrinho', () => novoEnvio(pe1.id, ME1), r => r[0].status === 'carrinho' || JSON.stringify(r));
await esperaErro('segundo envio ativo para o mesmo pedido é barrado', () => S(`insert into envios (pedido_id, me_id, servico_id, preco, status) values (${pe1.id}, gen_random_uuid(), 1, 18.4, 'carrinho')`), 'envios_um_ativo_por_pedido');
await esperaErro('dono logado não grava envio direto', () => D(`update envios set status='entregue'`), 'permission denied');
await espera('dono lê os envios', () => D('select count(*)::int n from envios'), r => r[0].n === 1 || JSON.stringify(r));
await espera('postada: pedido vira enviado com rastreio e entra o e-mail "enviado"', async () => { await AE(ME1, 'paga'); await AE(ME1, 'postada', 'qb1br'); return q(`select p.status, p.rastreio, v.rastreio vr, v.rastreio_url u, (select count(*)::int from privado.emails_fila where pedido_id=p.id and tipo='enviado') e from pedidos p join envios v on v.pedido_id=p.id where p.id=${pe1.id}`); },
  r => (r[0].status === 'enviado' && r[0].rastreio === 'QB1BR' && r[0].vr === 'QB1BR' && r[0].u === 'https://rastreio/qb1br' && r[0].e === 1) || JSON.stringify(r));
await espera('aviso velho (gerada) depois de postada não faz voltar', async () => { await AE(ME1, 'gerada'); return q(`select status from envios where me_id='${ME1}'`); }, r => r[0].status === 'postada' || JSON.stringify(r));
await espera('entregue: pedido vira entregue', async () => { await AE(ME1, 'entregue'); return q(`select status from pedidos where id=${pe1.id}`); }, r => r[0].status === 'entregue' || JSON.stringify(r));
await espera('cancelada depois de entregue não muda nada', async () => { await AE(ME1, 'cancelada'); return q(`select status from envios where me_id='${ME1}'`); }, r => r[0].status === 'entregue' || JSON.stringify(r));
await espera('cada aviso fica no log de eventos', () => q(`select count(*)::int n from envio_eventos where me_id='${ME1}'`), r => r[0].n === 5 || JSON.stringify(r));
await espera('fora de ordem (gerada → entregue → postada): termina entregue, estoque baixou uma vez', async () => { await novoEnvio(pe2.id, ME2); await AE(ME2, 'gerada'); await AE(ME2, 'entregue', 'qb2br'); await AE(ME2, 'postada', 'qb2br');
  return q(`select v.status vs, p.status ps, p.rastreio, (select sum(qtd)::int from estoque_movimentos where pedido_id=p.id) mov from envios v join pedidos p on p.id=v.pedido_id where v.me_id='${ME2}'`); },
  r => (r[0].vs === 'entregue' && r[0].ps === 'entregue' && r[0].rastreio === 'QB2BR' && r[0].mov === -250) || JSON.stringify(r));
await espera('etiqueta cancelada libera gerar outra para o mesmo pedido', async () => { await novoEnvio(pe3.id, ME3); await AE(ME3, 'cancelada'); await novoEnvio(pe3.id, crypto.randomUUID()); return q(`select count(*)::int n from envios where pedido_id=${pe3.id}`); }, r => r[0].n === 2 || JSON.stringify(r));
await espera('cancelar a etiqueta não mexe no pedido', () => q(`select status from pedidos where id=${pe3.id}`), r => r[0].status === 'moendo' || JSON.stringify(r));
await espera('aviso de envio desconhecido fica registrado e não dá erro', async () => { const r = await AE('bbbbbbbb-0000-0000-0000-000000000009', 'postada'); return [{ s: r[0].s, n: (await q(`select count(*)::int n from envio_eventos where me_id='bbbbbbbb-0000-0000-0000-000000000009'`))[0].n }]; }, r => (r[0].s === null && r[0].n === 1) || JSON.stringify(r));
await esperaErro('status inventado é recusado', () => AE(ME3, 'voando'), 'Situação de envio desconhecida');
await esperaErro('dono logado não chama aplicar_envio', () => D(`select privado.aplicar_envio('${ME1}', 'entregue', '', '', 'painel', '{}')`), 'permission denied');

console.log('Envios pela API do servidor (função envios do painel):');
const pe4 = await pedMoendo('envio4@x.com');
const ME4 = 'cccccccc-0000-0000-0000-000000000004', ME5 = 'cccccccc-0000-0000-0000-000000000005';
const dadosPe4 = async () => (await S(`select envio_dados_pedido(array[${pe4.id}]::bigint[]) d`))[0].d[0];
await espera('dados para a etiqueta: cliente, entrega, itens com nome e embalagens', dadosPe4,
  d => (d.id === pe4.id && d.status === 'moendo' && d.cliente.cpf === '12345678909' && d.cliente.nome === 'Teste Origem' && d.cliente.email === 'envio4@x.com' && String(d.entrega.servico.id) === '1' && d.itens.length === 1 && d.itens[0].nome.length > 0 && d.itens[0].qtd === 1 && d.itens[0].peso === 250 && d.itens[0].perfil === 'frutados' && Number(d.itens[0].preco_unit) > 0 && d.envio === null && d.embalagens['250'].peso === 0.3) || JSON.stringify(d));
await espera('pedido que não existe não vem', () => S(`select envio_dados_pedido(array[999999]::bigint[]) d`), r => r[0].d.length === 0 || JSON.stringify(r));
const reg1 = (await S(`select envio_registrar(${pe4.id}, '${ME4}', 'ORD-4', 3, 'Jadlog .Package', 16.99) r`))[0].r;
await espera('registrar cria a etiqueta no carrinho', async () => reg1, r => (r.status === 'carrinho' && Number(r.preco) === 16.99 && r.me_id === ME4 && r.servico_nome === 'Jadlog .Package' && r.ja_existia === false) || JSON.stringify(r));
await espera('registrar de novo (clique duplo) devolve a etiqueta que já existe', () => S(`select envio_registrar(${pe4.id}, '${ME5}', 'ORD-5', 3, 'x', 1) r`), r => (r[0].r.me_id === ME4 && r[0].r.ja_existia === true) || JSON.stringify(r));
await espera('os dados do pedido trazem a etiqueta ativa', dadosPe4, d => (d.envio && d.envio.me_id === ME4 && d.envio.status === 'carrinho') || JSON.stringify(d.envio));
await espera('grava o Pix de crédito pendente', async () => { await S(`select envio_credito(array['${ME4}']::uuid[], '{"valor": 8.4}'::jsonb)`); return q(`select credito->>'valor' v from envios where me_id='${ME4}'`); }, r => r[0].v === '8.4' || JSON.stringify(r));
await espera('envio_aplicar (pela API) avança e limpa o crédito', async () => { const s = (await S(`select (envio_aplicar('${ME4}', 'paga', '', '', 'painel', '{}')).status s`))[0].s; return [{ s, c: (await q(`select credito c from envios where me_id='${ME4}'`))[0].c }]; }, r => (r[0].s === 'paga' && r[0].c === null) || JSON.stringify(r));
await esperaErro('dono logado não lê os dados pelo atalho do servidor', () => D(`select envio_dados_pedido(array[${pe4.id}]::bigint[])`), 'permission denied');
await esperaErro('visitante não registra etiqueta', () => AN(`select envio_registrar(${pe4.id}, gen_random_uuid(), '', 1, '', 1)`), 'permission denied');
await esperaErro('dono logado não aplica aviso pela API', () => D(`select envio_aplicar('${ME4}', 'entregue', '', '', 'painel', '{}')`), 'permission denied');

console.log('Rastreio automático (cron):');
const semGatilho = async (sql) => { await q('set session_replication_role = replica'); try { await q(sql); } finally { await q('set session_replication_role = origin'); } };
const paraConferir = async () => (await S(`select envio_para_conferir(50) d`))[0].d || [];
await semGatilho(`update envios set atualizado_em = now() - interval '1 hour', conferido_em = null where me_id='${ME4}'`);
await espera('etiqueta paga parada há 1 h entra na conferência', paraConferir, r => r.some(e => e.me_id === ME4 && e.status === 'paga') || JSON.stringify(r));
await espera('conferida agora: não volta na próxima rodada (8 min)', paraConferir, r => !r.some(e => e.me_id === ME4) || JSON.stringify(r));
await semGatilho(`update envios set conferido_em = now() - interval '9 minutes' where me_id='${ME4}'`);
await espera('passados 8 min volta', paraConferir, r => r.some(e => e.me_id === ME4) || JSON.stringify(r));
await semGatilho(`update envios set conferido_em = null, atualizado_em = now() where me_id='${ME4}'`);
await espera('mexida há pouco não entra', paraConferir, r => !r.some(e => e.me_id === ME4) || JSON.stringify(r));
await semGatilho(`update envios set conferido_em = null, atualizado_em = now() - interval '1 hour' where status in ('carrinho', 'cancelada', 'entregue')`);
await espera('aviso repetido sem novidade não renova a data da etiqueta', async () => { await semGatilho(`update envios set atualizado_em = now() - interval '2 hours' where me_id='${ME4}'`); await S(`select envio_aplicar('${ME4}', 'paga', '', '', 'cron', '{}')`); return q(`select atualizado_em < now() - interval '1 hour' velho from envios where me_id='${ME4}'`); }, r => r[0].velho === true || JSON.stringify(r));
await espera('cancelada, entregue e carrinho de 1 h não entram', paraConferir, r => !r.some(e => ['carrinho', 'cancelada', 'entregue'].includes(e.status)) || JSON.stringify(r));
await semGatilho(`update envios set conferido_em = null, atualizado_em = now() - interval '3 hours' where status = 'carrinho'`);
await espera('carrinho parado há 3 h entra (pode ter sido pago no site do Melhor Envio ou expirado)', paraConferir, r => r.some(e => e.status === 'carrinho') || JSON.stringify(r));
await semGatilho(`update envios set status = 'nao_entregue', conferido_em = null, atualizado_em = now() - interval '1 hour' where me_id = '${ME4}'`);
await espera('não entregue entra (reentrega)', paraConferir, r => r.some(e => e.me_id === ME4 && e.status === 'nao_entregue') || JSON.stringify(r));
await esperaErro('visitante não pede a lista do cron', () => AN(`select envio_para_conferir(50)`), 'permission denied');

console.log('Medidas das embalagens (painel › Envios):');
await espera('dono lê as embalagens (estimativas de 01/12)', () => D('select ler_embalagens() e'), r => (r[0].e['250'].peso === 0.3 && r[0].e.estimativa === true) || JSON.stringify(r));
await espera('dono salva medidas reais: deixam de ser estimativa e as outras ficam', async () => { await D(`select salvar_embalagens(${IT({ 250: { peso: '0,32', altura: 8, largura: 14, comprimento: 21 } })})`); return D('select ler_embalagens() e'); },
  r => (r[0].e['250'].peso === 0.32 && r[0].e['250'].altura === 8 && r[0].e['500'].peso === 0.56 && r[0].e.estimativa === false) || JSON.stringify(r));
await espera('a cotação passa a usar as medidas novas', () => S(`select envio_dados_pedido(array[${pe4.id}]::bigint[]) d`), r => r[0].d[0].embalagens['250'].peso === 0.32 || JSON.stringify(r[0].d[0].embalagens));
await esperaErro('peso zero é recusado com o motivo', () => D(`select salvar_embalagens(${IT({ 250: { peso: 0, altura: 8, largura: 14, comprimento: 21 } })})`), 'peso');
await esperaErro('medida fora do que a transportadora aceita é recusada', () => D(`select salvar_embalagens(${IT({ 250: { peso: 0.3, altura: 200, largura: 14, comprimento: 21 } })})`), 'medidas');
await esperaErro('embalagem que o site não vende é recusada', () => D(`select salvar_embalagens(${IT({ 777: { peso: 0.3, altura: 8, largura: 14, comprimento: 21 } })})`), 'Embalagem desconhecida');
await esperaErro('cliente logado não salva embalagens', () => como('authenticated', UID_CLIENTE, () => q(`select salvar_embalagens(${IT({})})`)), 'Só a equipe Benni');
await esperaErro('visitante não lê embalagens pelo painel', () => AN('select ler_embalagens()'), 'permission denied');

console.log('Baixa na fila de moer:');
{
  const itM = (await S(`select i.id from pedido_itens i join pedidos p on p.id = i.pedido_id where p.status in ('pago','moendo') order by i.id limit 1`))[0];
  const itF = (await S(`select i.id from pedido_itens i join pedidos p on p.id = i.pedido_id where p.status not in ('pago','moendo') order by i.id limit 1`))[0];
  await espera('há item na fila e item fora dela para o teste', async () => [itM, itF], r => (!!r[0] && !!r[1]) || JSON.stringify(r));
  await espera('dono marca moído: grava a hora só no item da fila', () => D(`select marcar_moido(array[${itM.id}, ${itF.id}]::bigint[]) n`), r => r[0].n === 1 || JSON.stringify(r));
  await espera('a hora fica no item', () => S(`select moido_em from pedido_itens where id = ${itM.id}`), r => r[0].moido_em !== null || JSON.stringify(r));
  await espera('marcar de novo não troca a hora', () => D(`select marcar_moido(array[${itM.id}]::bigint[]) n`), r => r[0].n === 0 || JSON.stringify(r));
  await espera('desfazer limpa', () => D(`select marcar_moido(array[${itM.id}]::bigint[], false) n`), r => r[0].n === 1 || JSON.stringify(r));
  await espera('o dono lê moido_em pela tabela', () => D(`select moido_em from pedido_itens where id = ${itM.id}`), r => (r.length === 1 && r[0].moido_em === null) || JSON.stringify(r));
  await esperaErro('cliente logado não dá baixa', () => como('authenticated', UID_CLIENTE, () => q(`select marcar_moido(array[${itM.id}]::bigint[])`)), 'Só a equipe Benni');
  await esperaErro('visitante não dá baixa', () => AN(`select marcar_moido(array[${itM.id}]::bigint[])`), 'permission denied');
}

console.log('Rastreio na Minha conta:');
const tokenDe = async (email) => { const c = (await S(`select conta_pedir_codigo('${email}') r`))[0].r; return (await AN(`select conta_entrar('${email}', '${c.codigo}') r`))[0].r.token; };
const tk1 = await tokenDe('envio1@x.com'), tk3 = await tokenDe('envio3@x.com');
const pedConta = async (tk, id) => ((await AN(`select conta_dados('${tk}') r`))[0].r.pedidos || []).find(p => p.id === id);
const envPe1 = (await q(`select status, rastreio_url from envios where pedido_id=${pe1.id} and status not in ('cancelada','expirada')`))[0];
await espera('o pedido traz a situação da etiqueta e o link do rastreio', () => pedConta(tk1, pe1.id), p => (envPe1 && p && p.envio_status === envPe1.status && p.rastreio_url === envPe1.rastreio_url && p.rastreio_url.length > 0) || JSON.stringify({ p, envPe1 }));
await espera('outro cliente não vê o pedido nem o rastreio', async () => [await pedConta(tk3, pe1.id)], r => r[0] === undefined || JSON.stringify(r));
await espera('com uma cancelada e outra nova, vale a nova (carrinho, ainda sem rastreio)', () => pedConta(tk3, pe3.id), p => (p && p.envio_status === 'carrinho' && p.rastreio_url === null) || JSON.stringify(p));
await espera('pedido sem etiqueta: envio_status vazio', async () => { await q(`update envios set status='cancelada' where pedido_id=${pe3.id}`); return pedConta(tk3, pe3.id); }, p => (p && p.envio_status === null) || JSON.stringify(p));

console.log('Pedido lançado pelo painel (08/12):');
const LP = (cli, itens, status, extra = '') => `select lancar_pedido_painel(null, ${IT(cli)}, ${IT(itens)}, 'whatsapp', 'Pix', '${status}'${extra}) id`;
await D(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n5',1000,'Torra','painel')`);
let pp1, pp2;
await espera('lança pedido do WhatsApp já pago: cliente novo, origem painel, 2 × 250 g baixa 500 g', async () => { pp1 = (await D(LP({ nome: 'Seu Zé', telefone: '(11) 98888-7777' }, [{ cafe_id: 'n5', qtd: 2, peso: 250, moagem: 'Moído' }], 'pago', ", 10, 5")))[0].id; return D(`select p.status, p.origem, p.canal, p.total, p.entrega->'servico'->>'em_maos' m, c.nome, c.origem co, (select estoque from cafes where id='n5') e from pedidos p join clientes c on c.id=p.cliente_id where p.id=${pp1}`); },
  r => (r[0].status === 'pago' && r[0].origem === 'painel' && r[0].canal === 'whatsapp' && Number(r[0].total) === 2 * 53.33 - 5 + 10 && r[0].m === 'true' && r[0].nome === 'Seu Zé' && r[0].co === 'whatsapp' && r[0].e === 500) || JSON.stringify(r));
await espera('pedido do painel não manda "pagamento confirmado"', () => q(`select count(*)::int n from privado.emails_fila where pedido_id=${pp1}`), r => r[0].n === 0 || JSON.stringify(r));
await espera('aguardando não baixa estoque e o Pix não cancela sozinho', async () => { pp2 = (await D(LP({ nome: 'Dona Maria', email: 'Maria@X.com' }, [{ cafe_id: 'n5', qtd: 1, peso: 500 }], 'aguardando')))[0].id; await q(`update pedidos set criado_em = now() - interval '2 hours' where id=${pp2}`); await q('select privado.cancelar_pix_vencidos()'); return q(`select status, (select estoque from cafes where id='n5') e from pedidos where id=${pp2}`); }, r => (r[0].status === 'aguardando' && r[0].e === 500) || JSON.stringify(r));
await espera('mesmo e-mail reaproveita o cliente', async () => { const id = (await D(LP({ nome: 'Maria', email: 'maria@x.com' }, [{ cafe_id: 'n5', qtd: 1, peso: 250 }], 'aguardando')))[0].id; return q(`select count(distinct cliente_id)::int n from pedidos where id in (${pp2}, ${id})`); }, r => r[0].n === 1 || JSON.stringify(r));
await esperaErro('sem estoque: avisa quanto tem e não grava', () => D(LP({ nome: 'X', telefone: '1' }, [{ cafe_id: 'n5', qtd: 3, peso: 250 }], 'pago')), 'tem só 0,5 kg');
await espera('o pedido recusado não ficou gravado', () => q(`select count(*)::int n from clientes where nome='X'`), r => r[0].n === 0 || JSON.stringify(r));
await esperaErro('cliente novo sem contato é recusado', () => D(LP({ nome: 'Sem contato' }, [{ cafe_id: 'n5', qtd: 1, peso: 250 }], 'aguardando')), 'pelo menos um contato');
await esperaErro('visitante não lança pedido', () => AN(LP({ nome: 'X', telefone: '1' }, [{ cafe_id: 'n5', qtd: 1 }], 'pago')), 'permission denied');
await esperaErro('cliente logado não lança pedido', () => como('authenticated', UID_CLIENTE, () => q(LP({ nome: 'X', telefone: '1' }, [{ cafe_id: 'n5', qtd: 1 }], 'pago'))), 'Só a equipe Benni');
await espera('com endereço: entrega guarda o CEP só com números', async () => { const id = (await D(`select lancar_pedido_painel(null, ${IT({ nome: 'Ana', instagram: '@ana' })}, ${IT([{ cafe_id: 'n5', qtd: 1, peso: 250 }])}, 'instagram', 'Dinheiro', 'aguardando', 0, 0, ${IT({ cep: '01310-100', rua: 'Av. Paulista', numero: '10', cidade: 'São Paulo', uf: 'sp' })}) id`))[0].id; return q(`select entrega->>'cep' c, entrega->>'uf' u, pagamento from pedidos where id=${id}`); }, r => (r[0].c === '01310100' && r[0].u === 'SP' && r[0].pagamento === 'Dinheiro') || JSON.stringify(r));

console.log('Cupom de um café só (16/12):');
await D(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n4',5000,'Entrada',''),('n5',5000,'Entrada','')`);
await D(`insert into cupons (codigo,tipo,valor,cafe_id) values ('SO4','%',10,'n4'), ('SO4R','R$',500,'n4')`);
await espera('10% do Nº 4 conta só sobre o Nº 4 (53,33 → 5,33)', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 1, peso: 250 }, { cafe_id: 'n5', qtd: 1, peso: 250 }])}, 'so4') o`), r => (r[0].o.desconto === 5.33 && r[0].o.cupom_cafe && r[0].o.subtotal > 53.33) || JSON.stringify(r[0].o));
await espera('valor fixo maior que o café desconta só até o preço dele', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n4', qtd: 1, peso: 250 }, { cafe_id: 'n5', qtd: 1, peso: 250 }])}, 'SO4R') o`), r => r[0].o.desconto === 53.33 || JSON.stringify(r[0].o));
await esperaErro('sem o café no carrinho o cupom não vale', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n5', qtd: 1, peso: 250 }])}, 'SO4')`), 'vale só para o');
await espera('cupom sem café continua valendo para o carrinho todo', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'n5', qtd: 1, peso: 250 }])}, 'BEMVINDO10') o`), r => r[0].o.desconto > 0 || JSON.stringify(r[0].o));

console.log('Frete a combinar (16/12):');
const ENTC = IT({ cep: '01310-100', cidade: 'São Paulo', uf: 'SP', rua: 'Av. Paulista', numero: '1000', servico: { id: 'combinar', nome: 'Frete a combinar', a_combinar: true } });
const SEDEX = IT({ id: '2', nome: 'SEDEX', empresa: 'Correios', prazo: 2 });
const pedCombinar = async (email) => { const p = (await S(`select criar_pedido_site(${P1}, '', ${cli(email, {})}, ${ENTC}, 0, 'Pix') r`))[0].r; await S(`select registrar_pagamento_mp(${p.id}, 'mp-${email}', 'approved', 'accredited', ${p.total}, 'pix')`); return p; };
let pcb, fcb;
await espera('paga só os cafés e fica a combinar', async () => { pcb = await pedCombinar('fc1@x.com'); return S(`select status_pedido_site(${pcb.id}, '${pcb.chave}') s`); }, r => (r[0].s.status === 'pago' && Number(r[0].s.frete) === 0 && r[0].s.a_combinar === true) || JSON.stringify(r[0].s));
await esperaErro('visitante não abre a cobrança direto no banco', () => AN(`select frete_combinar_dados(${pcb.id}, '${pcb.chave}')`), 'permission denied');
await esperaErro('chave errada não acha o pedido', () => S(`select frete_combinar_criar(${pcb.id}, gen_random_uuid(), ${SEDEX}, 32.1, 'Pix')`), 'Pedido não encontrado');
await espera('abre a cobrança do SEDEX (32,10) sem mexer no pedido', async () => { fcb = (await S(`select frete_combinar_criar(${pcb.id}, '${pcb.chave}', ${SEDEX}, 32.1, 'Pix') r`))[0].r; return q(`select frete, total from pedidos where id=${pcb.id}`); }, r => (fcb.aplicado === false && fcb.valor === 32.1 && r[0].frete === '0.00' && Number(r[0].total) === Number(pcb.total)) || JSON.stringify([fcb, r]));
await espera('valor pago diferente não aplica o frete', async () => { const v = (await S(`select registrar_pagamento_frete(${fcb.frete_id}, 'ORDF1', 'approved', '', 10, 'pix') v`))[0].v; return q(`select '${v}' v, frete from pedidos where id=${pcb.id}`); }, r => (r[0].v === 'frete_valor_diferente' && r[0].frete === '0.00') || JSON.stringify(r));
await espera('frete pago: soma no pedido e o SEDEX vira o serviço da etiqueta', async () => { const v = (await S(`select registrar_pagamento_frete(${fcb.frete_id}, 'ORDF1', 'approved', 'accredited', 32.1, 'pix') v`))[0].v; return q(`select '${v}' v, frete, total, entrega->'servico'->>'id' sid, privado.a_combinar(entrega) ac, (select status from pedido_fretes where id=${fcb.frete_id}) fs from pedidos where id=${pcb.id}`); }, r => (r[0].v === 'frete_pago' && r[0].frete === '32.10' && Number(r[0].total) === Math.round((Number(pcb.total) + 32.1) * 100) / 100 && r[0].sid === '2' && r[0].ac === false && r[0].fs === 'pago') || JSON.stringify(r));
await espera('o mesmo aviso de novo não soma em dobro', async () => { const v = (await S(`select registrar_pagamento_frete(${fcb.frete_id}, 'ORDF1', 'approved', 'accredited', 32.1, 'pix') v`))[0].v; return q(`select '${v}' v, frete from pedidos where id=${pcb.id}`); }, r => (r[0].v === 'frete_ja_pago' && r[0].frete === '32.10') || JSON.stringify(r));
await esperaErro('depois de combinado não abre outra cobrança', () => S(`select frete_combinar_criar(${pcb.id}, '${pcb.chave}', ${SEDEX}, 32.1, 'Pix')`), 'já foi combinado');
await espera('Pix do frete vencido cancela só a cobrança', async () => { const p = await pedCombinar('fc2@x.com'); const f = (await S(`select frete_combinar_criar(${p.id}, '${p.chave}', ${SEDEX}, 32.1, 'Pix') r`))[0].r; const v = (await S(`select registrar_pagamento_frete(${f.frete_id}, 'ORDF2', 'cancelled', 'expired', 32.1, 'pix') v`))[0].v; return q(`select '${v}' v, p.status, privado.a_combinar(p.entrega) ac, (select status from pedido_fretes where id=${f.frete_id}) fs from pedidos p where id=${p.id}`); }, r => (r[0].v === 'frete_cancelado' && r[0].status === 'pago' && r[0].ac === true && r[0].fs === 'cancelado') || JSON.stringify(r));
await espera('frete de valor zero (promoção) vale na hora', async () => { const p = await pedCombinar('fc3@x.com'); const f = (await S(`select frete_combinar_criar(${p.id}, '${p.chave}', ${SEDEX}, 0, null) r`))[0].r; return q(`select '${f.aplicado}' a, frete, privado.a_combinar(entrega) ac from pedidos where id=${p.id}`); }, r => (r[0].a === 'true' && r[0].frete === '0.00' && r[0].ac === false) || JSON.stringify(r));
await espera('dono resolve como entrega em mãos pelo painel', async () => { const p = await pedCombinar('fc4@x.com'); await D(`select frete_combinado_em_maos(${p.id})`); return q(`select entrega->'servico'->>'em_maos' m, privado.a_combinar(entrega) ac from pedidos where id=${p.id}`); }, r => (r[0].m === 'true' && r[0].ac === false) || JSON.stringify(r));
await esperaErro('cliente logado não resolve o frete pelo painel', () => como('authenticated', UID_CLIENTE, () => q(`select frete_combinado_em_maos(${pcb.id})`)), 'Só a equipe');
await espera('dono lê as cobranças de frete; cliente logado não vê nenhuma', async () => { const d = await D('select count(*)::int n from pedido_fretes'); const c = await como('authenticated', UID_CLIENTE, () => q('select count(*)::int n from pedido_fretes')); return [d[0].n, c[0].n]; }, r => (r[0] >= 3 && r[1] === 0) || JSON.stringify(r));

console.log('Drip por café (16/12):');
{
  const estDe = async (id) => (await q(`select estoque from cafes where id='${id}'`))[0].estoque;
  await q(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n5',1000,'Torra','drip16')`);
  const DR = (qtd, sabor) => ({ cafe_id: 'drip', qtd, ...(sabor ? { sabor } : {}) });
  await esperaErro('drip sem café escolhido não entra no carrinho', () => S(`select orcar_carrinho(${IT([DR(2)])})`), 'O café de um dos drips');
  await espera('drip do Nº 5: leva o café no item, nome na linha', () => S(`select orcar_carrinho(${IT([DR(3, 'n5')])}) o`),
    r => { const it = r[0].o.itens[0]; return (it.sabor_id === 'n5' && /Nº 5/.test(it.moagem) && it.qtd === 3) || JSON.stringify(it); });
  const esg = (await q(`select id from cafes where ativo and perfil in ('classicos','frutados','fermentados') and estoque < 10 order by id limit 1`))[0];
  if (esg) await esperaErro('drip de café esgotado é recusado', () => S(`select orcar_carrinho(${IT([DR(1, esg.id)])})`), 'cada drip usa 10 g');
  await esperaErro('drip de outro drip ou do kit não vale', () => S(`select orcar_carrinho(${IT([DR(1, 'kit-drip')])})`), 'O café de um dos drips');
  await esperaErro('kit degustação saiu da loja', () => S(`select orcar_carrinho(${IT([{ cafe_id: 'kit-drip', qtd: 1 }])})`), 'não está mais à venda');
  await esperaErro('drip + pacote somam no estoque do mesmo café (300 g: 250 g + 6 drips não cabe)', async () => { const e = await estDe('n5'); await q(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n5',${300 - e},'Ajuste','drip16')`); try { await S(`select orcar_carrinho(${IT([{ cafe_id: 'n5', qtd: 1, peso: 250 }, DR(5, 'n5')])})`); return await S(`select orcar_carrinho(${IT([{ cafe_id: 'n5', qtd: 1, peso: 250 }, DR(6, 'n5')])})`); } finally { await q(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n5',${e - 300},'Ajuste','drip16')`); } }, 'cada drip usa 10 g');
  const a5 = await estDe('n5'), aD = await estDe('drip');
  const pd = (await S(`select criar_pedido_site(${IT([DR(4, 'n5')])}, '', ${cli('drip16@x.com', {})}, ${ENT}, 19.9, 'Pix') r`))[0].r;
  await espera('pedido do site grava o café do drip', () => q(`select sabor_id, moagem from pedido_itens where pedido_id=${pd.id}`), r => (r[0].sabor_id === 'n5' && /Nº 5/.test(r[0].moagem)) || JSON.stringify(r));
  await espera('pago: 4 drips tiram 40 g do Nº 5 e nada do drip', async () => { await D(`select mudar_status_pedido(${pd.id},'pago')`); return [await estDe('n5'), await estDe('drip')]; }, ([e5, eD]) => (e5 === a5 - 40 && eD === aD) || JSON.stringify([a5, aD, e5, eD]));
  await espera('cancelado: os 40 g voltam', async () => { await D(`select mudar_status_pedido(${pd.id},'cancelado')`); return estDe('n5'); }, e => e === a5 || e);
  const NPI = IT([DR(2, 'n5')]), NPC = IT({ nome: 'Cliente Drip', telefone: '11999990000' });
  await esperaErro('lançar pedido: drip sem café é recusado', () => D(`select lancar_pedido_painel(null, ${NPC}, ${IT([DR(2)])}, 'whatsapp', 'Pix', 'pago')`), 'Escolha de qual café é o drip');
  await espera('lançar pedido pago: 2 drips do Nº 5 tiram 20 g', async () => { const id = (await D(`select lancar_pedido_painel(null, ${NPC}, ${NPI}, 'whatsapp', 'Pix', 'pago') id`))[0].id; const r = [await estDe('n5'), (await q(`select sabor_id from pedido_itens where pedido_id=${id}`))[0].sabor_id]; await D(`select mudar_status_pedido(${id},'cancelado')`); return r; }, ([e, s]) => (e === a5 - 20 && s === 'n5') || JSON.stringify([a5, e, s]));
}
console.log('Tamanho personalizado (16/12):');
{
  await q(`insert into estoque_movimentos (cafe_id,qtd,motivo,ref) values ('n3',5000,'Torra','tam16')`);
  const pr = async (peso) => (await S(`select orcar_carrinho(${IT([{ cafe_id: 'n3', qtd: 1, peso }])}) o`))[0].o.itens[0];
  const tab = (await q(`select precos from cafes where id='n3'`))[0].precos;
  await espera('peso da tabela usa o preço da tabela (250 g)', () => pr(250), it => +it.preco_unit === +tab['250'] || JSON.stringify(it));
  const esperado = (g, a, b) => Math.round((Math.round(tab[a] * 100) * (b - a) + Math.round((tab[b] - tab[a]) * 100) * (g - a)) / (b - a)) / 100;
  await espera('259 g fica entre 250 g e 300 g, proporcional', () => pr(259), it => (+it.preco_unit === esperado(259, 250, 300) && it.peso === 259) || JSON.stringify([it, esperado(259, 250, 300)]));
  await espera('75 g entre 50 g e 100 g', () => pr(75), it => +it.preco_unit === esperado(75, 50, 100) || JSON.stringify(it));
  await espera('600 g, o maior, é o da tabela', () => pr(600), it => +it.preco_unit === +tab['600'] || JSON.stringify(it));
  await esperaErro('49 g é menos que o menor pacote', () => pr(49), 'vai de 50 a 600 g');
  await esperaErro('601 g passa do maior pacote', () => pr(601), 'vai de 50 a 600 g');
  await esperaErro('peso quebrado não passa', () => pr(259.5), '');
  await espera('estoque conta os gramas do tamanho personalizado', async () => { const e = (await q(`select estoque from cafes where id='n3'`))[0].estoque; const id = (await D(`select lancar_pedido_painel(null, ${IT({ nome: 'Cliente Gramas', telefone: '11999990001' })}, ${IT([{ cafe_id: 'n3', qtd: 2, peso: 337 }])}, 'whatsapp', 'Pix', 'pago') id`))[0].id; const d = (await q(`select estoque from cafes where id='n3'`))[0].estoque; const it = (await q(`select peso, preco_unit from pedido_itens where pedido_id=${id}`))[0]; await D(`select mudar_status_pedido(${id},'cancelado')`); return [e - d, it.peso, +it.preco_unit]; }, ([g, p, v]) => (g === 674 && p === 337 && v === esperado(337, 300, 400)) || JSON.stringify([g, p, v]));
  await espera('venda fora do site com 410 g cobra o proporcional', async () => { const id = (await D(`select registrar_venda('feira', ${IT([{ cafe_id: 'n3', qtd: 1, peso: 410 }])}, 'Pix') id`))[0].id; return +(await D(`select valor from lancamentos where id='${id}'`))[0].valor; }, v => v === esperado(410, 400, 500) || v);
}
console.log('Estoque verde e Torrei (16/12):');
{
  const est = async (id) => (await q(`select estoque, estoque_verde from cafes where id='${id}'`))[0];
  const a = await est('n3');
  await espera('entrada de 5 kg de verde: só o verde sobe', async () => { await D(`select lancar_verde('n3', 5000, 'Saca 12/12')`); return est('n3'); }, e => (e.estoque_verde === a.estoque_verde + 5000 && e.estoque === a.estoque) || JSON.stringify([a, e]));
  await espera('torrei 1 kg de verde, saiu 840 g: verde −1000, torrado +840', async () => { await D(`select registrar_torra('n3', 1000, 840, 'Lote 16/12')`); return est('n3'); }, e => (e.estoque_verde === a.estoque_verde + 4000 && e.estoque === a.estoque + 840) || JSON.stringify([a, e]));
  await espera('a torra fica nos dois históricos', () => q(`select (select qtd from estoque_verde_movimentos where cafe_id='n3' and motivo='Torra' order by id desc limit 1) v, (select qtd from estoque_movimentos where cafe_id='n3' and motivo='Torra' and ref='Lote 16/12' order by id desc limit 1) t`), r => (r[0].v === -1000 && r[0].t === 840) || JSON.stringify(r));
  await esperaErro('torrado mais pesado que o verde é recusado', () => D(`select registrar_torra('n3', 500, 600)`), 'não pode pesar mais');
  await esperaErro('torrar mais verde do que tem é recusado', () => D(`select registrar_torra('n3', 999000, 800000)`), 'de verde');
  await esperaErro('drip não tem verde', () => D(`select lancar_verde('drip', 100)`), 'não tem café verde');
  await espera('ajuste do verde para 2 kg', async () => { await D(`select ajustar_verde('n3', 2000, 'Contagem')`); return est('n3'); }, e => e.estoque_verde === 2000 || JSON.stringify(e));
  await esperaErro('verde não se edita direto', () => D(`update cafes set estoque_verde = 1 where id='n3'`), 'O estoque muda só por');
  await esperaErro('cliente não lança verde', () => como('authenticated', UID_CLIENTE, () => q(`select lancar_verde('n3', 100)`)), 'Só a equipe Benni');
  await esperaErro('cliente não registra torra', () => como('authenticated', UID_CLIENTE, () => q(`select registrar_torra('n3', 100, 80)`)), 'Só a equipe Benni');
  await esperaErro('verde não vende: café sem torrado continua esgotado', async () => { await D(`select lancar_verde('n8', 3000)`); return S(`select orcar_carrinho(${IT([{ cafe_id: 'n8', qtd: 1, peso: 250 }])})`); }, 'tem só 0 kg');
}
console.log('Permissões de função:');
await espera('nenhuma função do public executável por anon', () => q(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','privado') and has_function_privilege('anon', p.oid, 'EXECUTE') and p.proname not in ('e_admin', 'status_pedido_site', 'conta_entrar', 'conta_dados', 'conta_sair')`), r => r.length === 0 || r.map(x => x.proname).join(','));
await espera('RLS ligada em todas as tabelas do public', () => q(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity`), r => r.length === 0 || r.map(x => x.relname).join(','));

console.log(`\n${ok} ok · ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
