// Ações do painel sobre etiquetas do Melhor Envio (Edge Function "envios").
// JavaScript puro: Melhor Envio e banco entram por parâmetro, para os testes do
// Node (supabase/testes/testa-acoes.mjs).
//   deps.me(metodo, caminho, corpo) → { ok, status, dados, erro }   (meChamar já configurado)
//   deps.db: dados(ids), registrar({...}), aplicar(meId, status, rastreio, url, origem, bruto), credito(meIds, credito)
//   deps.cfg: { remetente, ambiente }
// Cada pedido volta com { pedido, ok, ... } ou { pedido, ok: false, erro }: um com
// problema não derruba os outros.
import { corpoCarrinho, lerEnvioME, meBase, montarProdutos, volumesDoServico } from './envio.mjs';

const soDig = (t) => String(t ?? '').replace(/\D/g, '');
const remetentePronto = (r) => !!(r && soDig(r.cep).length === 8 && [11, 14].includes(soDig(r.documento).length) && r.rua && r.cidade);
const SEM_LOJA = 'Preencha os dados da loja (quem envia) no painel › Envios antes de gerar etiquetas.';
const ROTULO = { carrinho: 'no carrinho, ainda não paga', paga: 'paga', gerada: 'gerada', postada: 'já postada', entregue: 'já entregue', nao_entregue: 'não entregue' };

async function lerPedidos(ids, deps) {
  const lista = await deps.db.dados(ids);
  const porId = new Map(lista.map((p) => [Number(p.id), p]));
  return ids.map((id) => ({ id: Number(id), p: porId.get(Number(id)) || null }));
}

// ---------------------------------------------------------------- gerar (carrinho)
export async function gerarEtiquetas(ids, deps, { servicoId } = {}) {
  ids = [...new Set(ids.map(Number))];
  const rem = deps.cfg.remetente;
  if (!remetentePronto(rem)) return ids.map((id) => ({ pedido: Number(id), ok: false, erro: SEM_LOJA }));
  const saida = [];
  for (const { id, p } of await lerPedidos(ids, deps)) {
    if (!p) { saida.push({ pedido: id, ok: false, erro: `Pedido #${id} não encontrado.` }); continue; }
    if (p.envio) { saida.push({ pedido: id, ok: true, envio: p.envio, ja_existia: true }); continue; }
    if (!['pago', 'moendo'].includes(p.status)) { saida.push({ pedido: id, ok: false, erro: `Pedido #${id} está "${p.status}": etiqueta só para pedido pago ou em preparo.` }); continue; }
    const ent = p.entrega || {};
    // 16/12: "Frete a combinar" não sai antes de combinar (o cliente escolhe e paga o frete pelo link do pedido)
    if (ent.servico?.a_combinar && !servicoId) {
      saida.push({ pedido: id, ok: false, codigo: 'a_combinar', erro: `O frete do pedido #${id} ainda está a combinar com o cliente. Ele escolhe e paga pelo link do pedido; se já combinaram outra coisa, escolha a transportadora aqui.` });
      continue;
    }
    const serv = Number(servicoId || ent.servico?.id);
    if (!Number.isInteger(serv) || serv <= 0) {
      const emMaos = ent.servico?.em_maos || ent.servico?.id === 'gratis';
      saida.push({ pedido: id, ok: false, codigo: 'sem_servico', erro: emMaos
        ? `O pedido #${id} é de frete grátis, para entregar em mãos. Se quiser mandar pelos Correios mesmo assim, escolha a transportadora.`
        : `O frete do pedido #${id} foi calculado pela tabela da loja, sem transportadora. Escolha a transportadora para gerar a etiqueta.` });
      continue;
    }
    const opcoes = ent.servico?.opcoes || {};
    const cot = await deps.me('POST', '/api/v2/me/shipment/calculate', {
      from: { postal_code: soDig(rem.cep) }, to: { postal_code: soDig(ent.cep) },
      products: montarProdutos(p.itens, p.embalagens || {}),
      options: { receipt: !!opcoes.aviso, own_hand: !!opcoes.mao_propria },
    });
    if (!cot.ok) { saida.push({ pedido: id, ok: false, erro: cot.erro }); continue; }
    const volumes = volumesDoServico(cot.dados, serv);
    const s = (Array.isArray(cot.dados) ? cot.dados : []).find((x) => Number(x.id) === serv);
    const nomeServ = s ? [s.company?.name, s.name].filter(Boolean).join(' ') : (ent.servico?.nome || '');
    if (!volumes) {
      saida.push({ pedido: id, ok: false, codigo: 'sem_servico', erro: `A transportadora escolhida (${nomeServ || serv}) não atende mais o CEP do pedido #${id}. Escolha outra para gerar a etiqueta.` });
      continue;
    }
    const cart = await deps.me('POST', '/api/v2/me/cart', corpoCarrinho({
      pedido: { id, cliente: p.cliente, entrega: ent }, itens: p.itens, remetente: rem, servicoId: serv, opcoes, volumes,
    }));
    if (!cart.ok || !cart.dados?.id) { saida.push({ pedido: id, ok: false, erro: cart.erro || 'O Melhor Envio não devolveu a etiqueta.' }); continue; }
    // a etiqueta já existe no Melhor Envio; se o banco não a aceitar, ela sai de lá para não sobrar paga à toa
    const apagaNovo = () => deps.me('DELETE', `/api/v2/me/cart/${cart.dados.id}`);
    let envio;
    try {
      envio = await deps.db.registrar({
        pedido: id, meId: cart.dados.id, protocolo: cart.dados.protocol || '', servicoId: serv,
        servicoNome: nomeServ, preco: Number(cart.dados.price ?? s?.custom_price ?? s?.price ?? 0),
      });
    } catch (e) {
      await apagaNovo();
      saida.push({ pedido: id, ok: false, erro: `Pedido #${id}: a etiqueta não foi gravada (${e.message}). Tente de novo.` });
      continue;
    }
    // duas abas ou clique repetido: vale a que já estava gravada, a nova sai do carrinho
    if (envio?.ja_existia && envio.me_id !== cart.dados.id) await apagaNovo();
    saida.push({ pedido: id, ok: true, envio });
  }
  return saida;
}

