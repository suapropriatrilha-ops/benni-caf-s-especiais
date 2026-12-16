// Regras da loja usadas pelas Edge Functions frete, checkout e mp-webhook.
// JavaScript puro (sem Deno.*) para rodar também nos testes do Node:
// supabase/testes/testa-loja.mjs. Configuração e fetch entram por parâmetro.
// O acesso ao Melhor Envio (endereço, cabeçalhos, pacotes) fica em envio.mjs.
import { meBase, meCab, montarProdutos } from './envio.mjs';
export { montarProdutos };

export const soDig = (t) => String(t ?? '').replace(/\D/g, '');

// ---------------------------------------------------------------- CORS
const ORIGENS = [
  'https://bennicafe.com.br', 'https://www.bennicafe.com.br',
  'https://benneh-prototipo.vercel.app',
];
export function cors(origem) {
  const ok = origem && (ORIGENS.includes(origem) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origem)
    || /^https:\/\/benneh-prototipo-[a-z0-9-]+\.vercel\.app$/.test(origem));
  return {
    'Access-Control-Allow-Origin': ok ? origem : ORIGENS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
export const resposta = (status, corpo, cab = {}) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cab, 'Content-Type': 'application/json; charset=utf-8' } });

// ---------------------------------------------------------------- FRETE
// Tabela de segurança por região (1º dígito do CEP): usada sem token do
// Melhor Envio ou quando ele não responde. Mesmos valores da tabela do site.
const TABELA = [[14.9, 3], [16.9, 4], [18.9, 4], [16.9, 4], [24.9, 6], [26.9, 7], [27.9, 8], [24.9, 6], [19.9, 5], [21.9, 5]];
export function freteTabela(cep) {
  const [valor, prazo] = TABELA[+soDig(cep)[0]] || [24.9, 7];
  return [{ id: 'tabela', nome: 'Entrega padrão', empresa: 'Correios', valor, prazo }];
}

// Resposta do Melhor Envio → opções que o site mostra. Serviço com "error"
// (não atende o CEP, passou do peso…) fica de fora.
// servicos: lista de ids do painel ([1, 2]) ou texto "1,2" (ME_SERVICOS); vazio = todos.
export function opcoesME(lista, servicos) {
  const ids = Array.isArray(servicos) ? servicos.map(String) : String(servicos || '').split(',');
  const limpos = ids.map((s) => s.trim()).filter(Boolean);
  const filtro = limpos.length ? new Set(limpos) : null;
  return (Array.isArray(lista) ? lista : [])
    .filter((s) => !s.error && (s.custom_price ?? s.price) != null)
    .filter((s) => !filtro || filtro.has(String(s.id)))
    .map((s) => ({
      id: String(s.id), nome: s.name, empresa: s.company?.name || '',
      valor: Math.round(Number(s.custom_price ?? s.price) * 100) / 100,
      prazo: Number(s.custom_delivery_time ?? s.delivery_time) || null,
    }))
    .sort((a, b) => a.valor - b.valor);
}

// Frete grátis: a opção mais barata sai de graça; as mais rápidas continuam pagas.
export function aplicaGratis(opcoes, gratis) {
  if (!gratis || !opcoes.length) return opcoes;
  return opcoes.map((o, i) => (i === 0 ? { ...o, valor: 0, valor_cheio: o.valor } : o));
}

// Opcionais que o cliente marcou, só os que a loja oferece (painel › Envios).
export function opcoesPermitidas(pedidas, oferecidas) {
  const p = pedidas || {}, o = oferecidas || {};
  return { aviso: !!(p.aviso && o.aviso), mao_propria: !!(p.mao_propria && o.mao_propria) };
}

// Configuração de envio do banco (sb com service_role). Fora do ar: nada
// oferecido e todas as transportadoras, para a loja continuar vendendo.
export async function lerConfigEnvio(sb) {
  const padrao = { remetente: {}, servicos: [], opcionais: { aviso: false, mao_propria: false } };
  try {
    const { data, error } = await sb.rpc('config_envio_servidor');
    if (error || !data) { console.error('[envio] configuração não lida:', error?.message || 'vazia'); return padrao; }
    return {
      remetente: data.remetente || {}, servicos: Array.isArray(data.servicos) ? data.servicos : [],
      opcionais: { aviso: !!data.opcionais?.aviso, mao_propria: !!data.opcionais?.mao_propria },
    };
  } catch (e) {
    console.error('[envio] configuração não lida:', e?.message || e);
    return padrao;
  }
}

