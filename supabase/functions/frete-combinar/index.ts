// Frete a combinar (16/12, Edu). Público: quem chama prova que é dono do pedido
// com o número + a chave secreta dele (a mesma de status_pedido_site).
// A pessoa comprou só os cafés com "Frete a combinar"; depois de conversar pelo
// WhatsApp, ela volta pelo link do pedido e escolhe a transportadora:
//   acao "cotar"    → as opções de entrega para o CEP do pedido (sem o "a combinar")
//   acao "pagar"    → abre a cobrança só do frete (pedido_fretes) e cria a order no
//                     Mercado Pago com external_reference "frete-<id>"; frete de valor
//                     zero (promoção) já vale na hora
//   acao "conferir" → rede de segurança do Pix: consulta a order no MP (igual ao pix-conferir)
// Pago, o frete soma no pedido e o serviço escolhido vira o da etiqueta
// (registrar_pagamento_frete, que o mp-webhook também chama).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cepOrigemDe, corpoOrder, cors, cotarTransportadoras, lerConfigEnvio, lerOrder, motivoMP, resposta, soDig } from '../_shared/loja.mjs';
import { cpfValido } from '../_shared/envio.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECIDIDO = new Set(['approved', 'rejected', 'cancelled', 'refunded', 'charged_back']);
const ultima = new Map<number, number>();   // freio da conferência: 1 consulta ao MP a cada 8 s por cobrança
const cfgFrete = (servicos: number[], cepPainel?: string) => ({
  meToken: Deno.env.get('ME_TOKEN'), meAmbiente: Deno.env.get('ME_AMBIENTE') || 'sandbox',
  cepOrigem: cepOrigemDe({ remetente: { cep: cepPainel } }, Deno.env.get('ME_CEP_ORIGEM')), contato: Deno.env.get('ME_CONTATO'),
  servicos: servicos.length ? servicos : Deno.env.get('ME_SERVICOS'),
});

// deno-lint-ignore no-explicit-any
type Dados = any;

async function cotacao(d: Dados) {
  const env = await lerConfigEnvio(sb);
  const orc = { itens: d.itens, base: d.base, gratis: d.gratis, gratis_cliente: d.gratis_cliente,
                frete_gratis_acima: d.frete_gratis_acima, embalagens: d.embalagens || {} };
  return await cotarTransportadoras(soDig(d.cep), orc, cfgFrete(env.servicos, env.remetente?.cep), fetch, {});
}
const resumo = (d: Dados) => ({
  id: d.id, status: d.status, a_combinar: d.a_combinar, servico: d.servico?.nome || '',
  subtotal: d.subtotal, desconto: d.desconto, frete: d.frete, total: d.total, cep: d.cep,
  nome: String(d.cliente?.nome || '').split(' ')[0], email: d.cliente?.email || '',
  itens: (d.itens || []).map((i: Dados) => ({ nome: i.nome, qtd: i.qtd, peso: i.peso, moagem: i.moagem, preco_unit: i.preco_unit })),
});

