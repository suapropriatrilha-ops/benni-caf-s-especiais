// Manda os e-mails da fila (pedido confirmado / pedido enviado) pelo Resend.
// Público de propósito: só esvazia a fila, cada e-mail vai para o dono do
// pedido e sai uma vez só. Chamado pelo painel depois de "enviado" e, de
// reserva, pelo pg_cron a cada 2 minutos.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cfgEmail, cors, drenarEmails, resposta } from '../_shared/loja.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  const cab = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
  const r = await drenarEmails(sb, cfgEmail((k) => Deno.env.get(k)));
  return resposta(200, r, cab);
});
