// Testa as regras das Edge Functions (supabase/functions/_shared/loja.mjs) no Node,
// com o Melhor Envio simulado. Uso: cd supabase/testes && npm test
import crypto from 'node:crypto';
import { aplicaGratis, assinaturaValida, cepOrigemDe, corpoOrder, cotar, lerConfigEnvio, opcoesPermitidas, lerOrder, freteTabela, montarProdutos, motivoMP, opcoesME, emailCodigo, enviarEmail, emailPedido, drenarEmails } from '../functions/_shared/loja.mjs';

let ok = 0, falhas = 0;
const confere = (n, c, info) => { if (c) { ok++; console.log('  ✓', n); } else { falhas++; console.log('  ✗', n, info !== undefined ? '→ ' + JSON.stringify(info).slice(0, 300) : ''); } };

console.log('Regras da loja (Edge Functions):');
const EMB = { 250: { peso: 0.3, altura: 7, largura: 13, comprimento: 20 }, 500: { peso: 0.56, altura: 8, largura: 16, comprimento: 25 }, drip: { peso: 0.015, altura: 1, largura: 8, comprimento: 10 } };
const ITENS = [{ cafe_id: 'n4', perfil: 'frutados', qtd: 2, peso: 250, preco_unit: 53.33 }, { cafe_id: 'drip', perfil: 'drip', qtd: 5, peso: null, preco_unit: 6.11 }];
const prods = montarProdutos(ITENS, EMB);
confere('pacote de 250 g vira caixa de 13 × 7 × 20 cm e 0,3 kg, com seguro pelo preço', prods[0].width === 13 && prods[0].height === 7 && prods[0].length === 20 && prods[0].weight === 0.3 && prods[0].quantity === 2 && prods[0].insurance_value === 53.33, prods[0]);
confere('drip usa a medida do sachê', prods[1].weight === 0.015 && prods[1].quantity === 5, prods[1]);
confere('tamanho sem medida usa a do próximo pacote acima (300 g → 500 g)', montarProdutos([{ cafe_id: 'x', qtd: 1, peso: 300, preco_unit: 1 }], EMB)[0].weight === 0.56);

const ME = [
  { id: 2, name: 'SEDEX', price: '32.10', delivery_time: 2, company: { name: 'Correios' } },
  { id: 1, name: 'PAC', price: '21.40', custom_price: '20.90', delivery_time: 6, custom_delivery_time: 7, company: { name: 'Correios' } },
  { id: 3, name: '.Package', error: 'Serviço indisponível para o trecho.', company: { name: 'Jadlog' } },
];
const op = opcoesME(ME);
confere('serviço com erro fica de fora; ordena do mais barato', op.length === 2 && op[0].nome === 'PAC' && op[0].valor === 20.9 && op[0].prazo === 7, op);
confere('filtro de serviços (ME_SERVICOS)', opcoesME(ME, '2').length === 1);
const gr = aplicaGratis(op, true);
confere('frete grátis: só a opção mais barata sai de graça', gr[0].valor === 0 && gr[0].valor_cheio === 20.9 && gr[1].valor === 32.1, gr);
confere('sem frete grátis nada muda', aplicaGratis(op, false)[0].valor === 20.9);
confere('tabela por região (CEP de SP)', freteTabela('01310100')[0].valor === 14.9);