// ---------------------------------------------------------------- imprimir
// Gera as pagas (assíncrono no Melhor Envio) e devolve UM link com todas.
// Link público: abre sem login no Melhor Envio (endereço difícil de adivinhar).
export async function imprimirEtiquetas(ids, deps) {
  const avisos = [], imprimir = [], gerar = [];
  for (const { id, p } of await lerPedidos(ids, deps)) {
    const e = p?.envio;
    if (!p) avisos.push(`Pedido #${id} não encontrado.`);
    else if (!e) avisos.push(`Pedido #${id}: ainda não tem etiqueta.`);
    else if (e.status === 'carrinho') avisos.push(`Pedido #${id}: a etiqueta ainda não foi paga.`);
    else if (['paga', 'gerada', 'postada'].includes(e.status)) { imprimir.push(e.me_id); if (e.status === 'paga') gerar.push(e.me_id); }
    else avisos.push(`Pedido #${id}: etiqueta ${ROTULO[e.status] || e.status}.`);
  }
  if (!imprimir.length) return { erro: 'Nenhuma etiqueta pronta para imprimir. ' + avisos.join(' '), avisos };
  if (gerar.length) {
    const g = await deps.me('POST', '/api/v2/me/shipment/generate', { orders: gerar });
    if (!g.ok) return { erro: g.erro, avisos };
    for (const meId of gerar) {
      if (g.dados?.[meId]?.status) await deps.db.aplicar(meId, 'gerada', '', '', 'painel', g.dados[meId]);
      else avisos.push(`Etiqueta ${meId}: ${g.dados?.[meId]?.message || 'o Melhor Envio não confirmou a geração'}.`);
    }
  }
  const pr = await deps.me('POST', '/api/v2/me/shipment/print', { mode: 'public', orders: imprimir });
  if (!pr.ok || !pr.dados?.url) return { erro: pr.erro || 'O Melhor Envio não devolveu o link de impressão.', avisos };
  return { url: pr.dados.url, avisos };
}

