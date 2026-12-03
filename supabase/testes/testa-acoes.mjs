// Testa as ações do painel sobre etiquetas (supabase/functions/_shared/envio-acoes.mjs)
// com Melhor Envio e banco simulados. Uso: cd supabase/testes && npm test
import { agencias, cancelarEtiquetas, conferirPagamento, gerarEtiquetas, pagarEtiquetas, imprimirEtiquetas, linkCarrinho, saldo, servicos } from '../functions/_shared/envio-acoes.mjs';

let ok = 0, falhas = 0;
const confere = (n, c, info) => { if (c) { ok++; console.log('  ✓', n); } else { falhas++; console.log('  ✗', n, info !== undefined ? '→ ' + JSON.stringify(info).slice(0, 400) : ''); } };

const REM = { nome: 'Gerson', documento: '11144477735', telefone: '11900000000', email: 'g@b.com', rua: 'Estrada do Itapeti', numero: '100', complemento: '', bairro: 'Itapeti', cidade: 'Mogi das Cruzes', uf: 'SP', cep: '08771910' };
const EMB = { 250: { peso: 0.3, altura: 7, largura: 13, comprimento: 20 } };
const ped = (id, extra = {}) => ({
  id, status: 'moendo', total: 70, frete: 16.99,
  cliente: { nome: 'Bia Souza', email: 'bia@x.com', cpf: '52998224725', telefone: '' },
  entrega: { cep: '01310-100', rua: 'Av. Paulista', numero: '1000', bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'SP', servico: { id: '3', nome: '.Package', empresa: 'Jadlog', opcoes: { aviso: false, mao_propria: false } } },
  itens: [{ cafe_id: 'n4', nome: 'Nº 4', perfil: 'frutados', qtd: 1, peso: 250, moagem: 'Moído', preco_unit: 53.33 }],
  envio: null, embalagens: EMB, ...extra,
});
const COT = [{ id: 3, name: '.Package', company: { name: 'Jadlog' }, price: '16.99', packages: [{ dimensions: { height: 7, width: 13, length: 20 }, weight: '0.30' }] }, { id: 1, name: 'PAC', error: 'não atende' }];

// Melhor Envio falso: responde por "MÉTODO caminho" e guarda as chamadas
function meFalso(rotas) {
  const chamadas = [];
  const me = async (met, cam, corpo) => {
    chamadas.push({ met, cam, corpo });
    const chave = Object.keys(rotas).find((k) => `${met} ${cam}`.startsWith(k));
    if (!chave) return { ok: false, status: 404, dados: null, erro: 'rota não simulada: ' + met + ' ' + cam };
    const r = typeof rotas[chave] === 'function' ? rotas[chave](corpo, cam) : rotas[chave];
    return r.ok === false ? r : { ok: true, status: 200, dados: r };
  };
  return { me, chamadas };
}
function bancoFalso(pedidos) {
  const reg = [], apl = [];
  return {
    reg, apl,
    dados: async (ids) => pedidos.filter((p) => ids.includes(p.id)),
    registrar: async (r) => { reg.push(r); return { me_id: r.meId, status: 'carrinho', preco: r.preco, servico_nome: r.servicoNome, ja_existia: false }; },
    aplicar: async (meId, status) => { apl.push({ meId, status }); return { me_id: meId, status }; },
    credito: async () => {},
  };
}