const ORC = { itens: ITENS, embalagens: EMB, gratis: false };
let pedido = null;
const fakeOk = async (url, o) => { pedido = { url, o }; return new Response(JSON.stringify(ME), { status: 200 }); };
let r = await cotar('01310100', ORC, { meToken: 'tk', cepOrigem: '13560-000', contato: 'loja@x.com' }, fakeOk);
confere('cota no sandbox por padrão, com token e User-Agent de contato', pedido.url === 'https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate' && pedido.o.headers.Authorization === 'Bearer tk' && pedido.o.headers['User-Agent'].includes('loja@x.com'), pedido.url);
const enviado = JSON.parse(pedido.o.body);
confere('manda CEP de origem e destino e os pacotes', enviado.from.postal_code === '13560000' && enviado.to.postal_code === '01310100' && enviado.products.length === 2, enviado);
confere('resposta do Melhor Envio vira opções reais', !r.estimativa && r.opcoes.length === 3, r);
confere('frete a combinar entra sempre no fim, de graça e marcado', r.opcoes[2].id === 'combinar' && r.opcoes[2].valor === 0 && r.opcoes[2].a_combinar === true, r.opcoes);
await cotar('01310100', ORC, { meToken: 'tk', meAmbiente: 'producao', cepOrigem: '13560000' }, fakeOk);
confere('em produção usa o endereço de produção', pedido.url.startsWith('https://melhorenvio.com.br/'));
r = await cotar('01310100', ORC, { meToken: '', cepOrigem: '' }, fakeOk);
confere('sem token: tabela marcada como estimativa', r.estimativa && r.aviso === 'sem_token' && r.opcoes[0].id === 'tabela', r);
const errLog = console.error; console.error = () => {};
r = await cotar('01310100', { ...ORC, gratis: true }, { meToken: 'tk', cepOrigem: '13560000' }, async () => new Response('fora', { status: 503 }));
console.error = errLog;
confere('Melhor Envio fora do ar: tabela, e o frete grátis continua valendo', r.estimativa && r.aviso === 'me_fora' && r.opcoes[0].valor === 0, r);
r = await cotar('01310100', ORC, { meToken: 'tk', cepOrigem: '13560000' }, async () => new Response(JSON.stringify([{ id: 1, error: 'x' }]), { status: 200 }));
confere('nenhuma transportadora atende: sobra só o frete a combinar', !r.erro && r.sem_transportadora && r.opcoes.length === 1 && r.opcoes[0].id === 'combinar', r);
// opcionais e transportadoras do painel (Melhor Envio, 03/12)
await cotar('01310100', ORC, { meToken: 'tk', cepOrigem: '13560000' }, fakeOk, { aviso: true, mao_propria: false });
let opEnv = JSON.parse(pedido.o.body).options;
confere('aviso de recebimento marcado vai como receipt', opEnv.receipt === true && opEnv.own_hand === false, opEnv);
await cotar('01310100', ORC, { meToken: 'tk', cepOrigem: '13560000' }, fakeOk);
opEnv = JSON.parse(pedido.o.body).options;
confere('sem opcionais, os dois vão desligados', opEnv.receipt === false && opEnv.own_hand === false, opEnv);
confere('transportadoras do painel (lista de números) filtram', opcoesME(ME, [2]).length === 1 && opcoesME(ME, [2])[0].nome === 'SEDEX');
confere('lista vazia de transportadoras = todas', opcoesME(ME, []).length === 2);
// 08/12 (Edu): cliente com frete grátis = o dono leva em mãos. As transportadoras aparecem com o
// preço de verdade e, em cima, uma opção "Frete grátis" que a pessoa escolhe clicando.
const ORC_CLI = { ...ORC, gratis: true, gratis_cliente: true, base: 46.67, frete_gratis_acima: 200 };
r = await cotar('01310100', ORC_CLI, { meToken: 'tk', cepOrigem: '13560000' }, fakeOk);
confere('cliente com frete grátis: primeira opção é o Frete grátis (em mãos)', r.opcoes[0].id === 'gratis' && r.opcoes[0].valor === 0 && r.opcoes[0].em_maos === true, r.opcoes);
confere('cliente com frete grátis: as transportadoras mantêm o preço cheio', r.opcoes.length === 4 && r.opcoes[1].valor === 20.9 && r.opcoes[2].valor === 32.1, r.opcoes);
r = await cotar('01310100', { ...ORC_CLI, base: 250 }, { meToken: 'tk', cepOrigem: '13560000' }, fakeOk);
confere('cliente com frete grátis E acima de R$ 200: em mãos + a mais barata de graça (promoção)', r.opcoes[0].id === 'gratis' && r.opcoes[1].valor === 0 && r.opcoes[1].valor_cheio === 20.9, r.opcoes);
r = await cotar('01310100', { ...ORC, gratis: true, gratis_cliente: false, base: 250, frete_gratis_acima: 200 }, { meToken: 'tk', cepOrigem: '13560000' }, fakeOk);
confere('só a promoção acima de R$ 200: sem opção em mãos, a mais barata de graça', !r.opcoes.some(o => o.id === 'gratis') && r.opcoes[0].valor === 0, r.opcoes);
r = await cotar('01310100', ORC_CLI, { meToken: '', cepOrigem: '' }, fakeOk);
confere('cliente com frete grátis, sem Melhor Envio: em mãos + tabela com preço', r.opcoes[0].id === 'gratis' && r.opcoes[1].id === 'tabela' && r.opcoes[1].valor > 0, r.opcoes);
const perm = opcoesPermitidas({ aviso: true, mao_propria: true }, { aviso: true, mao_propria: false });
confere('opcional que a loja não oferece é ignorado', perm.aviso === true && perm.mao_propria === false, perm);
confere('sem pedido do cliente, nada marcado', (() => { const p = opcoesPermitidas(undefined, { aviso: true, mao_propria: true }); return p.aviso === false && p.mao_propria === false; })());
const sbCfg = (resp) => ({ rpc: async (nome) => (nome === 'config_envio_servidor' ? resp : { error: { message: 'nome errado' } }) });
let ce = await lerConfigEnvio(sbCfg({ data: { remetente: { cep: '13560000' }, servicos: [1, 2], opcionais: { aviso: true, mao_propria: false } } }));
confere('lê a configuração de envio do banco', ce.servicos.join() === '1,2' && ce.opcionais.aviso === true && ce.remetente.cep === '13560000', ce);
console.error = () => {};
ce = await lerConfigEnvio(sbCfg({ error: { message: 'fora' } }));
console.error = errLog;
confere('configuração fora do ar: nada oferecido, todas as transportadoras', ce.servicos.length === 0 && ce.opcionais.aviso === false && ce.opcionais.mao_propria === false, ce);

