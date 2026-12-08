// Ações do painel do dono sobre etiquetas do Melhor Envio (03/12).
// Só para quem está em public.admins: o token da sessão vem no Authorization e é
// conferido aqui (verify_jwt = false no config.toml, como as outras funções).
// Corpo: { acao, pedidos?: number[], servico_id?, empresa? }
//   gerar · imprimir · cancelar · pagar · pagar_conferir · saldo · servicos · agencias · link
// A lógica fica em _shared/envio-acoes.mjs (testada no Node).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cors, lerConfigEnvio, resposta } from '../_shared/loja.mjs';
import { meChamar } from '../_shared/envio.mjs';
import {
  agencias, atualizarPedidos, cancelarEtiquetas, opcoesDoPedido, conferirPagamento, gerarEtiquetas, imprimirEtiquetas, linkCarrinho, pagarEtiquetas, saldo, servicos,
} from '../_shared/envio-acoes.mjs';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cfgME = () => ({ meToken: Deno.env.get('ME_TOKEN'), meAmbiente: Deno.env.get('ME_AMBIENTE') || 'sandbox', contato: Deno.env.get('ME_CONTATO') });

const dadosOuErro = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(error.message);
  return data;
};
const db = {
  dados: async (ids: number[]) => dadosOuErro(await sb.rpc('envio_dados_pedido', { p_ids: ids })) || [],
  registrar: async (r: { pedido: number; meId: string; protocolo: string; servicoId: number; servicoNome: string; preco: number }) =>
    dadosOuErro(await sb.rpc('envio_registrar', { p_pedido: r.pedido, p_me_id: r.meId, p_protocolo: r.protocolo, p_servico_id: r.servicoId, p_servico_nome: r.servicoNome, p_preco: r.preco })),
  aplicar: async (meId: string, status: string, rastreio: string, url: string, origem: string, bruto: unknown) =>
    dadosOuErro(await sb.rpc('envio_aplicar', { p_me_id: meId, p_status: status, p_rastreio: rastreio, p_rastreio_url: url, p_origem: origem, p_bruto: bruto ?? {} })),
  credito: async (meIds: string[], credito: unknown) => { dadosOuErro(await sb.rpc('envio_credito', { p_me_ids: meIds, p_credito: credito })); },
};

async function souAdmin(req: Request) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const { data: u, error } = await sb.auth.getUser(token);
  if (error || !u?.user) return false;
  const { data } = await sb.from('admins').select('user_id').eq('user_id', u.user.id).eq('trocar_senha', false).maybeSingle(); // 08/12: conta marcada para trocar a senha não entra
  return !!data;
}

Deno.serve(async (req) => {
  const cab = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' }, cab);
  if (!(await souAdmin(req))) return resposta(403, { erro: 'Só a equipe Benni pode mexer nas etiquetas. Entre no painel com a conta do dono.' }, cab);
  if (!Deno.env.get('ME_TOKEN')) return resposta(503, { erro: 'O Melhor Envio ainda não foi ligado no servidor (falta o token).' }, cab);

  try {
    const corpo = await req.json().catch(() => ({}));
    const pedidos: number[] = (Array.isArray(corpo.pedidos) ? corpo.pedidos : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 50);
    const conf = await lerConfigEnvio(sb);
    const cfg = { remetente: conf.remetente, servicos: conf.servicos, ambiente: cfgME().meAmbiente };
    const deps = { me: (m: string, c: string, b?: unknown) => meChamar(cfgME(), m, c, b), db, cfg };
    const exigePedidos = () => { if (!pedidos.length) throw Object.assign(new Error('Escolha ao menos um pedido.'), { status: 400 }); };

    switch (corpo.acao) {
      case 'gerar': exigePedidos(); return resposta(200, { resultados: await gerarEtiquetas(pedidos, deps, { servicoId: corpo.servico_id }) }, cab);
      case 'imprimir': exigePedidos(); return resposta(200, await imprimirEtiquetas(pedidos, deps), cab);
      case 'cancelar': exigePedidos(); return resposta(200, { resultados: await cancelarEtiquetas(pedidos, deps) }, cab);
      case 'pagar': exigePedidos(); return resposta(200, await pagarEtiquetas(pedidos, deps), cab);
      case 'pagar_conferir': exigePedidos(); return resposta(200, await conferirPagamento(pedidos, deps), cab);
      case 'opcoes': exigePedidos(); return resposta(200, await opcoesDoPedido(pedidos[0], deps), cab);
      case 'atualizar': exigePedidos(); return resposta(200, await atualizarPedidos(pedidos, deps), cab);
      case 'saldo': return resposta(200, await saldo(deps), cab);
      case 'servicos': return resposta(200, await servicos(deps), cab);
      case 'agencias': return resposta(200, await agencias(corpo.empresa, deps), cab);
      case 'link': return resposta(200, { url: linkCarrinho(cfg.ambiente) }, cab);
      default: return resposta(400, { erro: `Ação desconhecida: ${corpo.acao}.` }, cab);
    }
  } catch (e) {
    const st = (e as { status?: number }).status || 500;
    console.error('[envios] falhou:', e);
    return resposta(st, { erro: st === 400 ? (e as Error).message : `Não deu para concluir no servidor: ${(e as Error).message}` }, cab);
  }
});
