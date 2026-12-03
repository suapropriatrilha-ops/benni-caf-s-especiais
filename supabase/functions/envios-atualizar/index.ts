// Rodada do rastreio: pergunta ao Melhor Envio como estão as etiquetas que andam
// e aplica o que mudou (pedido vira "enviado" e "entregue" sozinho, com e-mail).
// Chamada pelo pg_cron a cada 30 min. Pública como enviar-emails: não recebe
// nada de quem chama e o banco trava cada etiqueta por 25 min (envio_para_conferir),
// então chamada repetida não reconsulta. 03/12
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cfgEmail, cors, drenarEmails, resposta } from '../_shared/loja.mjs';
import { meChamar } from '../_shared/envio.mjs';
import { atualizarEnvios } from '../_shared/envio-acoes.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cfgME = { meToken: Deno.env.get('ME_TOKEN'), meAmbiente: Deno.env.get('ME_AMBIENTE') || 'sandbox', contato: Deno.env.get('ME_CONTATO') };

Deno.serve(async (req) => {
  const cab = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
  if (!cfgME.meToken) return resposta(200, { conferidos: 0, aviso: 'Melhor Envio sem token no servidor.' }, cab);
  try {
    const r = await atualizarEnvios({
      me: (m: string, c: string, b?: unknown) => meChamar(cfgME, m, c, b),
      db: {
        paraConferir: async () => {
          const { data, error } = await sb.rpc('envio_para_conferir', { p_limite: 200 });
          if (error) throw new Error(error.message);
          return data || [];
        },
        aplicar: async (meId: string, status: string, rastreio: string, url: string, origem: string, bruto: unknown) => {
          const { error } = await sb.rpc('envio_aplicar', { p_me_id: meId, p_status: status, p_rastreio: rastreio, p_rastreio_url: url, p_origem: origem, p_bruto: bruto ?? {} });
          if (error) throw new Error(error.message);
        },
      },
    });
    if (r.erros.length) console.error('[envios-atualizar]', r.erros);
    const emails = r.mudaram ? await drenarEmails(sb, cfgEmail((k: string) => Deno.env.get(k))) : null;
    return resposta(200, { ...r, emails }, cab);
  } catch (e) {
    console.error('[envios-atualizar] falhou:', e);
    return resposta(500, { erro: (e as Error).message }, cab);
  }
});