confere('motivo de recusa em português (saldo)', motivoMP('cc_rejected_insufficient_amount').includes('saldo'));
confere('recusa desconhecida ainda diz o que fazer', motivoMP('cc_rejected_xyz').includes('Pix'));
confere('recusa no formato da API de Orders (sem prefixo)', motivoMP('insufficient_amount').includes('saldo'));
confere('em análise (Orders) diz que está em análise, não que foi recusado', motivoMP('in_process').includes('análise') && !motivoMP('in_process').includes('não foi aprovado'));
confere('recusa do banco (Orders) tem mensagem própria', motivoMP('rejected_by_issuer').includes('banco do cartão'));
// API de Orders (02/12)
const cp = corpoOrder({ pedido: { id: 1005, total: 115.89 }, cliente: { nome: 'Bia de Souza', email: 'Bia@X.com', cpf: '123.456.789-09' }, pagamento: 'pix' });
const pp = cp.transactions.payments[0];
confere('order do Pix: online, automática, valor em texto, referência e CPF só números',
  cp.type === 'online' && cp.processing_mode === 'automatic' && cp.total_amount === '115.89' && pp.amount === '115.89' && cp.external_reference === '1005'
  && pp.payment_method.id === 'pix' && pp.payment_method.type === 'bank_transfer' && pp.expiration_time === 'PT30M'
  && cp.payer.identification.number === '12345678909' && cp.payer.last_name === 'de Souza' && cp.payer.email === 'bia@x.com', cp);
