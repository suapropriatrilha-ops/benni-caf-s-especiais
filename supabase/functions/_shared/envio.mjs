// Regras do Melhor Envio usadas pelas Edge Functions (frete, checkout, envios,
// me-webhook, envios-atualizar). JavaScript puro (sem Deno.*) para rodar também
// nos testes do Node: supabase/testes/testa-envio.mjs. Configuração e fetch
// entram por parâmetro. Plano: docs/superpowers/plans/2026-12-03-melhor-envio.md

const soDig = (t) => String(t ?? '').replace(/\D/g, '');
const centavos = (v) => Math.round(Number(v) * 100) / 100;

// ---------------------------------------------------------------- acesso
export const meBase = (ambiente) => (ambiente === 'producao' ? 'https://melhorenvio.com.br' : 'https://sandbox.melhorenvio.com.br');
export const meCab = (cfg) => ({
  'Accept': 'application/json', 'Content-Type': 'application/json',
  'Authorization': `Bearer ${cfg.meToken}`,
  'User-Agent': `Benni Cafes (${cfg.contato || 'contato@bennicafe.com.br'})`,
});

// Campo do 422 do Melhor Envio → o que o dono entende
const CAMPOS = {
  'to.name': 'nome do cliente', 'to.document': 'CPF do cliente', 'to.phone': 'telefone do cliente', 'to.email': 'e-mail do cliente',
  'to.address': 'rua do endereço', 'to.number': 'número do endereço', 'to.district': 'bairro do endereço',
  'to.city': 'cidade do endereço', 'to.state_abbr': 'UF do endereço', 'to.postal_code': 'CEP do cliente',
  'volumes': 'medidas da embalagem (painel › Envios)', 'products': 'lista de produtos da declaração',
  'service': 'transportadora escolhida', 'agency': 'agência de postagem',
};
const nomeCampo = (k) => {
  if (CAMPOS[k]) return CAMPOS[k];
  if (k.startsWith('from.')) return 'endereço da loja (painel › Envios)';
  const raiz = k.split('.')[0];
  if (raiz === 'volumes') return CAMPOS.volumes;
  if (raiz === 'products') return CAMPOS.products;
  return k;
};

