// Aviso do Mercado Pago. Endereço cadastrado no painel do MP (Webhooks):
//   https://zzdwukfjpnrppuzfxafu.supabase.co/functions/v1/mp-webhook   (evento: Order (Mercado Pago))
// Desde 02/12 a loja usa a API de Orders: o aviso chega com type "order" e o id da order (ORD...).
// Nunca confia no corpo do aviso: confere a assinatura e consulta a order na API
// do Mercado Pago antes de mexer no pedido. Responde 200 para o que já foi
// tratado ou não interessa; 500 só em falha passageira (o MP tenta de novo).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { assinaturaValida, emailsEmSegundoPlano, lerOrder, resposta } from '../_shared/loja.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' });
  const url = new URL(req.url);
  const corpo = await req.json().catch(() => ({}));
  const tipo = url.searchParams.get('type') || url.searchParams.get('topic') || corpo.type || corpo.topic;
  const id = url.searchParams.get('data.id') || url.searchParams.get('id') || corpo?.data?.id;
  if (tipo !== 'order' || !id) return resposta(200, { ok: true, ignorado: tipo || 'sem tipo' });

  const segredo = Deno.env.get('MP_WEBHOOK_SECRET');
  if (segredo) {
    const xs = req.headers.get('x-signature'), xr = req.headers.get('x-request-id');
    // a regra do MP pede o id em minúsculas quando é alfanumérico (ORD...); confere também como veio
    const ok = await assinaturaValida(segredo, xs, xr, id) || await assinaturaValida(segredo, xs, xr, id, 0, Date.now(), false);
    if (!ok) {
      console.warn('[mp-webhook] assinatura inválida, aviso descartado. id:', id, 'action:', corpo?.action);
      return resposta(401, { erro: 'assinatura inválida' });
    }
  } else {
    console.warn('[mp-webhook] MP_WEBHOOK_SECRET não configurado: aviso aceito só porque a order é conferida na API.');
  }

  const token = Deno.env.get('MP_ACCESS_TOKEN');
  if (!token) return resposta(503, { erro: 'MP_ACCESS_TOKEN não configurado' });
  try {
    const r = await fetch(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(id)}`, {
      headers: { 'Authorization': `Bearer ${token}` }, signal: AbortSignal.timeout(15000),
    });
    if (r.status === 404) return resposta(200, { ok: true, ignorado: 'order não existe' });
    if (!r.ok) throw new Error(`Mercado Pago respondeu ${r.status}`);
    const l = lerOrder(await r.json());
    // 16/12: cobrança só do frete de um pedido "a combinar" (external_reference frete-<id>)
    if (l.frete) {
      const { data, error } = await sb.rpc('registrar_pagamento_frete', {
        p_frete: l.frete, p_mp_id: l.mpId, p_status: l.status, p_detalhe: l.detalhe, p_valor: l.valor, p_metodo: l.metodo,
      });
      if (error) throw error;
      return resposta(200, { ok: true, resultado: data });
    }
    if (!Number.isInteger(l.pedido) || l.pedido <= 0) return resposta(200, { ok: true, ignorado: 'sem referência de pedido' });
    const { data, error } = await sb.rpc('registrar_pagamento_mp', {
      p_pedido: l.pedido, p_mp_id: l.mpId, p_status: l.status, p_detalhe: l.detalhe,
      p_valor: l.valor, p_metodo: l.metodo,
    });
    if (error) throw error;
    if (l.status === 'approved') emailsEmSegundoPlano(sb, (k) => Deno.env.get(k));   // "Pedido confirmado"
    return resposta(200, { ok: true, resultado: data });
  } catch (e) {
    console.error('[mp-webhook] falhou, o Mercado Pago vai tentar de novo:', e);
    return resposta(500, { erro: 'falha passageira' });
  }
});
