// Aviso de pagamento do Mercado Pago. Endereço a cadastrar no painel do MP:
//   https://zzdwukfjpnrppuzfxafu.supabase.co/functions/v1/mp-webhook   (evento: Pagamentos)
// Nunca confia no corpo do aviso: confere a assinatura e consulta o pagamento
// na API do Mercado Pago antes de mexer no pedido. Responde 200 para o que
// já foi tratado ou não interessa; 500 só em falha passageira (o MP tenta de novo).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { assinaturaValida, emailsEmSegundoPlano, resposta } from '../_shared/loja.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' });
  const url = new URL(req.url);
  const corpo = await req.json().catch(() => ({}));
  const tipo = url.searchParams.get('type') || url.searchParams.get('topic') || corpo.type || corpo.topic;
  const id = url.searchParams.get('data.id') || url.searchParams.get('id') || corpo?.data?.id;
  if (tipo !== 'payment' || !id) return resposta(200, { ok: true, ignorado: tipo || 'sem tipo' });

  const segredo = Deno.env.get('MP_WEBHOOK_SECRET');
  if (segredo) {
    const ok = await assinaturaValida(segredo, req.headers.get('x-signature'), req.headers.get('x-request-id'), id);
    if (!ok) {
      console.warn('[mp-webhook] assinatura inválida, aviso descartado. id:', id);
      return resposta(401, { erro: 'assinatura inválida' });
    }
  } else {
    console.warn('[mp-webhook] MP_WEBHOOK_SECRET não configurado: aviso aceito só porque o pagamento é conferido na API.');
  }

  const token = Deno.env.get('MP_ACCESS_TOKEN');
  if (!token) return resposta(503, { erro: 'MP_ACCESS_TOKEN não configurado' });
  try {
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(id)}`, {
      headers: { 'Authorization': `Bearer ${token}` }, signal: AbortSignal.timeout(15000),
    });
    if (r.status === 404) return resposta(200, { ok: true, ignorado: 'pagamento não existe' });
    if (!r.ok) throw new Error(`Mercado Pago respondeu ${r.status}`);
    const pg = await r.json();
    const pedido = Number(pg.external_reference);
    if (!Number.isInteger(pedido) || pedido <= 0) return resposta(200, { ok: true, ignorado: 'sem referência de pedido' });
    const { data, error } = await sb.rpc('registrar_pagamento_mp', {
      p_pedido: pedido, p_mp_id: String(pg.id), p_status: pg.status, p_detalhe: pg.status_detail || '',
      p_valor: pg.transaction_amount, p_metodo: pg.payment_method_id || '',
    });
    if (error) throw error;
    if (pg.status === 'approved') emailsEmSegundoPlano(sb, (k) => Deno.env.get(k));   // "Pedido confirmado"
    return resposta(200, { ok: true, resultado: data });
  } catch (e) {
    console.error('[mp-webhook] falhou, o Mercado Pago vai tentar de novo:', e);
    return resposta(500, { erro: 'falha passageira' });
  }
});