// ---------------------------------------------------------------- cancelar
export async function cancelarEtiquetas(ids, deps) {
  const saida = [];
  for (const { id, p } of await lerPedidos(ids, deps)) {
    const e = p?.envio;
    if (!e) { saida.push({ pedido: id, ok: false, erro: `Pedido #${id}: não há etiqueta para cancelar.` }); continue; }
    if (e.status === 'carrinho') {
      const d = await deps.me('DELETE', `/api/v2/me/cart/${e.me_id}`);
      if (!d.ok) { saida.push({ pedido: id, ok: false, erro: d.erro }); continue; }
      await deps.db.aplicar(e.me_id, 'cancelada', '', '', 'painel', { removida_do_carrinho: true });
      saida.push({ pedido: id, ok: true, estorno: false });
      continue;
    }
    if (!['paga', 'gerada'].includes(e.status)) { saida.push({ pedido: id, ok: false, erro: `Pedido #${id}: a etiqueta está ${ROTULO[e.status] || e.status} e não pode mais ser cancelada.` }); continue; }
    const pode = await deps.me('POST', '/api/v2/me/shipment/cancellable', { orders: [e.me_id] });
    if (!pode.ok) { saida.push({ pedido: id, ok: false, erro: pode.erro }); continue; }
    const info = pode.dados?.[e.me_id] || {};
    // sem motivo, mostra a resposta crua: é o que permite saber por que recusou (visto no sandbox 03/12, #1002)
    const motivo = info.uncancellable_reason || info.reason || info.message || (info.cancellable === undefined ? 'resposta inesperada: ' + JSON.stringify(pode.dados).slice(0, 300) : '');
    if (!info.cancellable) {
      // o painel pode estar atrasado (o cron confere a cada 30 min): pergunta a situação e se atualiza
      const t = await deps.me('POST', '/api/v2/me/shipment/tracking', { orders: [e.me_id] });
      const bruto = t.ok ? t.dados?.[e.me_id] : null;
      const d = bruto ? lerEnvioME({ ...bruto, id: e.me_id }) : {};
      if (d.status && (ORDEM[d.status] || 0) > (ORDEM[e.status] || 0)) {
        await deps.db.aplicar(e.me_id, d.status, d.rastreio, d.rastreioUrl, 'painel', bruto);
        saida.push({ pedido: id, ok: false, erro: `A etiqueta do pedido #${id} está ${ROTULO[d.status] || d.status} no Melhor Envio, por isso não dá mais para cancelar. O painel foi atualizado.` });
        continue;
      }
    }
    if (!info.cancellable) { saida.push({ pedido: id, ok: false, erro: `O Melhor Envio não deixa cancelar a etiqueta do pedido #${id}${motivo ? ': ' + motivo : '.'}` }); continue; }
    const c = await deps.me('POST', '/api/v2/me/shipment/cancel', { order: { id: e.me_id, reason_id: '2', description: 'Cancelado pelo painel da loja' } });
    if (!c.ok || !c.dados?.[e.me_id]?.canceled) { saida.push({ pedido: id, ok: false, erro: c.erro || 'O Melhor Envio não confirmou o cancelamento.' }); continue; }
    // o Melhor Envio confirma depois ("pending"); o dinheiro volta à carteira em até 12 h
    await deps.db.aplicar(e.me_id, 'cancelada', '', '', 'painel', c.dados[e.me_id]);
    saida.push({ pedido: id, ok: true, estorno: true });
  }
  return saida;
}

// ---------------------------------------------------------------- pagar
// Com saldo na carteira: paga na hora. Sem saldo: um Pix de crédito com o que
// falta (o painel mostra o QR e chama conferirPagamento até o crédito cair).
const centavosCima = (v) => Math.ceil(Math.round(v * 1000) / 10) / 100;

// Resposta do POST /me/balance (Vindi): o QR vem em payment.response, JSON em texto (visto no sandbox 03/12).
export function lerPixCredito(dados, valor) {
  let resp = {};
  try { resp = JSON.parse(dados?.payment?.response || '{}'); } catch { resp = {}; }
  const t = resp?.data_response?.transaction || {}, pg = t.payment || {};
  if (!pg.qrcode_original_path) return null;
  return {
    id: dados.payment.id || '', valor: Number(dados.payment.value ?? valor),
    copia_cola: pg.qrcode_original_path, qr_url: pg.qrcode_path || dados.payment.link || '', link: pg.url_payment || '',
    expira: t.max_days_to_keep_waiting_payment || new Date(Date.now() + 864e5).toISOString(),
  };
}

async function noCarrinho(ids, deps) {
  const lista = await lerPedidos(ids, deps);
  const envios = lista.filter((x) => x.p && x.p.status !== 'cancelado').map((x) => x.p.envio).filter(Boolean);
  return { carrinho: envios.filter((e) => e.status === 'carrinho'), jaPagas: envios.filter((e) => ['paga', 'gerada', 'postada', 'entregue'].includes(e.status)) };
}