const cf = corpoOrder({ pedido: { id: 1012, total: 32.1 }, cliente: { nome: 'Bia', email: 'b@x.com', cpf: '1' }, pagamento: 'pix', referencia: 'frete-7', descricao: 'Frete do pedido #1012 · Benni Cafés' });
confere('cobrança só do frete: referência frete-<id> e o valor do frete', cf.external_reference === 'frete-7' && cf.total_amount === '32.10' && /Frete do pedido #1012/.test(cf.description), cf);
confere('aviso de order do frete: lerOrder separa o número da cobrança', lerOrder({ id: 'ORD1', status: 'processed', external_reference: 'frete-7' }).frete === 7 && lerOrder({ id: 'ORD1', external_reference: '1012' }).frete === null);
confere('valor redondo vai com 2 casas', corpoOrder({ pedido: { id: 1, total: 10 }, cliente: { nome: 'A', email: 'a@b.c', cpf: '1' }, pagamento: 'pix' }).total_amount === '10.00');
const cc = corpoOrder({ pedido: { id: 1, total: 10 }, cliente: { nome: 'Ana', email: 'a@b.c', cpf: '1' }, pagamento: 'cartao', cartao: { token: 'tok', payment_method_id: 'visa', issuer_id: '25', installments: 12 } });
const cm = cc.transactions.payments[0].payment_method;
confere('cartão: só o token, crédito por padrão, limita a 3 parcelas, sem validade de Pix',
  cm.token === 'tok' && cm.id === 'visa' && cm.type === 'credit_card' && cm.installments === 3 && !('expiration_time' in cc.transactions.payments[0]) && !JSON.stringify(cc).includes('card_number'), cc);
confere('cartão de débito vai como debit_card', corpoOrder({ pedido: { id: 1, total: 10 }, cliente: { nome: 'A', email: 'a@b.c', cpf: '1' }, pagamento: 'cartao', cartao: { token: 't', payment_method_id: 'debelo', tipo: 'debit_card' } }).transactions.payments[0].payment_method.type === 'debit_card');

const ordPix = { id: 'ORD01ABC', status: 'action_required', status_detail: 'waiting_transfer', external_reference: '1005', total_amount: '115.89', total_paid_amount: '0.00',
  transactions: { payments: [{ id: 'PAY01', status: 'action_required', status_detail: 'waiting_transfer', amount: '115.89', payment_method: { id: 'pix', type: 'bank_transfer', qr_code: '000201...', qr_code_base64: 'iVBOR', ticket_url: 'https://mp/t' } }] } };
const lp = lerOrder(ordPix, new Date('2026-12-02T15:00:00Z'));
confere('order de Pix aguardando: pendente, com QR, pedido e prazo', lp.status === 'pending' && lp.mpId === 'ORD01ABC' && lp.pedido === 1005 && lp.metodo === 'pix' && lp.valor === 115.89
  && lp.pix.copia_cola === '000201...' && lp.pix.qr_base64 === 'iVBOR' && lp.pix.link === 'https://mp/t' && lp.pix.expira === '2026-12-02T15:30:00.000Z', lp);
const la = lerOrder({ ...ordPix, status: 'processed', status_detail: 'accredited', total_paid_amount: '115.89' });
confere('order processada vira aprovado com o valor pago', la.status === 'approved' && la.valor === 115.89, la);
const ordCartao = (st, det) => ({ id: 'ORD02', status: st, status_detail: det, external_reference: '7', total_amount: '50.00',
  transactions: { payments: [{ status: st, status_detail: det, payment_method: { id: 'master', type: 'credit_card' } }] } });
confere('cartão recusado: rejected com o motivo do pagamento', lerOrder(ordCartao('failed', 'insufficient_amount')).status === 'rejected' && lerOrder(ordCartao('failed', 'insufficient_amount')).detalhe === 'insufficient_amount' && !lerOrder(ordCartao('failed', 'x')).pix);
confere('em análise vira in_process; cancelada e estornada mantêm o sentido', lerOrder(ordCartao('processing', 'in_process')).status === 'in_process' && lerOrder(ordCartao('canceled', 'expired')).status === 'cancelled' && lerOrder(ordCartao('refunded', 'refunded')).status === 'refunded' && lerOrder(ordCartao('charged_back', 'in_process')).status === 'charged_back');

// assinatura do aviso, calculada como o Mercado Pago faz
const SEG = 'segredo-de-teste', ts = String(Date.now());
const v1 = crypto.createHmac('sha256', SEG).update(`id:123456;request-id:req-1;ts:${ts};`).digest('hex');
confere('assinatura certa é aceita', await assinaturaValida(SEG, `ts=${ts},v1=${v1}`, 'req-1', '123456'));
confere('assinatura com outro id é recusada', !(await assinaturaValida(SEG, `ts=${ts},v1=${v1}`, 'req-1', '999')));
confere('segredo errado é recusado', !(await assinaturaValida('outro', `ts=${ts},v1=${v1}`, 'req-1', '123456')));
confere('sem cabeçalho é recusado', !(await assinaturaValida(SEG, null, 'req-1', '123456')));
const vOrd = crypto.createHmac('sha256', SEG).update(`id:ord01abc;request-id:req-2;ts:${ts};`).digest('hex');
confere('id de order (ORD...) vai em minúsculas no manifesto', await assinaturaValida(SEG, `ts=${ts},v1=${vOrd}`, 'req-2', 'ORD01ABC'));
const vOrdM = crypto.createHmac('sha256', SEG).update(`id:ORD01ABC;request-id:req-2;ts:${ts};`).digest('hex');
confere('segunda tentativa com o id como veio', !(await assinaturaValida(SEG, `ts=${ts},v1=${vOrdM}`, 'req-2', 'ORD01ABC')) && await assinaturaValida(SEG, `ts=${ts},v1=${vOrdM}`, 'req-2', 'ORD01ABC', 0, Date.now(), false));
confere('aviso velho é recusado com tolerância', !(await assinaturaValida(SEG, `ts=${ts},v1=${v1}`, 'req-1', '123456', 300, Date.now() + 3600e3)));

console.log('E-mail do código:');
const em = emailCodigo('Bia <script>', '042817');
confere('assunto traz o código', em.assunto.startsWith('042817'));
confere('nome é escapado no HTML', em.html.includes('Bia &lt;script&gt;') && !em.html.includes('<script>'));
let envio = null;
const falso = (st, corpo) => async (url, o) => { envio = { url, o: JSON.parse(o.body), aut: o.headers.Authorization }; return { ok: st < 300, status: st, json: async () => corpo }; };
confere('manda pelo Resend com a chave', (await enviarEmail({ chave: 're_x', remetente: 'Benni <a@b.com>' }, 'bia@x.com', em, falso(200, {}))) === null && envio.aut === 'Bearer re_x' && envio.o.to[0] === 'bia@x.com');
confere('domínio não confirmado: motivo claro', /não foi confirmado/.test(await enviarEmail({ chave: 'x', remetente: 'y' }, 'a@b.com', em, falso(403, { message: 'domain not verified' }))));
confere('sem rede: motivo em português', /Não conseguimos/.test(await enviarEmail({ chave: 'x', remetente: 'y' }, 'a@b.com', em, async () => { throw new Error('rede'); })));

console.log('E-mails do pedido:');
const PED = { id: 1042, nome: 'Bia', subtotal: 106.66, desconto: 10, frete: 0, total: 96.66, rastreio: 'BR123456789BR',
  entrega: { rua: 'Av. Paulista', numero: '1000', bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'SP', cep: '01310-100' },
  itens: [{ nome: 'Nº 4 · Frutas <Amarelas>', qtd: 2, peso: 250, moagem: 'Moído' }] };
const conf = emailPedido('confirmado', PED);
confere('confirmado: número, itens, total, frete grátis e endereço', conf.assunto.includes('#1042') && conf.texto.includes('2× Nº 4') && conf.texto.includes('R$ 96,66') && conf.texto.includes('Frete: grátis') && conf.texto.includes('Desconto: −R$ 10,00') && conf.texto.includes('Av. Paulista, 1000'));
confere('confirmado: HTML escapado e link para Minha conta', conf.html.includes('&lt;Amarelas&gt;') && conf.html.includes('https://bennicafe.com.br/#/conta'));
const env = emailPedido('enviado', PED, 'https://teste.com');
confere('enviado: rastreio e link de acompanhar', env.assunto.includes('#1042') && env.html.includes('BR123456789BR') && env.html.includes('melhorrastreio.com.br/rastreio/BR123456789BR') && env.texto.includes('https://teste.com/#/conta'));
const ent = emailPedido('entregue', PED, 'https://teste.com');
confere('entregue: número do pedido no assunto e no texto', ent.assunto === 'Pedido #1042 entregue · Benni Cafés' && ent.texto.includes('pedido #1042 foi entregue') && ent.html.includes('<b>#1042</b>') && ent.html.includes('&lt;Amarelas&gt;'));
const marcados = [];
const sbFalso = (fila) => ({ rpc: async (nome, args) => nome === 'emails_pegar' ? { data: fila, error: null } : (marcados.push(args), { data: null, error: null }) });
let chamadasResend = 0;
const resendOk = async () => { chamadasResend++; return { ok: true, status: 200, json: async () => ({}) }; };
confere('sem chave do Resend: não mexe na fila', (await drenarEmails(sbFalso([{ id: 1, tipo: 'confirmado', para: 'a@b.com', pedido: PED }]), { chave: '' }, resendOk)).pulado && chamadasResend === 0 && marcados.length === 0);
const r1 = await drenarEmails(sbFalso([{ id: 1, tipo: 'confirmado', para: 'a@b.com', pedido: PED }, { id: 2, tipo: 'enviado', para: 'a@b.com', pedido: PED }]), { chave: 'k', remetente: 'r' }, resendOk);
confere('manda cada e-mail e marca como enviado', r1.enviados === 2 && marcados.map(m => m.p_id + ':' + m.p_erro).join(',') === '1:,2:');
marcados.length = 0;
const r2 = await drenarEmails(sbFalso([{ id: 3, tipo: 'enviado', para: 'a@b.com', pedido: PED }]), { chave: 'k', remetente: 'r' }, async () => ({ ok: false, status: 500, json: async () => ({}) }));
confere('falha fica marcada com o motivo (volta para a fila)', r2.falhas === 1 && marcados[0].p_id === 3 && /Não conseguimos/.test(marcados[0].p_erro));

console.log('CEP de origem da cotação:');
confere('vale o CEP da loja preenchido no painel (o mesmo da etiqueta)', cepOrigemDe({ remetente: { cep: '08771910' } }, '13560000') === '08771910');
confere('sem a loja preenchida: o CEP de reserva do servidor', cepOrigemDe({ remetente: {} }, '13560000') === '13560000' && cepOrigemDe({}, '13560000') === '13560000');
confere('CEP do painel incompleto não vale', cepOrigemDe({ remetente: { cep: '0877' } }, '13560000') === '13560000');

console.log(`\n${ok} ok · ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