console.log('Ações do painel (etiquetas):');
{
  const db = bancoFalso([ped(1001), ped(1002, { cliente: { nome: 'Sem CPF', cpf: '', email: '' } })]);
  const { me, chamadas } = meFalso({
    'POST /api/v2/me/shipment/calculate': COT,
    'POST /api/v2/me/cart': (c) => (c.to.document ? { id: 'uuid-1001', protocol: 'ORD-1', price: 16.99 } : { ok: false, status: 422, dados: {}, erro: 'Falta ou está errado: CPF do cliente.' }),
  });
  const r = await gerarEtiquetas([1001, 1002], { me, db, cfg: { remetente: REM } });
  const a = r.find((x) => x.pedido === 1001), b = r.find((x) => x.pedido === 1002);
  confere('gerar 2 pedidos: um vai para o carrinho, o outro volta com o motivo', a.ok && a.envio.me_id === 'uuid-1001' && !b.ok && b.erro.includes('CPF do cliente'), r);
  const cot = chamadas.find((c) => c.cam.endsWith('/calculate'));
  confere('recota do CEP da loja ao do cliente com os pacotes do pedido', cot.corpo.from.postal_code === '08771910' && cot.corpo.to.postal_code === '01310100' && cot.corpo.products[0].weight === 0.3, cot.corpo);
  const cart = chamadas.find((c) => c.cam === '/api/v2/me/cart');
  confere('carrinho com o serviço do cliente, volumes da cotação e declaração de conteúdo', cart.corpo.service === 3 && cart.corpo.volumes[0].height === 7 && cart.corpo.options.non_commercial === true && cart.corpo.to.phone === '11900000000', cart.corpo);
  confere('registra no banco com protocolo, serviço e preço do carrinho', db.reg.length === 1 && db.reg[0].pedido === 1001 && db.reg[0].meId === 'uuid-1001' && db.reg[0].protocolo === 'ORD-1' && db.reg[0].preco === 16.99 && db.reg[0].servicoNome === 'Jadlog .Package', db.reg);
}
{
  const db = bancoFalso([ped(1003, { envio: { me_id: 'uuid-velha', status: 'carrinho', preco: 15 } })]);
  const { me, chamadas } = meFalso({});
  const r = await gerarEtiquetas([1003], { me, db, cfg: { remetente: REM } });
  confere('pedido que já tem etiqueta: devolve a existente sem chamar o Melhor Envio', r[0].ok && r[0].envio.me_id === 'uuid-velha' && chamadas.length === 0, r);
}
{
  const db = bancoFalso([ped(1004, { status: 'aguardando' }), ped(1005, { entrega: { ...ped(1).entrega, servico: { id: 'tabela', nome: 'Entrega padrão' } } }), ped(1006, { entrega: { ...ped(1).entrega, servico: { id: '1', nome: 'PAC' } } })]);
  const { me } = meFalso({ 'POST /api/v2/me/shipment/calculate': COT, 'POST /api/v2/me/cart': { id: 'uuid-1005', protocol: 'ORD-5', price: 16.99 } });
  const r = await gerarEtiquetas([1004, 1005, 1006, 1999], { me, db, cfg: { remetente: REM } });
  const por = (id) => r.find((x) => x.pedido === id);
  confere('pedido não pago não gera', !por(1004).ok && /pago/.test(por(1004).erro), por(1004));
  confere('frete pela tabela pede para escolher a transportadora', !por(1005).ok && por(1005).codigo === 'sem_servico', por(1005));
  confere('transportadora que não atende mais o CEP: motivo claro', !por(1006).ok && /não atende mais/.test(por(1006).erro), por(1006));
  confere('pedido que não existe volta com erro', !por(1999).ok && /não encontrado/.test(por(1999).erro), por(1999));
  const r2 = await gerarEtiquetas([1005], { me, db, cfg: { remetente: REM } }, { servicoId: 3 });
  confere('frete pela tabela com transportadora escolhida no painel: gera', r2[0].ok && r2[0].envio.me_id === 'uuid-1005', r2);
}
{
  const db = bancoFalso([ped(1007)]);
  const { me, chamadas } = meFalso({});
  const r = await gerarEtiquetas([1007], { me, db, cfg: { remetente: {} } });
  confere('sem os dados da loja em Envios: avisa e não chama o Melhor Envio', !r[0].ok && /Envios/.test(r[0].erro) && chamadas.length === 0, r);
}
{
  const db = bancoFalso([ped(1010, { envio: { me_id: 'u-paga', status: 'paga' } }), ped(1011, { envio: { me_id: 'u-gerada', status: 'gerada' } }), ped(1012, { envio: { me_id: 'u-carr', status: 'carrinho' } }), ped(1013)]);
  const { me, chamadas } = meFalso({
    'POST /api/v2/me/shipment/generate': (c) => Object.fromEntries(c.orders.map((o) => [o, { status: true, message: 'Envio encaminhado para geração' }])),
    'POST /api/v2/me/shipment/print': { url: 'https://me/portal/imprimir/x' },
  });
  const r = await imprimirEtiquetas([1010, 1011, 1012, 1013], { me, db, cfg: { remetente: REM } });
  const gen = chamadas.find((c) => c.cam.endsWith('/generate')), pr = chamadas.find((c) => c.cam.endsWith('/print'));
  confere('imprimir: gera só a paga e imprime paga + gerada num link só', gen.corpo.orders.join() === 'u-paga' && pr.corpo.orders.join() === 'u-paga,u-gerada' && pr.corpo.mode === 'public' && r.url === 'https://me/portal/imprimir/x', { gen: gen.corpo, pr: pr.corpo, r });
  confere('a gerada vira "gerada" no banco', db.apl.some((x) => x.meId === 'u-paga' && x.status === 'gerada'), db.apl);
  confere('os que não dá para imprimir viram aviso com o motivo', r.avisos.length === 2 && r.avisos.some((t) => t.includes('#1012') && /pag/.test(t)) && r.avisos.some((t) => t.includes('#1013')), r.avisos);
  const nada = await imprimirEtiquetas([1012], { me, db, cfg: { remetente: REM } });
  confere('nada para imprimir: erro, sem link', !nada.url && /Nenhuma etiqueta/.test(nada.erro), nada);
}
{
  const db = bancoFalso([ped(1020, { envio: { me_id: 'u-carr', status: 'carrinho' } }), ped(1021, { envio: { me_id: 'u-paga', status: 'paga' } }), ped(1022, { envio: { me_id: 'u-post', status: 'postada' } }), ped(1023, { envio: { me_id: 'u-trav', status: 'gerada' } })]);
  const { me, chamadas } = meFalso({
    'DELETE /api/v2/me/cart/u-carr': '',
    'POST /api/v2/me/shipment/cancellable': (c) => ({ [c.orders[0]]: { cancellable: c.orders[0] !== 'u-trav', uncancellable_reason: c.orders[0] === 'u-trav' ? 'Coleta já agendada' : null } }),
    'POST /api/v2/me/shipment/cancel': (c) => ({ [c.order.id]: { canceled: true, status: 'pending' } }),
  });
  const r = await cancelarEtiquetas([1020, 1021, 1022, 1023], { me, db, cfg: {} });
  const por = (id) => r.find((x) => x.pedido === id);
  confere('etiqueta no carrinho sai com DELETE e vira cancelada', por(1020).ok && chamadas.some((c) => c.met === 'DELETE' && c.cam.endsWith('/u-carr')) && db.apl.some((x) => x.meId === 'u-carr' && x.status === 'cancelada'), por(1020));
  const canc = chamadas.find((c) => c.cam.endsWith('/shipment/cancel'));
  confere('etiqueta paga: confere se pode e cancela com o motivo 2, avisando do estorno', por(1021).ok && por(1021).estorno === true && canc.corpo.order.id === 'u-paga' && canc.corpo.order.reason_id === '2', { r: por(1021), canc: canc.corpo });
  confere('etiqueta já postada não cancela', !por(1022).ok && /postad/.test(por(1022).erro), por(1022));
  confere('Melhor Envio não deixa: mostra o motivo dele', !por(1023).ok && por(1023).erro.includes('Coleta já agendada'), por(1023));
}
{
  const { me } = meFalso({
    'GET /api/v2/me/shipment/agencies': [{ id: 29, name: 'CO MOGI 01', address: { address: 'Rua Braz Cubas', number: '201', district: 'Centro', city: { city: 'Mogi das Cruzes' } } }],
    'GET /api/v2/me/shipment/companies': [{ id: 1, name: 'Correios', services: [{ id: 1, name: 'PAC' }, { id: 2, name: 'SEDEX' }] }, { id: 2, name: 'Jadlog', services: [{ id: 3, name: '.Package' }] }],
    'GET /api/v2/me/balance': { balance: 9983.01, reserved: 0, debts: 0 },
  });
  const ag = await agencias(2, { me, cfg: { remetente: REM } });
  confere('agências perto da loja, com endereço legível', ag.ok && ag.lista[0].nome === 'CO MOGI 01' && ag.lista[0].endereco === 'Rua Braz Cubas, 201, Centro', ag);
  const sv = await servicos({ me });
  confere('transportadoras e serviços numa lista só', sv.ok && sv.lista.length === 3 && sv.lista[2].id === 3 && sv.lista[2].empresa === 'Jadlog', sv);
  const sd = await saldo({ me });
  confere('saldo da carteira', sd.ok && sd.saldo === 9983.01, sd);
  confere('link do carrinho no Melhor Envio (sandbox e produção)', linkCarrinho('sandbox') === 'https://sandbox.melhorenvio.com.br/carrinho' && linkCarrinho('producao') === 'https://melhorenvio.com.br/carrinho');
}