Deno.serve(async (req) => {
  const cab = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' }, cab);

  let fid: number | null = null;
  try {
    const corpo = await req.json().catch(() => ({}));
    const { acao, chave, servico_id, valor_visto, pagamento, cartao } = corpo;
    const id = Number(corpo.pedido);
    if (!Number.isInteger(id) || id <= 0 || !UUID.test(String(chave || ''))) return resposta(400, { erro: 'Link do pedido inválido. Confira o endereço ou fale com a gente pelo WhatsApp.' }, cab);

    const { data: d, error: eD } = await sb.rpc('frete_combinar_dados', { p_id: id, p_chave: chave });
    if (eD) throw eD;
    if (!d) return resposta(404, { erro: 'Não encontramos esse pedido. Confira o link ou fale com a gente pelo WhatsApp.' }, cab);

    // ------------------------------------------------------------ conferir (Pix)
    if (acao === 'conferir') {
      const p = d.pendente;
      if (!d.a_combinar || !p?.mp_id) return resposta(200, { pedido: resumo(d), pendente: !!p }, cab);
      const agora = Date.now();
      const token = Deno.env.get('MP_ACCESS_TOKEN');
      if (!token || agora - (ultima.get(p.id) || 0) < 8000) return resposta(200, { pedido: resumo(d), pendente: true }, cab);
      ultima.set(p.id, agora);
      const r = await fetch(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(p.mp_id)}`, {
        headers: { 'Authorization': `Bearer ${token}` }, signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) return resposta(200, { pedido: resumo(d), pendente: true }, cab);
      const l = lerOrder(await r.json());
      if (DECIDIDO.has(l.status) && l.frete === p.id) {
        await sb.rpc('registrar_pagamento_frete', { p_frete: p.id, p_mp_id: l.mpId, p_status: l.status, p_detalhe: l.detalhe, p_valor: l.valor, p_metodo: l.metodo });
        const { data: d2 } = await sb.rpc('frete_combinar_dados', { p_id: id, p_chave: chave });
        return resposta(200, { pedido: resumo(d2 || d), pendente: !!d2?.pendente }, cab);
      }
      return resposta(200, { pedido: resumo(d), pendente: true }, cab);
    }

    if (!d.a_combinar) return resposta(200, { codigo: 'ja_combinado', pedido: resumo(d) }, cab);
    if (!['pago', 'moendo'].includes(d.status)) {
      return resposta(409, { codigo: 'nao_pago', erro: `O pedido #${id} está "${d.status}". O frete é escolhido depois que os cafés estão pagos.`, pedido: resumo(d) }, cab);
    }

    // ------------------------------------------------------------ cotar
    const cot = await cotacao(d);
    if (acao === 'cotar') {
      if (!cot.opcoes.length) return resposta(200, { pedido: resumo(d), opcoes: [], erro: 'Nenhuma transportadora entrega no CEP deste pedido pelo site. Fale com a gente pelo WhatsApp para combinar.' }, cab);
      return resposta(200, { pedido: resumo(d), opcoes: cot.opcoes, estimativa: !!cot.estimativa }, cab);
    }

    // ------------------------------------------------------------ pagar
    if (acao !== 'pagar') return resposta(400, { erro: 'Ação desconhecida.' }, cab);
    const op = cot.opcoes.find((o: { id: string }) => o.id === String(servico_id));
    if (!op) return resposta(409, { codigo: 'frete_mudou', erro: 'As opções de entrega mudaram. Escolha de novo.', opcoes: cot.opcoes }, cab);
    if (valor_visto != null && Math.abs(Number(valor_visto) - Number(op.valor)) > 0.01) {
      return resposta(409, { codigo: 'frete_mudou', erro: `O frete mudou para R$ ${Number(op.valor).toFixed(2).replace('.', ',')}. Confira e confirme de novo.`, opcoes: cot.opcoes }, cab);
    }
    const servico = { id: op.id, nome: op.nome, empresa: op.empresa, prazo: op.prazo, estimativa: !!cot.estimativa, opcoes: {}, em_maos: !!op.em_maos };
    const valor = Number(op.valor);
    if (valor > 0) {
      if (pagamento !== 'pix' && pagamento !== 'cartao') return resposta(400, { erro: 'Escolha Pix ou cartão.' }, cab);
      if (pagamento === 'cartao' && !cartao?.token) return resposta(400, { erro: 'Os dados do cartão não chegaram. Preencha o cartão de novo.' }, cab);
      if (!Deno.env.get('MP_ACCESS_TOKEN')) return resposta(503, { codigo: 'mp_desligado', erro: 'O pagamento pelo site está desligado agora. Fale com a gente pelo WhatsApp.' }, cab);
      if (!cpfValido(d.cliente?.cpf)) return resposta(400, { erro: 'O CPF deste pedido não está certo, e o Mercado Pago precisa dele. Fale com a gente pelo WhatsApp.' }, cab);
    }

    const { data: cri, error: eC } = await sb.rpc('frete_combinar_criar', {
      p_id: id, p_chave: chave, p_servico: servico, p_valor: valor, p_pagamento: pagamento === 'pix' ? 'Pix' : 'Cartão',
    });
    if (eC) return resposta(400, { erro: eC.message }, cab);
    if (cri.aplicado) return resposta(200, { status: 'approved', aplicado: true }, cab);
    fid = Number(cri.frete_id);

    const token = Deno.env.get('MP_ACCESS_TOKEN')!;
    const r = await fetch('https://api.mercadopago.com/v1/orders', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': `benni-frete-${fid}-${pagamento}` },
      body: JSON.stringify(corpoOrder({
        pedido: { id, total: valor }, cliente: cri.cliente, pagamento, cartao,
        referencia: `frete-${fid}`, descricao: `Frete do pedido #${id} · Benni Cafés`,
      })),
      signal: AbortSignal.timeout(20000),
    });
    const resp = await r.json().catch(() => ({}));
    const o = resp?.id ? resp : (resp?.data?.id ? resp.data : null);
    if (!o) {
      console.error('[frete-combinar] Mercado Pago recusou a criação:', r.status, JSON.stringify(resp).slice(0, 800));
      const det = String(resp?.errors?.[0]?.code || resp?.message || r.status).slice(0, 200);
      await sb.rpc('registrar_pagamento_frete', { p_frete: fid, p_mp_id: `falha-frete-${fid}`, p_status: 'cancelled', p_detalhe: det, p_valor: valor, p_metodo: pagamento });
      const msg = pagamento === 'cartao' ? 'O Mercado Pago não aceitou os dados do cartão. Confira e tente de novo, ou pague com Pix.' : 'Não deu para gerar o Pix agora. Tente de novo em instantes.';
      return resposta(502, { erro: msg, detalhe: det }, cab);
    }
    const l = lerOrder(o);
    const { data: resultado } = await sb.rpc('registrar_pagamento_frete', {
      p_frete: fid, p_mp_id: l.mpId, p_status: l.status, p_detalhe: l.detalhe, p_valor: l.valor, p_metodo: l.metodo || pagamento,
    });
    const base = { frete_id: fid, valor, status: l.status, resultado, aplicado: resultado === 'frete_pago' };
    if (pagamento === 'pix') {
      if (!l.pix?.copia_cola) return resposta(502, { erro: 'Não deu para gerar o Pix agora. Tente de novo em instantes.' }, cab);
      return resposta(200, { ...base, pix: l.pix }, cab);
    }
    if (l.status === 'rejected' || l.status === 'cancelled') return resposta(200, { ...base, erro: motivoMP(l.detalhe) }, cab);
    if (l.status !== 'approved') return resposta(200, { ...base, aviso: motivoMP(l.detalhe) }, cab);
    return resposta(200, base, cab);
  } catch (e) {
    console.error('[frete-combinar] falhou:', e, 'frete:', fid);
    return resposta(500, {
      erro: fid ? 'A cobrança do frete foi aberta, mas não conseguimos confirmar o pagamento. Não pague de novo: fale com a gente pelo WhatsApp.'
                : 'Não deu para continuar agora. Tente de novo em instantes ou fale com a gente pelo WhatsApp.',
    }, cab);
  }
});
