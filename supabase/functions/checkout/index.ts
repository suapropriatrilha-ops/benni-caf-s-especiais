// Fechamento da compra. Público (compra sem conta).
//  1. confere tudo de novo no banco (preço, estoque, cupom) e cota o frete de novo
//  2. cria o pedido "aguardando" (criar_pedido_site)
//  3. cria a order no Mercado Pago (API de Orders desde 02/12): Pix (devolve o QR)
//     ou cartão (o número do cartão nunca passa por aqui: chega só o token gerado
//     pelo formulário do próprio Mercado Pago no navegador)
//  4. registra a resposta (registrar_pagamento_mp): cartão aprovado já vira "pago";
//     o Pix fica aguardando o aviso (mp-webhook).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cepOrigemDe, corpoOrder, cors, cotar, emailsEmSegundoPlano, lerConfigEnvio, lerOrder, motivoMP, opcoesPermitidas, resposta, soDig } from '../_shared/loja.mjs';
import { cpfValido } from '../_shared/envio.mjs';

const URL_SB = Deno.env.get('SUPABASE_URL')!;
const sb = createClient(URL_SB, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cfgFrete = (servicos: number[], cepPainel?: string) => ({
  meToken: Deno.env.get('ME_TOKEN'), meAmbiente: Deno.env.get('ME_AMBIENTE') || 'sandbox',
  cepOrigem: cepOrigemDe({ remetente: { cep: cepPainel } }, Deno.env.get('ME_CEP_ORIGEM')), contato: Deno.env.get('ME_CONTATO'),
  servicos: servicos.length ? servicos : Deno.env.get('ME_SERVICOS'),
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
    const { itens, cupom, cliente, entrega, servico_id, total_visto, pagamento, cartao, opcoes } = await req.json();
    if (pagamento !== 'pix' && pagamento !== 'cartao') return resposta(400, { erro: 'Escolha Pix ou cartão.' }, cab);
    if (pagamento === 'cartao' && !cartao?.token) return resposta(400, { erro: 'Os dados do cartão não chegaram. Preencha o cartão de novo.' }, cab);
    // o Melhor Envio recusa a etiqueta com CPF inválido (visto no sandbox 03/12): barra aqui, antes de cobrar
    if (!cpfValido(cliente?.cpf)) return resposta(400, { erro: 'Confira o CPF: os números digitados não formam um CPF válido.' }, cab);

    // 1) orçamento e frete, de novo, aqui no servidor
    const { data: orc, error: eOrc } = await sb.rpc('orcar_carrinho', { p_itens: itens, p_cupom: cupom || null, p_email: cliente?.email || null });
    if (eOrc) return resposta(400, { erro: eOrc.message }, cab);
    const cep = soDig(entrega?.cep);
    if (cep.length !== 8) return resposta(400, { erro: 'O CEP precisa ter 8 números.' }, cab);
    const env = await lerConfigEnvio(sb);
    const pedidas = opcoesPermitidas(opcoes, env.opcionais);
    const cot = await cotar(cep, orc, cfgFrete(env.servicos, env.remetente?.cep), fetch, pedidas);
    // na tabela (estimativa) não há opcionais: não grava o que não foi cobrado
    const extras = cot.estimativa ? { aviso: false, mao_propria: false } : pedidas;
    if (cot.erro) return resposta(422, { erro: cot.erro }, cab);
    // 16/12: sempre pela escolha da pessoa (o "Frete a combinar" está em toda lista e não pode entrar sozinho)
    const op = cot.opcoes.find((o: { id: string }) => o.id === String(servico_id));
    if (!op) return resposta(409, { codigo: 'frete_mudou', erro: 'O frete mudou desde o cálculo. Escolha a entrega de novo.', opcoes: cot.opcoes }, cab);
    // nunca cobrar valor diferente do que o cliente viu na tela (preço, cupom ou frete mudaram no meio)
    const total = Math.round((Number(orc.base) + Number(op.valor)) * 100) / 100;
    if (total_visto != null && Math.abs(Number(total_visto) - total) > 0.01) {
      return resposta(409, { codigo: 'valor_mudou', erro: `O valor do pedido mudou para R$ ${total.toFixed(2).replace('.', ',')} (preço, cupom ou frete). Confira o resumo e confirme de novo.`, opcoes: cot.opcoes }, cab);
    }

    // 2) pedido
    const { data: ped, error: ePed } = await sb.rpc('criar_pedido_site', {
      p_itens: itens, p_cupom: cupom || '', p_cliente: cliente,
      p_entrega: { ...entrega, servico: { id: op.id, nome: op.nome, empresa: op.empresa, prazo: op.prazo, estimativa: !!cot.estimativa, opcoes: op.a_combinar ? {} : extras, em_maos: !!op.em_maos, a_combinar: !!op.a_combinar } },
      p_frete: op.valor, p_pagamento: pagamento === 'pix' ? 'Pix' : 'Cartão',
    });
    if (ePed) return resposta(400, { erro: ePed.message }, cab);
    pedido = ped;

    // 3) pagamento: uma order com um pagamento só
    const r = await fetch('https://api.mercadopago.com/v1/orders', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': `benni-${ped.id}-${pagamento}` },
      body: JSON.stringify(corpoOrder({ pedido: ped, cliente, pagamento, cartao })),
      signal: AbortSignal.timeout(20000),
    });
    const resp = await r.json().catch(() => ({}));
    // cartão recusado pode voltar como erro HTTP com a order dentro (status "failed")
    const o = resp?.id ? resp : (resp?.data?.id ? resp.data : null);
    if (!o) {
      console.error('[checkout] Mercado Pago recusou a criação:', r.status, JSON.stringify(resp).slice(0, 800));
      const det = String(resp?.errors?.[0]?.code || resp?.message || r.status).slice(0, 200);
      await sb.rpc('registrar_pagamento_mp', { p_pedido: ped.id, p_mp_id: `falha-${ped.id}`, p_status: 'cancelled', p_detalhe: det, p_valor: ped.total, p_metodo: pagamento });
      const msg = pagamento === 'cartao' ? 'O Mercado Pago não aceitou os dados do cartão. Confira e tente de novo, ou pague com Pix.' : 'Não deu para gerar o Pix agora. Tente de novo em instantes.';
      return resposta(502, { erro: msg, detalhe: det }, cab);
    }
    const l = lerOrder(o);

    // 4) registra o que o Mercado Pago respondeu (cartão costuma vir decidido na hora)
    const { data: resultado } = await sb.rpc('registrar_pagamento_mp', {
      p_pedido: ped.id, p_mp_id: l.mpId, p_status: l.status, p_detalhe: l.detalhe,
      p_valor: l.valor, p_metodo: l.metodo || pagamento,
    });

    if (l.status === 'approved') emailsEmSegundoPlano(sb, (k) => Deno.env.get(k));   // "Pedido confirmado" (cartão)
    const base = { pedido: { id: ped.id, chave: ped.chave, total: ped.total }, status: l.status, resultado };
    if (pagamento === 'pix') {
      if (!l.pix?.copia_cola) {
        console.error('[checkout] order de Pix sem QR:', JSON.stringify(o).slice(0, 800));
        return resposta(502, { erro: 'Não deu para gerar o Pix agora. Tente de novo em instantes.', detalhe: l.statusOrder }, cab);
      }
      return resposta(200, { ...base, pix: l.pix }, cab);
    }
    if (l.status === 'rejected' || l.status === 'cancelled') return resposta(200, { ...base, erro: motivoMP(l.detalhe) }, cab);
    if (l.status !== 'approved') return resposta(200, { ...base, aviso: motivoMP(l.detalhe) }, cab);
    return resposta(200, base, cab);
  } catch (e) {
    console.error('[checkout] falhou:', e, 'pedido:', pedido?.id);
    return resposta(500, {
      erro: pedido ? `Seu pedido #${pedido.id} foi criado, mas não conseguimos confirmar o pagamento. Não pague de novo: fale com a gente pelo WhatsApp.`
                   : 'Não deu para fechar a compra agora. Tente de novo em instantes ou fale com a gente pelo WhatsApp.',
    }, cab);
  }
});