async function pagarComSaldo(carrinho, deps) {
  const ids = carrinho.map((e) => e.me_id);
  const ck = await deps.me('POST', '/api/v2/me/shipment/checkout', { orders: ids });
  if (!ck.ok) return { pago: false, erro: ck.erro };
  // 204 vazio = já estavam pagas (sandbox 03/12): também conta como pago
  for (const id of ids) await deps.db.aplicar(id, 'paga', '', '', 'painel', ck.dados?.purchase ? { purchase: ck.dados.purchase.protocol } : { checkout: 'vazio' });
  return { pago: true };
}

export async function pagarEtiquetas(ids, deps) {
  const { carrinho, jaPagas } = await noCarrinho(ids, deps);
  if (!carrinho.length) return jaPagas.length ? { pago: true } : { pago: false, erro: 'Nenhuma etiqueta no carrinho para pagar. Gere a etiqueta primeiro.' };
  const soma = carrinho.reduce((s, e) => s + Number(e.preco || 0), 0);
  const sd = await saldo(deps);
  if (!sd.ok) return { pago: false, erro: sd.erro };
  let recusa = '';
  if (sd.saldo + 0.004 >= soma) {
    const r = await pagarComSaldo(carrinho, deps);
    if (r.pago || !/Saldo insuficiente/.test(r.erro || '')) return r;
    recusa = r.erro + ' ';
  }
  const falta = centavosCima(soma - sd.saldo);
  if (falta < 0.01) return { pago: false, erro: recusa + 'A carteira mostra ' + sd.saldo.toFixed(2).replace('.', ',') + ' para ' + soma.toFixed(2).replace('.', ',') + ' em etiquetas (o preço pode ter mudado ou há saldo reservado). Confira no site do Melhor Envio.' };
  const guardado = carrinho.map((e) => e.credito).find((c) => c && Math.abs(Number(c.valor) - falta) < 0.005 && new Date(c.expira) > new Date());
  if (guardado) return { pago: false, pix: guardado, falta, saldo: sd.saldo };
  const b = await deps.me('POST', '/api/v2/me/balance', { gateway: 'yapay-transparente', value: falta.toFixed(2), slug: 'pix' });
  if (!b.ok) return { pago: false, erro: b.erro };
  const pix = lerPixCredito(b.dados, falta);
  if (!pix) return { pago: false, erro: 'O Melhor Envio não devolveu o Pix de crédito. Coloque crédito pelo site do Melhor Envio ou tente de novo.' };
  await deps.db.credito(carrinho.map((e) => e.me_id), pix);
  return { pago: false, pix, falta, saldo: sd.saldo };
}

export async function conferirPagamento(ids, deps) {
  const { carrinho, jaPagas } = await noCarrinho(ids, deps);
  if (!carrinho.length) return { pago: jaPagas.length > 0 };
  const soma = carrinho.reduce((s, e) => s + Number(e.preco || 0), 0);
  const sd = await saldo(deps);
  if (!sd.ok) return { pago: false, erro: sd.erro };
  if (sd.saldo + 0.004 < soma) return { pago: false, saldo: sd.saldo, falta: centavosCima(soma - sd.saldo) };
  return pagarComSaldo(carrinho, deps);
}

// ---------------------------------------------------------------- consultas
export async function agencias(empresa, deps) {
  const r = deps.cfg.remetente || {};
  const q = new URLSearchParams({ company: String(empresa || ''), state: r.uf || '', city: r.cidade || '' });
  const a = await deps.me('GET', `/api/v2/me/shipment/agencies?${q}`);
  if (!a.ok) return { ok: false, erro: a.erro };
  return {
    ok: true,
    lista: (Array.isArray(a.dados) ? a.dados : []).map((x) => ({
      id: x.id, nome: x.name,
      endereco: [x.address?.address, x.address?.number, x.address?.district].filter(Boolean).join(', '),
      cidade: x.address?.city?.city || '',
    })),
  };
}

export async function servicos(deps) {
  const c = await deps.me('GET', '/api/v2/me/shipment/companies');
  if (!c.ok) return { ok: false, erro: c.erro };
  return { ok: true, lista: (Array.isArray(c.dados) ? c.dados : []).flatMap((e) => (e.services || []).map((s) => ({ id: s.id, nome: s.name, empresa: e.name, empresa_id: e.id }))) };
}

export async function saldo(deps) {
  const b = await deps.me('GET', '/api/v2/me/balance');
  if (!b.ok) return { ok: false, erro: b.erro };
  return { ok: true, saldo: Number(b.dados?.balance) || 0, reservado: Number(b.dados?.reserved) || 0 };
}

export const linkCarrinho = (ambiente) => `${meBase(ambiente)}/carrinho`;