// cfg: { meToken, meAmbiente ('sandbox'|'producao'), cepOrigem, contato, servicos }
// opcoes: { aviso, mao_propria } já filtradas por opcoesPermitidas.
// Devolve também a cotação crua (cotacao), de onde saem os pacotes da etiqueta.
// 08/12 (Edu): cliente com frete grátis (ficha do cliente) = o dono leva em mãos. As transportadoras
// ficam com o preço de verdade e entra, em cima, a opção "Frete grátis", que a pessoa escolhe.
// A Benni só paga a etiqueta na promoção por valor (acima de frete_gratis_acima).
export const OPCAO_EM_MAOS = { id: 'gratis', nome: 'Frete grátis', empresa: '', valor: 0, prazo: null, em_maos: true };
function gratisPorValor(orc) {
  if (!orc.gratis_cliente) return !!orc.gratis;
  return orc.frete_gratis_acima != null && Number(orc.base) >= Number(orc.frete_gratis_acima);
}
const comEmMaos = (orc, ops) => (orc.gratis_cliente ? [{ ...OPCAO_EM_MAOS }, ...ops] : ops);
// 16/12 (Edu): "Frete a combinar" sempre no fim da lista. A pessoa paga só os cafés; o pedido só
// sai depois de combinar pelo WhatsApp, e o frete escolhido é pago à parte (função frete-combinar).
export const OPCAO_COMBINAR = { id: 'combinar', nome: 'Frete a combinar', empresa: '', valor: 0, prazo: null, a_combinar: true };
const comCombinar = (r) => ({ ...r, opcoes: [...(r.opcoes || []), { ...OPCAO_COMBINAR }] });

