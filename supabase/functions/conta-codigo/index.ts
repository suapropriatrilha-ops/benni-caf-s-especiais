// Minha conta: manda o código de 6 números por e-mail. Público.
// O código nasce no banco (conta_pedir_codigo, só o servidor chama) e vai
// por e-mail pelo Resend. A resposta é igual tendo ou não compra com aquele
// e-mail, para ninguém usar a tela para descobrir quem é cliente.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cors, emailCodigo, enviarEmail, resposta } from '../_shared/loja.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  const cab = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' }, cab);

  const chave = Deno.env.get('RESEND_API_KEY');
  if (!chave) {
    return resposta(503, { codigo: 'email_desligado', erro: 'O acesso à Minha conta ainda não foi ligado. Fale com a gente pelo WhatsApp para saber do seu pedido.' }, cab);
  }
  try {
    const { email } = await req.json();
    const { data, error } = await sb.rpc('conta_pedir_codigo', { p_email: email || '' });
    if (error) { console.error('[conta-codigo]', error); return resposta(500, { erro: 'Não conseguimos gerar o código agora. Tente de novo em alguns minutos.' }, cab); }
    if (data.erro) return resposta(data.erro.includes('15 minutos') ? 429 : 400, { erro: data.erro }, cab);
    if (data.enviar) {
      const falha = await enviarEmail(
        { chave, remetente: Deno.env.get('EMAIL_REMETENTE') || 'Benni Cafés <nao-responda@bennicafe.com.br>' },
        String(email).trim().toLowerCase(), emailCodigo(data.nome, data.codigo));
      if (falha) return resposta(502, { erro: falha }, cab);
    }
    return resposta(200, { ok: true }, cab);
  } catch (e) {
    console.error('[conta-codigo]', e);
    return resposta(400, { erro: 'Pedido inválido.' }, cab);
  }
});