// CPF com dígitos verificadores certos (o Melhor Envio recusa a etiqueta sem isso).
export function cpfValido(cpf) {
  const c = soDig(cpf);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

export function erroME(status, dados) {
  const d = dados && typeof dados === 'object' ? dados : {};
  // formato novo (visto no sandbox 03/12): "E-PRT-0011: texto" + suggestion
  const texto = [String(d.error || d.message || '').replace(/^E-[A-Z]+-\d+:\s*/, ''), String(d.suggestion || '')].filter(Boolean).join(' ');
  if (status === 401) return 'O token do Melhor Envio venceu ou foi trocado. Gere um novo no painel do Melhor Envio e atualize no servidor.';
  if (/saldo|insufficient|balance/i.test(texto)) return 'Saldo insuficiente na carteira do Melhor Envio.';
  if (d.errors && typeof d.errors === 'object' && Object.keys(d.errors).length) {
    const nomes = [...new Set(Object.keys(d.errors).map(nomeCampo))];
    return `Falta ou está errado: ${nomes.join(', ')}.`;
  }
  if (texto) return `Melhor Envio: ${texto}`;
  return `O Melhor Envio respondeu com erro ${status}. Tente de novo em instantes.`;
}

// Nunca lança: devolve { ok, status, dados, erro }.
export async function meChamar(cfg, metodo, caminho, corpo, f = fetch) {
  if (!cfg?.meToken) return { ok: false, status: 0, dados: null, erro: 'O token do Melhor Envio ainda não foi cadastrado no servidor.' };
  try {
    const r = await f(`${meBase(cfg.meAmbiente)}${caminho}`, {
      method: metodo, headers: meCab(cfg),
      body: corpo == null ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(15000),
    });
    const bruto = await r.text();
    let dados = null;
    try { dados = bruto ? JSON.parse(bruto) : null; } catch { dados = { error: bruto.slice(0, 300) }; }
    if (r.ok) return { ok: true, status: r.status, dados };
    console.error('[melhor-envio]', metodo, caminho, r.status, bruto.slice(0, 600));
    return { ok: false, status: r.status, dados, erro: erroME(r.status, dados) };
  } catch (e) {
    console.error('[melhor-envio] sem resposta', metodo, caminho, e?.message || e);
    return { ok: false, status: 0, dados: null, erro: 'Não deu para falar com o Melhor Envio agora. Tente de novo em instantes.' };
  }
}

// ---------------------------------------------------------------- cotação
// Um "produto" do Melhor Envio por item do carrinho. Medidas em cm e kg.
export function embalagemDoPeso(peso, embalagens = {}) {
  const ks = Object.keys(embalagens).filter((k) => /^\d+$/.test(k)).map(Number).sort((a, b) => a - b);
  if (embalagens[String(peso)] || !ks.length) return String(peso);
  return String(ks.find((k) => k >= peso) ?? ks[ks.length - 1]);
}

export function montarProdutos(itens, embalagens = {}) {
  const padrao = embalagens['250'] || { peso: 0.3, altura: 7, largura: 13, comprimento: 20 };
  return itens.map((i) => {
    // 16/12: tamanho personalizado (ex.: 259 g) vai na embalagem do menor pacote da tabela que o comporta (300 g)
    const chave = i.peso ? embalagemDoPeso(i.peso, embalagens) : (i.perfil === 'drip' ? 'drip' : 'kit-drip');
    const e = embalagens[chave] || padrao;
    return {
      id: `${i.cafe_id}-${i.peso || 'un'}`,
      width: e.largura, height: e.altura, length: e.comprimento, weight: e.peso,
      insurance_value: Number(i.preco_unit) || 0, quantity: i.qtd,
    };
  });
}

// Pacotes que o Melhor Envio montou para o serviço escolhido (cotação nova) → volumes do carrinho.
export function volumesDoServico(cotacao, servicoId) {
  const s = (Array.isArray(cotacao) ? cotacao : []).find((x) => String(x.id) === String(servicoId) && !x.error);
  if (!s || !Array.isArray(s.packages) || !s.packages.length) return null;
  return s.packages.map((p) => ({
    height: Math.ceil(Number(p.dimensions?.height) || 1), width: Math.ceil(Number(p.dimensions?.width) || 1),
    length: Math.ceil(Number(p.dimensions?.length) || 1), weight: Number(p.weight) || 0.1,
  }));
}

// ---------------------------------------------------------------- etiqueta
const endereco = (e) => ({
  address: String(e.rua || '').trim(), number: String(e.numero || '').trim() || 'S/N',
  complement: String(e.complemento || '').trim(), district: String(e.bairro || '').trim(),
  city: String(e.cidade || '').trim(), state_abbr: String(e.uf || '').trim().toUpperCase(),
  country_id: 'BR', postal_code: soDig(e.cep),
});

// Carrinho não comercial (declaração de conteúdo eletrônica): sem nota fiscal;
// a lista de produtos vai completa porque o Melhor Envio comunica a DCe à SEFAZ.
export function corpoCarrinho({ pedido, itens, remetente, servicoId, opcoes = {}, volumes }) {
  const docRem = soDig(remetente.documento);
  const from = {
    name: remetente.nome, phone: soDig(remetente.telefone), email: remetente.email || '',
    ...(docRem.length === 14 ? { company_document: docRem } : { document: docRem }),
    ...endereco(remetente),
  };
  const c = pedido.cliente || {};
  // celular é opcional no checkout, mas a Jadlog exige: sem ele, vai o telefone da loja
  const to = { name: c.nome, phone: soDig(c.telefone) || soDig(remetente.telefone), email: c.email || '', document: soDig(c.cpf), ...endereco(pedido.entrega || {}) };
  const products = itens.map((i) => ({
    name: [i.nome, i.peso ? `${i.peso} g` : '', i.moagem || ''].filter(Boolean).join(' · '),
    quantity: Number(i.qtd), unitary_value: centavos(i.preco_unit),
  }));
  const seguro = centavos(products.reduce((s, p) => s + p.quantity * p.unitary_value, 0));
  return {
    service: Number(servicoId), from, to, products, volumes,
    options: {
      insurance_value: seguro, receipt: !!opcoes.aviso, own_hand: !!opcoes.mao_propria,
      reverse: false, non_commercial: true,
      platform: 'Benni Cafés', tags: [{ tag: `Pedido #${pedido.id}`, url: null }],
    },
  };
}

// ---------------------------------------------------------------- rastreio
export const STATUS_ME = {
  pending: 'carrinho', released: 'paga', generated: 'gerada', posted: 'postada', delivered: 'entregue',
  undelivered: 'nao_entregue', canceled: 'cancelada', cancelled: 'cancelada', expired: 'expirada',
};
// Aceita o "data" do webhook e cada item da resposta de /shipment/tracking.
export function lerEnvioME(o) {
  const st = String(o?.status || '').toLowerCase();
  return {
    meId: String(o?.id || ''), status: STATUS_ME[st] || null,
    rastreio: String(o?.tracking || ''), rastreioUrl: String(o?.tracking_url || ''),
    protocolo: String(o?.protocol || ''),
  };
}

// X-ME-Signature: HMAC-SHA256 do corpo cru com o secret do app. A doc não diz a
// codificação; aceita base64 e hex até a Tarefa 0 confirmar qual vem.
export async function assinaturaMEValida(segredo, corpoCru, cabecalho) {
  if (!segredo || !cabecalho) return false;
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(String(corpoCru ?? ''))));
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  const b64 = btoa(String.fromCharCode(...bytes));
  const recebido = String(cabecalho).trim();
  const igual = (a, b) => {
    if (a.length !== b.length) return false;
    let dif = 0;
    for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return dif === 0;
  };
  return igual(recebido, b64) || igual(recebido.toLowerCase(), hex);
}

// ---------------------------------------------------------------- aviso (webhook)
// Quando o "data" não traz status, vale o nome do evento.
const EVENTO_ME = {
  'order.created': 'carrinho', 'order.pending': 'carrinho', 'order.released': 'paga', 'order.generated': 'gerada',
  'order.posted': 'postada', 'order.delivered': 'entregue', 'order.undelivered': 'nao_entregue',
  'order.cancelled': 'cancelada', 'order.canceled': 'cancelada', 'order.expired': 'expirada',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// aplicar(meId, status, rastreio, rastreioUrl, bruto). Assinatura conferida: sempre
// 200 (o Melhor Envio reenvia o que não recebe 200), salvo erro do banco, que sobe.
export async function processarAviso(corpoCru, cabecalho, segredo, aplicar) {
  if (!(await assinaturaMEValida(segredo, corpoCru, cabecalho))) return { status: 401, corpo: { erro: 'Assinatura inválida.' } };
  let av;
  try { av = JSON.parse(corpoCru); } catch { return { status: 200, corpo: { ok: false, ignorado: 'corpo não é JSON' } }; }
  const d = lerEnvioME(av?.data || {});
  const status = d.status || EVENTO_ME[String(av?.event || '').toLowerCase()] || null;
  if (!UUID.test(d.meId) || !status) return { status: 200, corpo: { ok: true, ignorado: String(av?.event || 'sem evento') } };
  await aplicar(d.meId, status, d.rastreio, d.rastreioUrl, av);
  return { status: 200, corpo: { ok: true } };
}