export async function cotar(cep, orc, cfg, f = fetch, opcoes = {}) {
  return comCombinar(await cotarTransportadoras(cep, orc, cfg, f, opcoes));
}
export async function cotarTransportadoras(cep, orc, cfg, f = fetch, opcoes = {}) {
  const tabela = (aviso) => ({ opcoes: comEmMaos(orc, aplicaGratis(freteTabela(cep), gratisPorValor(orc))), estimativa: true, aviso });
  if (!cfg.meToken || soDig(cfg.cepOrigem).length !== 8) return tabela('sem_token');
  const base = meBase(cfg.meAmbiente);
  try {
    const r = await f(`${base}/api/v2/me/shipment/calculate`, {
      method: 'POST',
      headers: meCab(cfg),
      body: JSON.stringify({
        from: { postal_code: soDig(cfg.cepOrigem) }, to: { postal_code: cep },
        products: montarProdutos(orc.itens, orc.embalagens || {}),
        options: { receipt: !!opcoes.aviso, own_hand: !!opcoes.mao_propria },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Melhor Envio respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const cotacao = await r.json();
    const op = opcoesME(cotacao, cfg.servicos);
    if (!op.length) {
      if (orc.gratis_cliente) return { opcoes: comEmMaos(orc, []), estimativa: false, cotacao };
      return { opcoes: [], estimativa: false, sem_transportadora: true };   // sobra o "Frete a combinar"
    }
    return { opcoes: comEmMaos(orc, aplicaGratis(op, gratisPorValor(orc))), estimativa: false, cotacao };
  } catch (e) {
    console.error('[frete] Melhor Envio falhou, usando a tabela:', e?.message || e);
    return tabela('me_fora');
  }
}

// ---------------------------------------------------------------- MERCADO PAGO
// status_detail do Mercado Pago → o que dizer ao cliente
const MOTIVOS = {
  cc_rejected_insufficient_amount: 'O banco recusou o cartão por saldo ou limite insuficiente.',
  cc_rejected_bad_filled_security_code: 'O código de segurança (CVV) não confere. Confira o número no verso do cartão.',
  cc_rejected_bad_filled_date: 'A validade do cartão não confere.',
  cc_rejected_bad_filled_card_number: 'O número do cartão não confere.',
  cc_rejected_bad_filled_other: 'Algum dado do cartão não confere. Revise e tente de novo.',
  cc_rejected_call_for_authorize: 'O banco pediu para você autorizar esta compra. Ligue para o banco do cartão e tente de novo.',
  cc_rejected_card_disabled: 'O cartão está bloqueado ou inativo. Ligue para o banco para liberar.',
  cc_rejected_duplicated_payment: 'Você já fez um pagamento igual agora há pouco. Confira seu e-mail antes de tentar de novo.',
  cc_rejected_high_risk: 'O pagamento foi recusado pela análise de segurança do Mercado Pago. Tente outro cartão ou pague com Pix.',
  cc_rejected_max_attempts: 'Foram muitas tentativas com este cartão. Use outro cartão ou pague com Pix.',
  cc_rejected_blacklist: 'Este cartão não pode ser usado. Tente outro cartão ou pague com Pix.',
  cc_rejected_card_type_not_allowed: 'Este tipo de cartão não é aceito. Tente um cartão de crédito.',
  cc_rejected_invalid_installments: 'O cartão não aceita esse número de parcelas.',
  cc_rejected_other_reason: 'O banco recusou o cartão sem dizer o motivo. Tente outro cartão ou pague com Pix.',
  pending_contingency: 'Estamos processando o pagamento. Em até 2 dias úteis você recebe a confirmação por e-mail.',
  pending_review_manual: 'O pagamento está em análise. Em até 2 dias úteis você recebe a confirmação por e-mail.',
  // nomes da API de Orders (02/12, vistos no modo de teste)
  in_process: 'O pagamento está em análise. Em até 2 dias úteis você recebe a confirmação por e-mail.',
  rejected_by_issuer: 'O banco do cartão recusou a compra. Tente outro cartão ou pague com Pix.',
};
// O status_detail da API de Orders vem sem o prefixo "cc_rejected_" (ex. "insufficient_amount").
export const motivoMP = (detalhe) => {
  const d = String(detalhe || '');
  return MOTIVOS[d] || MOTIVOS['cc_rejected_' + d] || (d.startsWith('cc_rejected') ? MOTIVOS.cc_rejected_other_reason : 'O pagamento não foi aprovado. Tente outro cartão ou pague com Pix.');
};

// 02/12: API de Orders do Mercado Pago (POST /v1/orders), no lugar da de Payments,
// que o MP marcou como "será descontinuada". Uma order por pedido, com um pagamento só.
// Valores vão como texto com 2 casas ("115.89"); total_amount = soma dos pagamentos.
const reais = (v) => (Math.round(Number(v) * 100) / 100).toFixed(2);
// referencia/descricao: para cobrar só o frete de um pedido ("frete-<id>"); o padrão é o pedido inteiro.
export function corpoOrder({ pedido, cliente, pagamento, cartao, referencia, descricao }) {
  const [primeiro, ...resto] = String(cliente.nome).trim().split(/\s+/);
  const valor = reais(pedido.total);
  const payer = {
    email: String(cliente.email).trim().toLowerCase(), first_name: primeiro, last_name: resto.join(' ') || primeiro,
    identification: { type: 'CPF', number: soDig(cliente.cpf) },
  };
  const metodo = pagamento === 'pix'
    ? { id: 'pix', type: 'bank_transfer' }
    : {
        id: cartao.payment_method_id, type: cartao.tipo === 'debit_card' ? 'debit_card' : 'credit_card',
        token: cartao.token, installments: Math.min(Math.max(Number(cartao.installments) || 1, 1), 3),
        statement_descriptor: 'BENNI CAFES',
      };
  const pag = { amount: valor, payment_method: metodo };
  if (pagamento === 'pix') pag.expiration_time = 'PT30M';   // mínimo aceito pelo MP; o banco cancela o pedido aos 35 min
  return {
    type: 'online', processing_mode: 'automatic',
    total_amount: valor, external_reference: referencia || String(pedido.id),
    description: descricao || `Pedido #${pedido.id} · Benni Cafés`,
    payer, transactions: { payments: [pag] },
  };
}

// Order → o vocabulário que registrar_pagamento_mp entende (o mesmo da API antiga).
const STATUS_ORDER = {
  processed: 'approved', action_required: 'pending', processing: 'in_process', created: 'in_process',
  failed: 'rejected', canceled: 'cancelled', expired: 'cancelled', refunded: 'refunded', charged_back: 'charged_back',
};
export function lerOrder(o, agora = new Date()) {
  const p = o?.transactions?.payments?.[0] || {};
  const pm = p.payment_method || {};
  const status = STATUS_ORDER[o?.status] || STATUS_ORDER[p.status] || 'pending';
  const pago = Number(o?.total_paid_amount);
  return {
    mpId: String(o?.id || ''), status, statusOrder: o?.status || '',
    detalhe: p.status_detail || o?.status_detail || '',
    valor: pago > 0 ? pago : Number(o?.total_amount ?? p.amount ?? 0),
    metodo: pm.id === 'pix' ? 'pix' : (pm.id || ''),
    pedido: Number(o?.external_reference),
    frete: /^frete-\d+$/.test(String(o?.external_reference || '')) ? Number(String(o.external_reference).slice(6)) : null,
    pix: pm.id === 'pix' ? {
      copia_cola: pm.qr_code || '', qr_base64: pm.qr_code_base64 || '', link: pm.ticket_url || '',
      expira: p.date_of_expiration || pm.date_of_expiration || new Date(agora.getTime() + 30 * 60000).toISOString(),
    } : null,
  };
}

// Assinatura do aviso (x-signature: "ts=...,v1=..."). Manifesto oficial:
// "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" (partes ausentes saem).
export async function assinaturaValida(segredo, xSignature, xRequestId, dataId, toleranciaSeg = 0, agora = Date.now(), minusculas = true) {
  if (!segredo || !xSignature) return false;
  const partes = Object.fromEntries(String(xSignature).split(',').map((p) => p.split('=').map((s) => s.trim())));
  if (!partes.ts || !partes.v1) return false;
  if (toleranciaSeg) {
    const ts = Number(partes.ts) > 1e12 ? Number(partes.ts) : Number(partes.ts) * 1000;
    if (Math.abs(agora - ts) > toleranciaSeg * 1000) return false;
  }
  const id = minusculas && /^[a-z0-9]+$/i.test(String(dataId ?? '')) ? String(dataId).toLowerCase() : dataId;
  let manifesto = '';
  if (id) manifesto += `id:${id};`;
  if (xRequestId) manifesto += `request-id:${xRequestId};`;
  manifesto += `ts:${partes.ts};`;
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const assin = new Uint8Array(await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(manifesto)));
  const hex = [...assin].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hex.length !== partes.v1.length) return false;
  let dif = 0;
  for (let i = 0; i < hex.length; i++) dif |= hex.charCodeAt(i) ^ partes.v1.charCodeAt(i);
  return dif === 0;
}

// ---------------------------------------------------------------------------
// E-mail (Resend). Minha conta: código de 6 números. 01/12
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function emailCodigo(nome, codigo) {
  const ola = nome ? `Olá, ${escHtml(nome)}!` : 'Olá!';
  return {
    assunto: `${codigo} é o seu código da Benni Cafés`,
    texto: `${nome ? `Olá, ${nome}!` : 'Olá!'}\n\nSeu código para entrar em Minha conta é ${codigo}.\nEle vale por 10 minutos.\n\nSe não foi você que pediu, pode ignorar este e-mail.\n\nBenni Cafés`,
    html: `<div style="font-family:Georgia,serif;max-width:460px;margin:0 auto;padding:28px;color:#3b2a20">
<p style="font-size:17px;margin:0 0 14px">${ola}</p>
<p style="margin:0 0 18px">Seu código para entrar em <b>Minha conta</b> é:</p>
<p style="font-size:34px;letter-spacing:8px;font-weight:bold;margin:0 0 18px;font-family:monospace">${escHtml(codigo)}</p>
<p style="margin:0 0 6px;color:#6b5a4e">Ele vale por 10 minutos.</p>
<p style="margin:0 0 24px;color:#6b5a4e">Se não foi você que pediu, pode ignorar este e-mail.</p>
<p style="margin:0">Benni Cafés</p></div>`,
  };
}

// Devolve null quando mandou; senão o motivo em português.
export async function enviarEmail(cfg, para, msg, buscar = fetch) {
  try {
    const r = await buscar('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.chave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: cfg.remetente, to: [para], subject: msg.assunto, text: msg.texto, html: msg.html }),
    });
    if (r.ok) return null;
    const corpo = await r.json().catch(() => ({}));
    console.error('[conta-codigo] Resend recusou', r.status, JSON.stringify(corpo));
    if (r.status === 403 || /domain/i.test(corpo.message || '')) return 'O e-mail da loja ainda não foi confirmado no serviço de envio. Fale com a gente pelo WhatsApp.';
    if (r.status === 429) return 'Muitos e-mails saindo agora. Espere um minuto e peça de novo.';
    return 'Não conseguimos mandar o e-mail agora. Tente de novo em alguns minutos.';
  } catch (e) {
    console.error('[conta-codigo] falha de rede no Resend', e);
    return 'Não conseguimos mandar o e-mail agora. Tente de novo em alguns minutos.';
  }
}

// ---------------------------------------------------------------------------
// E-mails do pedido (fila privado.emails_fila). 01/12
const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
const moldura = (miolo) => `<div style="font-family:Georgia,serif;max-width:520px;margin:0 auto;padding:28px;color:#3b2a20">${miolo}<p style="margin:26px 0 0">Benni Cafés</p></div>`;

export function emailPedido(tipo, p, site = 'https://bennicafe.com.br') {
  const ola = p.nome ? `Olá, ${p.nome}!` : 'Olá!';
  const itens = (p.itens || []).map((i) => `${i.qtd}× ${i.nome}${i.peso ? ` ${i.peso} g` : ''}${i.moagem ? ` · ${i.moagem}` : ''}`);
  const conta = `${site}/#/conta`;
  if (tipo === 'entregue') {
    return {
      assunto: `Pedido #${p.id} entregue · Benni Cafés`,
      texto: `${ola}\n\nSeu pedido #${p.id} foi entregue. Esperamos que goste do café!\n\n${itens.join('\n')}\n\nSe algo chegou errado, responda este e-mail ou fale com a gente pelo WhatsApp informando o número do pedido.\n\nComo preparar: ${site}/#/preparo\nSeus pedidos: ${conta}\n\nBenni Cafés`,
      html: moldura(`<p style="font-size:17px;margin:0 0 14px">${escHtml(ola)}</p>
<p style="margin:0 0 16px">Seu pedido <b>#${p.id}</b> foi entregue. Esperamos que goste do café!</p>
<p style="margin:0 0 16px;color:#6b5a4e">${itens.map(escHtml).join('<br>')}</p>
<p style="margin:0 0 16px">Se algo chegou errado, responda este e-mail ou fale com a gente pelo WhatsApp informando o número do pedido.</p>
<p style="margin:0"><a href="${escHtml(site + '/#/preparo')}" style="color:#3b2a20">Como preparar</a> · <a href="${escHtml(conta)}" style="color:#3b2a20">Ver meus pedidos</a></p>`),
    };
  }
  if (tipo === 'enviado') {
    const ras = String(p.rastreio || '');
    const link = `https://www.melhorrastreio.com.br/rastreio/${encodeURIComponent(ras)}`;
    return {
      assunto: `Seu café saiu para entrega · pedido #${p.id}`,
      texto: `${ola}\n\nSeu pedido #${p.id} foi enviado.\nCódigo de rastreio: ${ras}\nAcompanhe: ${link}\n\n${itens.join('\n')}\n\nSeus pedidos: ${conta}\n\nBenni Cafés`,
      html: moldura(`<p style="font-size:17px;margin:0 0 14px">${escHtml(ola)}</p>
<p style="margin:0 0 16px">Seu pedido <b>#${p.id}</b> foi enviado.</p>
<p style="margin:0 0 6px;color:#6b5a4e">Código de rastreio</p>
<p style="font-size:22px;font-weight:bold;letter-spacing:2px;margin:0 0 16px;font-family:monospace">${escHtml(ras)}</p>
<p style="margin:0 0 20px"><a href="${escHtml(link)}" style="color:#3b2a20">Acompanhar a entrega</a></p>
<p style="margin:0;color:#6b5a4e">${itens.map(escHtml).join('<br>')}</p>
<p style="margin:20px 0 0"><a href="${escHtml(conta)}" style="color:#3b2a20">Ver meus pedidos</a></p>`),
    };
  }
  const linhas = [`Subtotal: ${brl(p.subtotal)}`, ...(Number(p.desconto) > 0 ? [`Desconto: −${brl(p.desconto)}`] : []),
    `Frete: ${Number(p.frete) > 0 ? brl(p.frete) : 'grátis'}`, `Total: ${brl(p.total)}`];
  const e = p.entrega || {};
  const end = [e.rua && `${e.rua}, ${e.numero || 's/n'}${e.complemento ? ' · ' + e.complemento : ''}`, [e.bairro, e.cidade, e.uf].filter(Boolean).join(' · '), e.cep].filter(Boolean);
  return {
    assunto: `Pedido #${p.id} confirmado · Benni Cafés`,
    texto: `${ola}\n\nRecebemos o pagamento do seu pedido #${p.id}. Agora é com a gente: torramos, moemos (se você pediu moído) e mandamos o código de rastreio quando sair.\n\n${itens.join('\n')}\n\n${linhas.join('\n')}\n\nEntrega:\n${end.join('\n')}\n\nSeus pedidos: ${conta}\n\nBenni Cafés`,
    html: moldura(`<p style="font-size:17px;margin:0 0 14px">${escHtml(ola)}</p>
<p style="margin:0 0 18px">Recebemos o pagamento do seu pedido <b>#${p.id}</b>. Agora é com a gente: preparamos seu café e mandamos o código de rastreio quando ele sair.</p>
<p style="margin:0 0 14px">${itens.map(escHtml).join('<br>')}</p>
<p style="margin:0 0 14px;color:#6b5a4e">${linhas.slice(0, -1).map(escHtml).join('<br>')}<br><b style="color:#3b2a20">${escHtml(linhas[linhas.length - 1])}</b></p>
${end.length ? `<p style="margin:0 0 6px;color:#6b5a4e">Entrega</p><p style="margin:0">${end.map(escHtml).join('<br>')}</p>` : ''}
<p style="margin:20px 0 0"><a href="${escHtml(conta)}" style="color:#3b2a20">Ver meus pedidos</a></p>`),
  };
}

// Esvazia a fila. sb = cliente com service_role. Sem a chave do Resend, não mexe na fila.
export async function drenarEmails(sb, cfg, buscar = fetch) {
  if (!cfg.chave) return { pulado: 'sem RESEND_API_KEY' };
  const { data, error } = await sb.rpc('emails_pegar');
  if (error) { console.error('[emails] não peguei a fila', error); return { erro: error.message }; }
  let enviados = 0, falhas = 0;
  for (const m of data || []) {
    const falha = await enviarEmail(cfg, m.para, emailPedido(m.tipo, m.pedido, cfg.site), buscar);
    await sb.rpc('email_resultado', { p_id: m.id, p_erro: falha || '' });
    if (falha) falhas++; else enviados++;
  }
  return { enviados, falhas };
}

export const cfgEmail = (env) => ({
  chave: env('RESEND_API_KEY'),
  remetente: env('EMAIL_REMETENTE') || 'Benni Cafés <nao-responda@bennicafe.com.br>',
  site: env('SITE_URL') || 'https://bennicafe.com.br',
});
// Manda os e-mails sem segurar a resposta (Supabase: EdgeRuntime.waitUntil).
export function emailsEmSegundoPlano(sb, env) {
  const tarefa = drenarEmails(sb, cfgEmail(env)).catch((e) => console.error('[emails]', e));
  const er = globalThis.EdgeRuntime;
  if (er && typeof er.waitUntil === 'function') er.waitUntil(tarefa);
  return tarefa;
}

// CEP de onde sai a cotação: o da loja no painel › Envios (o mesmo que vai na etiqueta,
// para o frete cobrado bater com o custo dela); sem ele, a reserva ME_CEP_ORIGEM.
export function cepOrigemDe(cfgEnvio, reserva) {
  const cep = soDig(cfgEnvio?.remetente?.cep);
  return cep.length === 8 ? cep : soDig(reserva);
}
