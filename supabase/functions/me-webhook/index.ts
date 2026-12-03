// Aviso do Melhor Envio quando uma etiqueta muda (paga, gerada, postada, entregue...).
// Cadastrado no app da Área Dev do Melhor Envio. Confere o X-ME-Signature
// (HMAC-SHA256 do corpo cru com o segredo do app, ME_APP_SECRET) e responde 200
// rápido: o Melhor Envio reenvia até 5 vezes o que não recebe 200. 03/12
// Atenção: o Melhor Envio só avisa etiquetas criadas pelo mesmo app. Com token
// pessoal, quem acompanha é o cron (envios-atualizar).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { emailsEmSegundoPlano } from '../_shared/loja.mjs';
import { processarAviso } from '../_shared/envio.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const json = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(200, { ok: true }); // o Melhor Envio testa a URL
  const cru = await req.text();
  try {
    const r = await processarAviso(cru, req.headers.get('x-me-signature'), Deno.env.get('ME_APP_SECRET') || '', async (meId: string, status: string, rastreio: string, url: string, bruto: unknown) => {
      const { error } = await sb.rpc('envio_aplicar', { p_me_id: meId, p_status: status, p_rastreio: rastreio, p_rastreio_url: url, p_origem: 'webhook', p_bruto: bruto });
      if (error) throw new Error(error.message);
    });
    if (r.status === 200) emailsEmSegundoPlano(sb, (k: string) => Deno.env.get(k));
    else console.warn('[me-webhook] assinatura recusada');
    return json(r.status, r.corpo);
  } catch (e) {
    console.error('[me-webhook] falhou:', e);
    return json(500, { erro: 'falha ao gravar; o Melhor Envio vai reenviar' });
  }
});
