// Cotação de frete do site. Público (o visitante não tem login).
// Recebe só o que o cliente quer comprar; preço, cupom e frete grátis saem
// do banco (orcar_carrinho), o frete do Melhor Envio. Sem token do Melhor
// Envio, ou se ele cair, devolve a tabela por região marcada como estimativa.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cepOrigemDe, cors, cotar, lerConfigEnvio, opcoesPermitidas, resposta, soDig } from '../_shared/loja.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
// transportadoras: as do painel (Envios); sem lista lá, a reserva ME_SERVICOS
const cfg = (servicos: number[], cepPainel?: string) => ({
  meToken: Deno.env.get('ME_TOKEN'), meAmbiente: Deno.env.get('ME_AMBIENTE') || 'sandbox',
  cepOrigem: cepOrigemDe({ remetente: { cep: cepPainel } }, Deno.env.get('ME_CEP_ORIGEM')), contato: Deno.env.get('ME_CONTATO'),
  servicos: servicos.length ? servicos : Deno.env.get('ME_SERVICOS'),
});

Deno.serve(async (req) => {
  const cab = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' }, cab);
  try {
    const { cep, itens, cupom, email, opcoes } = await req.json();
    // sem CEP: só confere o cupom e devolve o desconto (o visitante não lê a tabela de cupons)
    if (!cep) {
      const { data: orc, error } = await sb.rpc('orcar_carrinho', { p_itens: itens, p_cupom: cupom || null, p_email: email || null });
      if (error) return resposta(400, { erro: error.message }, cab);
      return resposta(200, { subtotal: orc.subtotal, desconto: orc.desconto, base: orc.base, cupom: orc.cupom, gratis: orc.gratis, gratis_cliente: !!orc.gratis_cliente, frete_gratis_acima: orc.frete_gratis_acima }, cab);
    }
    const c = soDig(cep);
    if (c.length !== 8) return resposta(400, { erro: 'O CEP precisa ter 8 números.' }, cab);
    const { data: orc, error } = await sb.rpc('orcar_carrinho', { p_itens: itens, p_cupom: cupom || null, p_email: email || null });
    if (error) return resposta(400, { erro: error.message }, cab);
    const env = await lerConfigEnvio(sb);
    const extras = opcoesPermitidas(opcoes, env.opcionais);
    const cot = await cotar(c, orc, cfg(env.servicos, env.remetente?.cep), fetch, extras);
    if (cot.erro) return resposta(422, { erro: cot.erro }, cab);
    return resposta(200, {
      opcoes: cot.opcoes, estimativa: cot.estimativa,
      opcionais: cot.estimativa ? { aviso: false, mao_propria: false } : env.opcionais,
      extras: cot.estimativa ? { aviso: false, mao_propria: false } : extras,
      subtotal: orc.subtotal, desconto: orc.desconto, base: orc.base, cupom: orc.cupom,
      gratis: orc.gratis, gratis_cliente: !!orc.gratis_cliente, frete_gratis_acima: orc.frete_gratis_acima,
    }, cab);
  } catch (e) {
    console.error('[frete] falhou:', e);
    return resposta(500, { erro: 'Não deu para calcular o frete agora. Tente de novo em instantes ou fale com a gente pelo WhatsApp.' }, cab);
  }
});
