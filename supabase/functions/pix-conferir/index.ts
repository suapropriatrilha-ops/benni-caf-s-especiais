// Rede de segurança do Pix (02/12). Público: a tela do QR chama a cada ~12 s
// com o número e a chave secreta do pedido (os mesmos de status_pedido_site).
// Consulta a order no Mercado Pago e, se ela já decidiu (paga, recusada,
// cancelada), registra pelo mesmo caminho do webhook (registrar_pagamento_mp).
// Existe porque aviso do MP pode se perder ou atrasar: sem isto, o cliente paga
// e o pedido fica "aguardando" até o Pix vencer.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cors, emailsEmSegundoPlano, lerOrder, resposta } from '../_shared/loja.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ultima = new Map<number, number>();   // freio por pedido (por instância): 1 consulta ao MP a cada 8 s
const DECIDIDO = new Set(['approved', 'rejected', 'cancelled', 'refunded', 'charged_back']);

Deno.serve(async (req) => {
  const cab = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' }, cab);

  const { pedido: idTxt, chave } = await req.json().catch(() => ({}));
  const id = Number(idTxt);
  if (!Number.isInteger(id) || id <= 0 || !UUID.test(String(chave || ''))) return resposta(400, { erro: 'Pedido inválido.' }, cab);

  const { data: ped, error: ePed } = await sb.from('pedidos').select('id, status, pagamento, criado_em')
    .eq('id', id).eq('chave', chave).eq('origem', 'avulso').maybeSingle();
  if (ePed) { console.error('[pix-conferir] leitura do pedido:', ePed); return resposta(500, { erro: 'falha passageira' }, cab); }
  if (!ped) return resposta(404, { erro: 'Pedido não encontrado.' }, cab);
  // só faz sentido para Pix ainda aguardando e recente (o Pix vence em 30 min)
  if (ped.status !== 'aguardando' || ped.pagamento !== 'Pix' || Date.now() - new Date(ped.criado_em).getTime() > 2 * 3600e3) {
    return resposta(200, { status: ped.status, conferido: false }, cab);
  }
  const agora = Date.now();
  if (agora - (ultima.get(id) || 0) < 8000) return resposta(200, { status: ped.status, conferido: false }, cab);
  ultima.set(id, agora);

  const token = Deno.env.get('MP_ACCESS_TOKEN');
  if (!token) return resposta(200, { status: ped.status, conferido: false }, cab);

  // a order do pedido é a que o checkout registrou (ORD...)
  const { data: reg } = await sb.from('pagamentos_mp').select('mp_id').eq('pedido_id', id).like('mp_id', 'ORD%')
    .order('id', { ascending: false }).limit(1).maybeSingle();
  if (!reg?.mp_id) return resposta(200, { status: ped.status, conferido: false }, cab);

  try {
    const r = await fetch(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(reg.mp_id)}`, {
      headers: { 'Authorization': `Bearer ${token}` }, signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`Mercado Pago respondeu ${r.status}`);
    const l = lerOrder(await r.json());
    // ainda aguardando: não grava nada (senão cada consulta viraria uma linha em pagamentos_mp)
    if (!DECIDIDO.has(l.status) || l.pedido !== id) return resposta(200, { status: ped.status, conferido: true }, cab);
    const { data: resultado, error } = await sb.rpc('registrar_pagamento_mp', {
      p_pedido: id, p_mp_id: l.mpId, p_status: l.status, p_detalhe: l.detalhe, p_valor: l.valor, p_metodo: l.metodo,
    });
    if (error) throw error;
    console.log('[pix-conferir] pedido', id, 'decidido pela consulta (o aviso do MP não tinha chegado):', l.status, resultado);
    if (l.status === 'approved') emailsEmSegundoPlano(sb, (k) => Deno.env.get(k));   // "Pedido confirmado"
    const { data: depois } = await sb.from('pedidos').select('status').eq('id', id).maybeSingle();
    return resposta(200, { status: depois?.status || ped.status, conferido: true, resultado }, cab);
  } catch (e) {
    console.error('[pix-conferir] falhou:', e);
    return resposta(200, { status: ped.status, conferido: false }, cab);   // a tela segue perguntando ao banco
  }
});