// ---------------------------------------------------------------- rodada do cron
// mesma ordem de privado.envio_ordem: finais (não entregue, cancelada, expirada) valem 9
const ORDEM = { carrinho: 1, paga: 2, gerada: 3, postada: 4, entregue: 5, nao_entregue: 9, cancelada: 9, expirada: 9 };
// deps.db.paraConferir() → [{ me_id, status, rastreio }] (já marcados como conferidos no banco)
export async function atualizarEnvios(deps) {
  const lista = await deps.db.paraConferir();
  let mudaram = 0;
  const erros = [];
  for (let i = 0; i < lista.length; i += 50) {
    const lote = lista.slice(i, i + 50);
    const t = await deps.me('POST', '/api/v2/me/shipment/tracking', { orders: lote.map((e) => e.me_id) });
    if (!t.ok) { erros.push(t.erro); continue; }
    for (const e of lote) {
      const info = t.dados?.[e.me_id];
      if (!info) continue;
      const d = lerEnvioME({ ...info, id: e.me_id });
      if (!d.status) continue;
      const rastreioNovo = d.rastreio && d.rastreio.toUpperCase() !== String(e.rastreio || '').toUpperCase();
      const avanca = (ORDEM[d.status] || 0) > (ORDEM[e.status] || 0) || (e.status === 'nao_entregue' && d.status === 'entregue');
      if (!avanca && !rastreioNovo) continue;
      await deps.db.aplicar(e.me_id, d.status, d.rastreio, d.rastreioUrl, 'cron', info);
      mudaram++;
    }
  }
  return { conferidos: lista.length, mudaram, erros };
}

// ---------------------------------------------------------------- escolher transportadora
// Pedido cotado pela tabela da loja (sem transportadora): cota agora e devolve só as que
// atendem o CEP, entre as ligadas na tela Envios (cfg.servicos vazio = todas).
export async function opcoesDoPedido(id, deps) {
  const rem = deps.cfg.remetente;
  if (!remetentePronto(rem)) return { ok: false, erro: SEM_LOJA };
  const [{ p }] = await lerPedidos([id], deps);
  if (!p) return { ok: false, erro: `Pedido #${id} não encontrado.` };
  const ent = p.entrega || {}, opcoes = ent.servico?.opcoes || {};
  const cot = await deps.me('POST', '/api/v2/me/shipment/calculate', {
    from: { postal_code: soDig(rem.cep) }, to: { postal_code: soDig(ent.cep) },
    products: montarProdutos(p.itens, p.embalagens || {}),
    options: { receipt: !!opcoes.aviso, own_hand: !!opcoes.mao_propria },
  });
  if (!cot.ok) return { ok: false, erro: cot.erro };
  const ligadas = (deps.cfg.servicos || []).map(Number);
  const todas = (Array.isArray(cot.dados) ? cot.dados : []).filter((s) => !ligadas.length || ligadas.includes(Number(s.id)));
  const lista = todas.filter((s) => !s.error && Number(s.custom_price ?? s.price) > 0).map((s) => ({
    id: Number(s.id), nome: s.name, empresa: s.company?.name || '', preco: Number(s.custom_price ?? s.price), prazo: Number(s.custom_delivery_time ?? s.delivery_time) || null,
  })).sort((a, b) => a.preco - b.preco);
  if (!lista.length) {
    const motivos = [...new Set(todas.map((s) => s.error).filter(Boolean))].join(' ');
    return { ok: false, erro: `Nenhuma transportadora atende o CEP do pedido #${id}.${motivos ? ' Melhor Envio: ' + motivos : ''}` };
  }
  return { ok: true, lista };
}

// ---------------------------------------------------------------- atualizar pelo painel
// Ao abrir Pedidos (e a cada 2 min com a tela aberta) o painel pergunta a situação das etiquetas
// em andamento, sem esperar o cron. Mesma regra do cron: só grava o que avança ou rastreio novo.
const EM_ANDAMENTO = ['carrinho', 'paga', 'gerada', 'postada', 'nao_entregue'];
export async function atualizarPedidos(ids, deps) {
  const lista = (await lerPedidos(ids, deps)).map((x) => x.p?.envio)
    .filter((e) => e && e.me_id && EM_ANDAMENTO.includes(e.status))
    .map((e) => ({ me_id: e.me_id, status: e.status, rastreio: e.rastreio || '' }));
  if (!lista.length) return { conferidos: 0, mudaram: 0, erros: [] };
  return atualizarEnvios({ ...deps, db: { ...deps.db, paraConferir: async () => lista } });
}