console.log('Pagar pelo painel (saldo ou Pix de crédito):');
// resposta real do sandbox (03/12): o QR vem dentro de payment.response, em JSON como texto
const PIX_ME = (valor) => ({ payment: { id: 'pay-1', status: 'pending', value: valor, response: JSON.stringify({ data_response: { transaction: { max_days_to_keep_waiting_payment: '2099-12-04T09:55:45', payment: { qrcode_original_path: '00020126PIXCREDITO', qrcode_path: 'https://cdn/qr.png', url_payment: 'https://yapay/pix/1' } } } }) } });
const carr = (id, meId, preco, extra = {}) => ped(id, { envio: { me_id: meId, status: 'carrinho', preco, credito: null, ...extra } });
{
  const db = bancoFalso([carr(1030, 'u-a', 18.4), carr(1031, 'u-b', 22.1)]);
  const { me, chamadas } = meFalso({ 'GET /api/v2/me/balance': { balance: 50 }, 'POST /api/v2/me/shipment/checkout': { purchase: { status: 'paid' } } });
  const r = await pagarEtiquetas([1030, 1031], { me, db, cfg: {} });
  const ck = chamadas.find((c) => c.cam.endsWith('/checkout'));
  confere('saldo 50 cobre 18,40 + 22,10: paga direto, sem Pix', r.pago === true && ck.corpo.orders.join() === 'u-a,u-b' && !chamadas.some((c) => c.cam === '/api/v2/me/balance' && c.met === 'POST'), r);
  confere('as duas viram "paga" no banco', db.apl.filter((x) => x.status === 'paga').length === 2, db.apl);
}
{
  const db = bancoFalso([carr(1032, 'u-c', 18.4)]);
  let credGravado = null; db.credito = async (ids, c) => { credGravado = { ids, c }; };
  const { me, chamadas } = meFalso({ 'GET /api/v2/me/balance': { balance: 10 }, 'POST /api/v2/me/balance': (c) => PIX_ME(Number(c.value)) });
  const r = await pagarEtiquetas([1032], { me, db, cfg: {} });
  const pb = chamadas.find((c) => c.met === 'POST' && c.cam === '/api/v2/me/balance');
  confere('saldo 10 e etiqueta 18,40: Pix de 8,40 pela Vindi (yapay-transparente)', r.pago === false && pb.corpo.value === '8.40' && pb.corpo.slug === 'pix' && pb.corpo.gateway === 'yapay-transparente', { r, pb: pb?.corpo });
  confere('o Pix volta com copia e cola, imagem, link e validade', r.pix.copia_cola === '00020126PIXCREDITO' && r.pix.qr_url === 'https://cdn/qr.png' && r.pix.link === 'https://yapay/pix/1' && r.pix.valor === 8.4 && r.pix.expira.startsWith('2099'), r.pix);
  confere('o Pix pendente fica guardado na etiqueta', credGravado && credGravado.ids.join() === 'u-c' && credGravado.c.copia_cola === '00020126PIXCREDITO', credGravado);
  confere('não tentou pagar sem saldo', !chamadas.some((c) => c.cam.endsWith('/checkout')));
}
{
  const guardado = { valor: 8.4, copia_cola: 'PIXANTIGO', qr_url: 'q', link: 'l', expira: '2099-01-01T00:00:00' };
  const db = bancoFalso([carr(1033, 'u-d', 18.4, { credito: guardado })]);
  const { me, chamadas } = meFalso({ 'GET /api/v2/me/balance': { balance: 10 }, 'POST /api/v2/me/balance': PIX_ME(8.4) });
  const r = await pagarEtiquetas([1033], { me, db, cfg: {} });
  confere('voltou ao painel com o Pix ainda válido: reaproveita, não gera outro', r.pago === false && r.pix.copia_cola === 'PIXANTIGO' && !chamadas.some((c) => c.met === 'POST' && c.cam === '/api/v2/me/balance'), r);
  const vencido = bancoFalso([carr(1034, 'u-e', 18.4, { credito: { ...guardado, expira: '2001-01-01T00:00:00' } })]);
  const m2 = meFalso({ 'GET /api/v2/me/balance': { balance: 10 }, 'POST /api/v2/me/balance': PIX_ME(8.4) });
  const r2 = await pagarEtiquetas([1034], { me: m2.me, db: vencido, cfg: {} });
  confere('Pix guardado vencido: gera um novo', r2.pix.copia_cola === '00020126PIXCREDITO', r2);
}
{
  const db = bancoFalso([carr(1035, 'u-f', 18.4)]);
  const { me, chamadas } = meFalso({ 'GET /api/v2/me/balance': { balance: 10 } });
  const r = await conferirPagamento([1035], { me, db, cfg: {} });
  confere('conferir com saldo ainda baixo: não pago e nenhum checkout', r.pago === false && !chamadas.some((c) => c.cam.endsWith('/checkout')), r);
  const m2 = meFalso({ 'GET /api/v2/me/balance': { balance: 18.4 }, 'POST /api/v2/me/shipment/checkout': '' });
  const r2 = await conferirPagamento([1035], { me: m2.me, db, cfg: {} });
  confere('conferir quando o crédito caiu: paga sozinho (204 vazio também vale)', r2.pago === true && db.apl.some((x) => x.meId === 'u-f' && x.status === 'paga'), r2);
}
{
  const db = bancoFalso([ped(1036, { envio: { me_id: 'u-g', status: 'paga' } })]);
  const { me } = meFalso({});
  const r = await pagarEtiquetas([1036], { me, db, cfg: {} });
  confere('etiqueta que já estava paga: responde pago, sem erro', r.pago === true, r);
  const sem = await pagarEtiquetas([1037], { me, db: bancoFalso([]), cfg: {} });
  confere('sem etiqueta no carrinho: erro com o motivo', sem.pago === false && /Gere a etiqueta/.test(sem.erro), sem);
}

console.log(`\n${ok} ok · ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
