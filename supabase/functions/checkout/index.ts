// Fechamento da compra. Público (compra sem conta).
//  1. confere tudo de novo no banco (preço, estoque, cupom) e cota o frete de novo
//  2. cria o pedido "aguardando" (criar_pedido_site)
//  3. cria o pagamento no Mercado Pago: Pix (devolve o QR) ou cartão (o número
//     do cartão nunca passa por aqui: chega só o token gerado pelo formulário
//     do próprio Mercado Pago no navegador)
//  4. registra a resposta (registrar_pagamento_mp): cartão aprovado já vira "pago";
//     o Pix fica aguardando o aviso (mp-webhook).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corpoPagamento, cors, cotar, emailsEmSegundoPlano, motivoMP, resposta, soDig } from '../_shared/loja.mjs';

const URL_SB = Deno.env.get('SUPABASE_URL')!;
const sb = createClient(URL_SB, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cfgFrete = () => ({
  meToken: Deno.env.get('ME_TOKEN'), meAmbiente: Deno.env.get('ME_AMBIENTE') || 'sandbox',
  cepOrigem: Deno.env.get('ME_CEP_ORIGEM'), contato: Deno.env.get('ME_CONTATO'), servicos: Deno.env.get('ME_SERVICOS'),
});

Deno.serve(async (req) => {
  const cab = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' }, cab);

  const token = Deno.env.get('MP_ACCESS_TOKEN');
  if (!token) {
    return resposta(503, { codigo: 'mp_desligado', erro: 'O pagamento pelo site ainda não foi ligado. Fale com a gente pelo WhatsApp para fechar seu pedido.' }, cab);
  }

  let pedido: { id: number; chave: string; total: number } | null = null;
  try {
    const { itens, cupom, cliente, entrega, servico_id, total_visto, pagamento, cartao } = await req.json();
    if (pagamento !== 'pix' && pagamento !== 'cartao') return resposta(400, { erro: 'Escolha Pix ou cartão.' }, cab);
    if (pagamento === 'cartao' && !cartao?.token) return resposta(400, { erro: 'Os dados do cartão não chegaram. Preencha o cartão de novo.' }, cab);

    // 1) orçamento e frete, de novo, aqui no servidor
    const { data: orc, error: eOrc } = await sb.rpc('orcar_carrinho', { p_itens: itens, p_cupom: cupom || null, p_email: cliente?.email || null });
    if (eOrc) return resposta(400, { erro: eOrc.message }, cab);
    const cep = soDig(entrega?.cep);
    if (cep.length !== 8) return resposta(400, { erro: 'O CEP precisa ter 8 números.' }, cab);
    const cot = await cotar(cep, orc, cfgFrete());
    if (cot.erro) return resposta(422, { erro: cot.erro }, cab);
    const op = cot.opcoes.find((o: { id: string }) => o.id === String(servico_id)) || (cot.opcoes.length === 1 ? cot.opcoes[0] : null);
    if (!op) return resposta(409, { codigo: 'frete_mudou', erro: 'O frete mudou desde o cálculo. Escolha a entrega de novo.', opcoes: cot.opcoes }, cab);
    // nunca cobrar valor diferente do que o cliente viu na tela (preço, cupom ou frete mudaram no meio)
    const total = Math.round((Number(orc.base) + Number(op.valor)) * 100) / 100;
    if (total_visto != null && Math.abs(Number(total_visto) - total) > 0.01) {
      return resposta(409, { codigo: 'valor_mudou', erro: `O valor do pedido mudou para R$ ${total.toFixed(2).replace('.', ',')} (preço, cupom ou frete). Confira o resumo e confirme de novo.`, opcoes: cot.opcoes }, cab);
    }

    // 2) pedido
    const { data: ped, error: ePed } = await sb.rpc('criar_pedido_site', {
      p_itens: itens, p_cupom: cupom || '', p_cliente: cliente,
      p_entrega: { ...entrega, servico: { id: op.id, nome: op.nome, empresa: op.empresa, prazo: op.prazo, estimativa: !!cot.estimativa } },
      p_frete: op.valor, p_pagamento: pagamento === 'pix' ? 'Pix' : 'Cartão',
    });
    if (ePed) return resposta(400, { erro: ePed.message }, cab);
    pedido = ped;

    // 3) pagamento
    const corpo = corpoPagamento({ pedido: ped, cliente, pagamento, cartao, notificacao: `${URL_SB}/functions/v1/mp-webhook` });
    const r = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': `benni-${ped.id}-${pagamento}` },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(20000),
    });
    const pg = await r.json().catch(() => ({}));
    if (!r.ok || !pg.id) {
      console.error('[checkout] Mercado Pago recusou a criação:', r.status, JSON.stringify(pg).slice(0, 500));
      await sb.rpc('registrar_pagamento_mp', { p_pedido: ped.id, p_mp_id: `falha-${ped.id}`, p_status: 'cancelled', p_detalhe: String(pg.message || r.status), p_valor: ped.total, p_metodo: pagamento });
      const msg = pagamento === 'cartao' ? 'O Mercado Pago não aceitou os dados do cartão. Confira e tente de novo, ou pague com Pix.' : 'Não deu para gerar o Pix agora. Tente de novo em instantes.';
      return resposta(502, { erro: msg, detalhe: pg.message || null }, cab);
    }

    // 4) registra o que o Mercado Pago respondeu (cartão costuma vir decidido na hora)
    const { data: resultado } = await sb.rpc('registrar_pagamento_mp', {
      p_pedido: ped.id, p_mp_id: String(pg.id), p_status: pg.status, p_detalhe: pg.status_detail || '',
      p_valor: pg.transaction_amount, p_metodo: pg.payment_method_id || pagamento,
    });

    if (pg.status === 'approved') emailsEmSegundoPlano(sb, (k) => Deno.env.get(k));   // "Pedido confirmado" (cartão)
    const base = { pedido: { id: ped.id, chave: ped.chave, total: ped.total }, status: pg.status, resultado };
    if (pagamento === 'pix') {
      const t = pg.point_of_interaction?.transaction_data || {};
      return resposta(200, { ...base, pix: { copia_cola: t.qr_code, qr_base64: t.qr_code_base64, link: t.ticket_url, expira: pg.date_of_expiration } }, cab);
    }
    if (pg.status === 'rejected') return resposta(200, { ...base, erro: motivoMP(pg.status_detail) }, cab);
    if (pg.status !== 'approved') return resposta(200, { ...base, aviso: motivoMP(pg.status_detail) }, cab);
    return resposta(200, base, cab);
  } catch (e) {
    console.error('[checkout] falhou:', e, 'pedido:', pedido?.id);
    return resposta(500, {
      erro: pedido ? `Seu pedido #${pedido.id} foi criado, mas não conseguimos confirmar o pagamento. Não pague de novo: fale com a gente pelo WhatsApp.`
                   : 'Não deu para fechar a compra agora. Tente de novo em instantes ou fale com a gente pelo WhatsApp.',
    }, cab);
  }
});
