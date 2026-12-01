// Regras da loja usadas pelas Edge Functions frete, checkout e mp-webhook.
// JavaScript puro (sem Deno.*) para rodar também nos testes do Node:
// supabase/testes/testa-loja.mjs. Configuração e fetch entram por parâmetro.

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

// Um "produto" do Melhor Envio por item do carrinho. Medidas em cm e kg.
export function montarProdutos(itens, embalagens = {}) {
  const padrao = embalagens['250'] || { peso: 0.3, altura: 7, largura: 13, comprimento: 20 };
  return itens.map((i) => {
    const chave = i.peso ? String(i.peso) : (i.perfil === 'drip' ? 'drip' : 'kit-drip');
    const e = embalagens[chave] || padrao;
    return {
      id: `${i.cafe_id}-${i.peso || 'un'}`,
      width: e.largura, height: e.altura, length: e.comprimento, weight: e.peso,
      insurance_value: Number(i.preco_unit) || 0, quantity: i.qtd,
    };
  });
}

// Resposta do Melhor Envio → opções que o site mostra. Serviço com "error"
// (não atende o CEP, passou do peso…) fica de fora.
export function opcoesME(lista, servicos) {
  const filtro = servicos ? new Set(String(servicos).split(',').map((s) => s.trim()).filter(Boolean)) : null;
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

// cfg: { meToken, meAmbiente ('sandbox'|'producao'), cepOrigem, contato, servicos }
export async function cotar(cep, orc, cfg, f = fetch) {
  const tabela = (aviso) => ({ opcoes: aplicaGratis(freteTabela(cep), orc.gratis), estimativa: true, aviso });
  if (!cfg.meToken || soDig(cfg.cepOrigem).length !== 8) return tabela('sem_token');
  const base = cfg.meAmbiente === 'producao' ? 'https://melhorenvio.com.br' : 'https://sandbox.melhorenvio.com.br';
  try {
    const r = await f(`${base}/api/v2/me/shipment/calculate`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json', 'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.meToken}`,
        'User-Agent': `Benni Cafes (${cfg.contato || 'contato@bennicafe.com.br'})`,
      },
      body: JSON.stringify({
        from: { postal_code: soDig(cfg.cepOrigem) }, to: { postal_code: cep },
        products: montarProdutos(orc.itens, orc.embalagens || {}),
        options: { receipt: false, own_hand: false },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Melhor Envio respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const op = opcoesME(await r.json(), cfg.servicos);
    if (!op.length) return { opcoes: [], estimativa: false, erro: 'Nenhuma transportadora entrega nesse CEP pelo site. Confira o CEP ou fale com a gente pelo WhatsApp.' };
    return { opcoes: aplicaGratis(op, orc.gratis), estimativa: false };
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
};
export const motivoMP = (detalhe) =>
  MOTIVOS[detalhe] || (String(detalhe || '').startsWith('cc_rejected') ? MOTIVOS.cc_rejected_other_reason : 'O pagamento não foi aprovado. Tente outro cartão ou pague com Pix.');

// Data de validade do Pix no formato que o Mercado Pago pede (horário de Brasília).
export function expiraEm(minutos, agora = new Date()) {
  const t = new Date(agora.getTime() + minutos * 60000 - 3 * 3600000);
  return t.toISOString().replace('Z', '-03:00');
}

export function corpoPagamento({ pedido, cliente, pagamento, cartao, notificacao }) {
  const [primeiro, ...resto] = String(cliente.nome).trim().split(/\s+/);
  const payer = {
    email: String(cliente.email).trim().toLowerCase(), first_name: primeiro, last_name: resto.join(' ') || primeiro,
    identification: { type: 'CPF', number: soDig(cliente.cpf) },
  };
  const base = {
    transaction_amount: Number(pedido.total),
    description: `Pedido #${pedido.id} · Benni Cafés`,
    external_reference: String(pedido.id),
    notification_url: notificacao,
    statement_descriptor: 'BENNI CAFES',
    payer,
  };
  if (pagamento === 'pix') return { ...base, payment_method_id: 'pix', date_of_expiration: expiraEm(30) };
  return {
    ...base,
    token: cartao.token, payment_method_id: cartao.payment_method_id,
    issuer_id: cartao.issuer_id ? Number(cartao.issuer_id) : undefined,
    installments: Math.min(Math.max(Number(cartao.installments) || 1, 1), 3),
  };
}

// Assinatura do aviso (x-signature: "ts=...,v1=..."). Manifesto oficial:
// "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" (partes ausentes saem).
export async function assinaturaValida(segredo, xSignature, xRequestId, dataId, toleranciaSeg = 0, agora = Date.now()) {
  if (!segredo || !xSignature) return false;
  const partes = Object.fromEntries(String(xSignature).split(',').map((p) => p.split('=').map((s) => s.trim())));
  if (!partes.ts || !partes.v1) return false;
  if (toleranciaSeg) {
    const ts = Number(partes.ts) > 1e12 ? Number(partes.ts) : Number(partes.ts) * 1000;
    if (Math.abs(agora - ts) > toleranciaSeg * 1000) return false;
  }
  const id = /^[a-z0-9]+$/i.test(String(dataId ?? '')) ? String(dataId).toLowerCase() : dataId;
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
