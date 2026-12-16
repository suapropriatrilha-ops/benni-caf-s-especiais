/* =====================================================================
   Benni · camada de dados (01/12/2026)

   Duas "tomadas" para o mesmo protótipo:
   • DEMONSTRAÇÃO (padrão): tudo como sempre foi, no localStorage do aparelho.
   • BANCO: lê e grava no Supabase. Liga sozinha quando BANCO_CFG tem url e chave.
     Para apresentar com dados de exemplo mesmo com o banco ligado: ?modo=demo

   Como funciona no modo banco: as telas continuam mexendo no objeto D e
   chamando salvar(), igual à demonstração. O salvar() compara D com a última
   versão vinda do banco, manda só o que mudou (na ordem certa por causa das
   chaves estrangeiras), sobe fotos novas para o Storage e relê tudo. Se o
   banco recusar, mostra o motivo em português e volta a tela para o que está
   gravado de verdade.

   Fica de fora do banco, de propósito, nesta fase:
   • carrinho e "sessão" do visitante: continuam no aparelho;
   • compra, pagamento pelo QR, clube e Minha conta: viram fase 2 (Mercado
     Pago e funções do servidor). No modo banco eles avisam e apontam o WhatsApp.
   ===================================================================== */

/* Preencher quando o projeto Supabase existir (Settings › API).
   A chave aqui é a PUBLICÁVEL (anon/publishable), que é pública por natureza.
   Nunca colocar a service_role/secret neste arquivo. */
const BANCO_CFG = { url: 'https://zzdwukfjpnrppuzfxafu.supabase.co', chave: 'sb_publishable_bN_QRmb04DdjWQPjcJHoKg_RNvYGE8E' };
/* Chave PÚBLICA do Mercado Pago (Credenciais › Public key). Liga o formulário de cartão.
   Vazia = o site oferece só Pix. Nunca colocar aqui o Access Token. */
const MP_PUBLICA = 'APP_USR-7ed26bc2-f57f-43db-aca0-1300468e7e57';

window.Banco = (() => {
  const forcaDemo = /[?&]modo=demo\b/.test(location.search);
  const ligado = () => !!(BANCO_CFG.url && BANCO_CFG.chave) && !forcaDemo;
  const LS_LOCAL = 'benni_banco_local';           // carrinho e sessão do visitante
  const BUCKET = 'fotos';

  let sb = null;          // cliente Supabase
  let admin = false;      // a sessão atual é do dono?
  let snap = null;        // projeção do que está gravado no banco
  let fila = Promise.resolve();
  let entrarErro = '', entrarAviso = '', novaSenha = false, trocaObrigatoria = false, entrarEmail = '';

  /* ---------------- utilidades ---------------- */
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const num = v => v == null ? null : Number(v);
  const dataLocal = iso => { const d = new Date(iso); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const meioDia = d => d ? new Date(d + 'T12:00:00').toISOString() : null;
  const inicioMes = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
  const vazio = v => v == null || v === '' ? null : v;
  const numKeys = o => o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v)])) : null;

  /* Id novo no formato que o banco aceita (clientes, lançamentos e posts são uuid). */
  function novoId(prefixo) { return ligado() ? uuid() : prefixo + Date.now().toString(36); }

  /* ---------------- erro em português ----------------
     Distingue: sem conexão · sem permissão · estrutura que não existe ·
     regra do banco (a mensagem já vem em português das funções) · o resto cru. */
  function erroHumano(e) {
    const m = String(e && (e.message || e.error_description || e) || '');
    const cod = e && e.code;
    if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(m) && !cod) return 'Sem conexão com o banco agora. Confira a internet e tente de novo.';
    if (cod === 'PGRST205' || cod === '42P01' || /schema cache|does not exist/i.test(m)) return 'O banco ainda não tem essa parte criada (' + m + '). Avise quem cuida do site.';
    if (cod === '42501' || /permission denied|row-level security/i.test(m)) return 'Esta conta não tem permissão para isso. Entre no painel com a conta do dono.';
    if (cod === '23505') return /email/i.test(m) ? 'Já existe um cadastro com esse e-mail.' : /cupons/i.test(m) ? 'Já existe um cupom com esse código.' : 'Já existe um registro igual a esse.';
    if (cod === '23503') return 'Esse item está ligado a outro registro e não pode ser removido ou trocado assim (' + m + ').';
    if (cod === '23514') {
      if (/clientes_um_contato/.test(m)) return 'Informe pelo menos um jeito de falar com o cliente: telefone, e-mail ou Instagram.';
      if (/email/.test(m)) return 'Esse e-mail parece incompleto. Confira e tente de novo.';
      if (/cupons_porcentagem/.test(m)) return 'Desconto em porcentagem vai até 100%.';
      if (/cor/.test(m)) return 'A cor do rótulo precisa ser uma cor válida.';
      return 'O banco recusou um dos valores (' + m + ').';
    }
    if (cod === 'P0001' || cod === 'P0002') return m;          // mensagens das funções, já em português
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha não conferem.';
    if (/Email not confirmed/i.test(m)) return 'Este e-mail ainda não foi confirmado. Abra o link que chegou por e-mail.';
    if (/rate limit|too many/i.test(m)) return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.';
    if (/Payload too large|exceeded the maximum allowed size/i.test(m)) return 'A foto é grande demais (máximo 5 MB).';
    return m || 'Algo deu errado e o banco não disse o motivo.';
  }

  /* ---------------- carregar a biblioteca ---------------- */
  function carregaLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise((ok, falha) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
      s.onload = ok; s.onerror = () => falha(new Error('Failed to fetch: biblioteca do Supabase'));
      document.head.appendChild(s);
    });
  }

  /* ---------------- banco → D ---------------- */
  async function ler(tabela, q) {
    const { data, error } = await q;
    if (error) { error.message = `[${tabela}] ` + error.message; throw error; }
    return data || [];
  }

  async function carregar() {
    const pub = await Promise.all([
      ler('conteudo_site', sb.from('conteudo_site').select('*').eq('id', 1)),
      ler('planos', sb.from('planos').select('*')),
      ler('produtores', sb.from('produtores').select('*').order('ordem')),
      ler('cafes', sb.from('cafes').select('*').order('ordem').order('criado_em')),
      ler('cafe_do_mes', sb.from('cafe_do_mes').select('*').lte('mes', inicioMes()).order('mes', { ascending: false }).limit(1)),
      ler('instagram_posts', sb.from('instagram_posts').select('*').order('ordem').order('data', { ascending: false })),
    ]);
    const [site, planos, produtores, cafes, cdm, posts] = pub;
    let priv = [[], [], [], [], [], [], [], [], [], []];
    if (admin) priv = await Promise.all([
      ler('clientes', sb.from('clientes').select('*').order('criado_em')),
      ler('assinaturas', sb.from('assinaturas').select('*').order('criado_em')),
      ler('cupons', sb.from('cupons').select('*').order('criado_em', { ascending: false })),
      ler('pedidos', sb.from('pedidos').select('*, pedido_itens(*)').order('id', { ascending: false })),
      ler('avise_me', sb.from('avise_me').select('*').is('avisado_em', null)),
      ler('lancamentos', sb.from('lancamentos').select('*').order('data', { ascending: false }).order('criado_em', { ascending: false })),
      ler('estoque_movimentos', sb.from('estoque_movimentos').select('*').order('criado_em', { ascending: false }).limit(3000)),
      ler('pagamentos_mp', sb.from('pagamentos_mp').select('*').neq('problema', '').order('recebido_em', { ascending: false }).limit(30)),
      ler('envios', sb.from('envios').select('*').order('criado_em', { ascending: false })),
      ler('estoque_verde_movimentos', sb.from('estoque_verde_movimentos').select('*').order('criado_em', { ascending: false }).limit(1000)),
    ]);
    const [clientes, assinaturas, cupons, pedidos, avise, lanc, movs, pagProb, envios, verdeMovs] = priv;
    /* etiqueta ativa de cada pedido (a mais nova que não foi cancelada nem expirou) */
    const envioDe = id => { const e = envios.find(x => Number(x.pedido_id) === Number(id) && x.status !== 'cancelada' && x.status !== 'expirada'); return e ? { meId: e.me_id, status: e.status, preco: num(e.preco), servico: e.servico_nome || '', rastreio: e.rastreio || '', rastreioUrl: e.rastreio_url || '', credito: e.credito || null, criadoEm: e.criado_em || null } : null; };

    if (!site.length) throw Object.assign(new Error('conteudo_site está vazio: as migrations de dados iniciais não rodaram.'), { code: 'PGRST205' });
    const s = site[0], dados = s.dados || {};
    const igCfg = dados.instagram_cfg || {};
    const local = (() => { try { return JSON.parse(localStorage.getItem(LS_LOCAL)) || {}; } catch (e) { return {}; } })();

    const novo = {
      v: 1,
      site: (() => { const x = { ...dados }; delete x.instagram_cfg; delete x.instagram_mostrar_no_site; return x; })(),
      planos: Object.fromEntries(planos.map(p => [p.id, { nome: p.nome, desc: p.descricao, precos: numKeys(p.precos) }])),
      produtores: produtores.map(p => ({ id: p.id, nome: p.nome, fazenda: p.fazenda, cidade: p.cidade, historia: p.historia, foto: p.foto })),
      cafes: cafes.map(c => ({
        id: c.id, nome: c.nome, produtor: c.produtor_id || '', regiao: c.regiao, altitude: c.altitude, variedade: c.variedade,
        processo: c.processo, torra: c.torra, sca: c.sca, perfil: c.perfil, unidade: c.unidade || undefined, notas: c.notas || [],
        descricao: c.descricao, preco: num(c.preco), ...(c.precos ? { precos: numKeys(c.precos) } : {}), ...(c.ficha ? { ficha: c.ficha } : {}),
        estoque: c.estoque, estoqueVerde: c.estoque_verde || 0, ativo: c.ativo, destaque: c.destaque, cor: c.cor, foto: c.foto,
        apresentacao: c.apresentacao || null, harmoniza: c.harmonizacao || { combina: [], dicas: [] },
        etiqueta: c.etiqueta || { conteudo: '', validade: '6 meses após a data de torra' },
      })),
      cafeDoMes: cdm[0] ? cdm[0].cafe_id : (cafes[0] && cafes[0].id) || null,
      clientes: clientes.map(c => ({
        id: c.id, nome: c.nome, email: c.email || '', telefone: c.telefone || '', cpf: c.cpf || '', instagram: c.instagram || '', origem: c.origem, origemDetalhe: c.origem_detalhe || '',
        cidade: c.cidade, uf: c.uf, cep: c.cep, endereco: c.endereco, obs: c.obs, desde: c.criado_em, freteGratis: !!c.frete_gratis,
      })),
      assinaturas: assinaturas.map(a => ({
        id: a.id, clienteId: a.cliente_id, plano: a.plano_id, qtd: a.qtd, cafeId: a.cafe_id, moagem: a.moagem,
        situacao: a.situacao, proxima: meioDia(a.proxima), desde: a.criado_em,
      })),
      cupons: cupons.map(c => ({
        codigo: c.codigo, tipo: c.tipo, valor: num(c.valor), validade: c.validade, limite: c.limite, usos: c.usos,
        ativo: c.ativo, primeira: c.primeira, embalagem: c.embalagem, cafeId: c.cafe_id || '',
      })),
      pedidos: pedidos.map(p => ({
        id: Number(p.id), clienteId: p.cliente_id, data: p.criado_em,
        itens: (p.pedido_itens || []).sort((a, b) => a.id - b.id).map(i => ({ id: i.id, moidoEm: i.moido_em || null, cafeId: i.cafe_id, qtd: i.qtd, moagem: i.moagem, ...(i.peso ? { peso: i.peso } : {}), ...(i.sabor_id ? { sabor: i.sabor_id } : {}), preco: num(i.preco_unit) })),
        subtotal: num(p.subtotal), desconto: num(p.desconto), frete: num(p.frete), total: num(p.total),
        status: p.status, pagamento: p.pagamento, origem: p.origem, canal: p.canal || '', obs: p.obs || '', rastreio: p.rastreio, cupom: p.cupom_codigo,
        entrega: p.entrega || null, chave: p.chave || '', envio: envioDe(p.id), pagoEm: p.pago_em || null, mpId: p.mp_pagamento_id || '',
      })),
      aviseMe: avise.map(a => ({ cafeId: a.cafe_id, email: a.email })),
      lancamentos: lanc.map(l => ({
        id: l.id, data: meioDia(l.data), tipo: l.tipo, ...(l.tipo === 'entrada' ? { canal: l.canal, clienteId: l.cliente_id, nome: l.nome, pagamento: l.pagamento || '' } : { categoria: l.categoria }),
        itens: (l.itens || []).map(i => ({ cafeId: i.cafe_id, qtd: i.qtd })), valor: num(l.valor), descricao: l.descricao, ...(l.resumo ? { resumo: true } : {}),
      })),
      estoqueMov: movs.map(m => ({ id: 'b' + m.id, data: m.criado_em, cafeId: m.cafe_id, qtd: m.qtd, motivo: m.motivo, ref: m.ref })),
      verdeMov: (verdeMovs || []).map(m => ({ id: 'v' + m.id, data: m.criado_em, cafeId: m.cafe_id, qtd: m.qtd, motivo: m.motivo, ref: m.ref })), /* 16/12: café verde, só controle */
      instagram: {
        conectado: igCfg.conectado ?? true, mostrarNoSite: igCfg.mostrarNoSite ?? dados.instagram_mostrar_no_site ?? true,
        ultimaSinc: igCfg.ultimaSinc || new Date().toISOString(),
        catalogo: igCfg.catalogo || Object.fromEntries(cafes.map(c => [c.id, c.ativo && c.estoque > 0])),
        posts: posts.map(p => ({ id: p.id, img: p.img, legenda: p.legenda, curtidas: 0, comentarios: 0, data: meioDia(p.data), noSite: p.no_site, cafeId: p.cafe_id || '' })),
      },
      carrinho: Array.isArray(local.carrinho) ? local.carrinho : [],
      alertasPagamento: (pagProb || []).map(a => ({ pedidoId: a.pedido_id, mpId: a.mp_id, problema: a.problema, data: a.recebido_em })),
      sessao: null,
      proxPedido: 0,
    };
    if (typeof s.frete_gratis !== 'undefined') FRETE_GRATIS = Number(s.frete_gratis);
    D = novo;
    snap = projetar(D);
  }

  /* ---------------- D → linhas do banco ----------------
     Cada tabela: chave, quais operações o painel pode fazer e como vira linha. */
  const TABELAS = [
    { t: 'produtores', k: 'id', ops: 'iu', lista: d => d.produtores,
      linha: p => ({ id: p.id, nome: p.nome, fazenda: p.fazenda || '', cidade: p.cidade || '', historia: p.historia || '', foto: p.foto || null }) },
    { t: 'cafes', k: 'id', ops: 'iu', lista: d => d.cafes,       // estoque fica de fora: só muda por movimento
      linha: c => ({ id: c.id, nome: c.nome, perfil: c.perfil, produtor_id: vazio(c.produtor), regiao: c.regiao || '', altitude: c.altitude || '',
        variedade: c.variedade || '', processo: c.processo || '', torra: c.torra || '', sca: c.sca ?? null, notas: c.notas || [],
        descricao: c.descricao || '', unidade: c.unidade || null, preco: c.preco, precos: c.precos || null, ficha: c.ficha || null,
        foto: c.foto || null, cor: c.cor, ativo: !!c.ativo, destaque: !!c.destaque,
        apresentacao: c.apresentacao || null, harmonizacao: c.harmoniza || null, etiqueta: c.etiqueta || null }) },
    { t: 'clientes', k: 'id', ops: 'iu', lista: d => d.clientes,
      linha: c => ({ id: c.id, nome: c.nome, email: vazio(String(c.email || '').trim()), telefone: vazio(c.telefone), instagram: vazio(c.instagram),
        origem: c.origem || 'site', origem_detalhe: c.origemDetalhe || '', cidade: c.cidade || '', uf: c.uf || '', cep: c.cep || '', endereco: c.endereco || '', obs: c.obs || '', frete_gratis: !!c.freteGratis }) },
    { t: 'cupons', k: 'codigo', ops: 'iud', lista: d => d.cupons,
      linha: c => ({ codigo: c.codigo, tipo: c.tipo, valor: c.valor, validade: c.validade || null, limite: c.limite ?? null, usos: c.usos || 0,
        ativo: !!c.ativo, primeira: !!c.primeira, embalagem: !!c.embalagem, cafe_id: c.cafeId || null }) },
    { t: 'cafe_do_mes', k: 'mes', ops: 'iu', lista: d => d.cafeDoMes ? [{ mes: inicioMes(), cafe_id: d.cafeDoMes }] : [],
      linha: x => x },
    { t: 'instagram_posts', k: 'id', ops: 'iud', lista: d => (d.instagram && d.instagram.posts) || [],
      linha: p => ({ id: p.id, img: p.img, legenda: p.legenda || '', cafe_id: vazio(p.cafeId), no_site: !!p.noSite, data: dataLocal(p.data || Date.now()) }) },
    { t: 'conteudo_site', k: 'id', ops: 'u', lista: d => [{ id: 1, site: d.site, ig: d.instagram }],
      linha: x => ({ id: 1, dados: { ...x.site, instagram_cfg: x.ig ? { conectado: x.ig.conectado, mostrarNoSite: x.ig.mostrarNoSite, catalogo: x.ig.catalogo, ultimaSinc: x.ig.ultimaSinc } : {} } }) },
    { t: 'planos', k: 'id', ops: 'u', lista: d => Object.entries(d.planos || {}).map(([id, p]) => ({ id, ...p })),
      linha: p => ({ id: p.id, precos: p.precos }) },
    { t: 'assinaturas', k: 'id', ops: 'u', lista: d => d.assinaturas,
      linha: a => ({ id: a.id, situacao: a.situacao, proxima: a.proxima ? dataLocal(a.proxima) : null, qtd: a.qtd, cafe_id: a.cafeId || null, moagem: a.moagem }) },
    { t: 'pedidos', k: 'id', ops: 'u', lista: d => d.pedidos,
      linha: p => ({ id: p.id, status: p.status, rastreio: p.rastreio || '' }) },
    { t: 'lancamentos', k: 'id', ops: 'iud', lista: d => d.lancamentos || [],
      linha: l => ({ id: l.id, data: dataLocal(l.data), tipo: l.tipo, canal: l.tipo === 'entrada' ? l.canal : null, categoria: l.tipo === 'saida' ? l.categoria : null,
        cliente_id: l.tipo === 'entrada' ? (l.clienteId || null) : null, nome: l.nome || '', itens: (l.itens || []).map(i => ({ cafe_id: i.cafeId, qtd: i.qtd })),
        valor: l.valor, pagamento: l.tipo === 'entrada' ? (l.pagamento || null) : null, descricao: l.descricao || '', resumo: !!l.resumo }) },
    { t: 'estoque_movimentos', k: 'id', ops: 'i', lista: d => d.estoqueMov || [],   // só entra; corrige-se com outro movimento
      linha: m => ({ id: m.id, cafe_id: m.cafeId, qtd: m.qtd, motivo: m.motivo, ref: m.ref || '' }), semId: true },
    { t: 'avise_me', k: 'chave', ops: 'i', publico: true, lista: d => (d.aviseMe || []).map(a => ({ ...a, chave: a.cafeId + '|' + String(a.email).toLowerCase() })),
      linha: a => ({ chave: a.chave, cafe_id: a.cafeId, email: String(a.email).trim() }), semId: true, ignoraRepetido: true },
  ];

  function projetar(d) {
    const p = {};
    for (const T of TABELAS) {
      const m = new Map();
      for (const x of (T.lista(d) || [])) { const l = T.linha(x); m.set(String(l[T.k]), JSON.stringify(l)); }
      p[T.t] = m;
    }
    return p;
  }

  /* ---------------- fotos novas (data:) → Storage ---------------- */
  async function sobeFoto(dataUrl, pasta) {
    const blob = await (await fetch(dataUrl)).blob();
    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
    const caminho = `${pasta}/${uuid()}.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(caminho, blob, { contentType: blob.type, upsert: false });
    if (error) throw error;
    return sb.storage.from(BUCKET).getPublicUrl(caminho).data.publicUrl;
  }
  async function sobeFotos() {
    const eh = v => typeof v === 'string' && v.startsWith('data:');
    for (const c of D.cafes) if (eh(c.foto)) c.foto = await sobeFoto(c.foto, 'cafes');
    for (const p of D.produtores) if (eh(p.foto)) p.foto = await sobeFoto(p.foto, 'produtores');
    if (eh(D.site.heroFoto)) D.site.heroFoto = await sobeFoto(D.site.heroFoto, 'site');
    for (const p of (D.instagram && D.instagram.posts) || []) if (eh(p.img)) p.img = await sobeFoto(p.img, 'instagram');
  }

  /* ---------------- empurrar o que mudou ---------------- */
  async function empurrar() {
    if (admin) await sobeFotos();
    const agora = projetar(D);
    let mudou = false;
    for (const T of TABELAS) {
      if (!admin && !T.publico) continue;           // visitante só grava o avise-me
      const antes = snap[T.t], depois = agora[T.t];
      const ins = [], upd = [], del = [];
      for (const [k, v] of depois) { if (!antes.has(k)) ins.push(JSON.parse(v)); else if (antes.get(k) !== v) upd.push(JSON.parse(v)); }
      for (const k of antes.keys()) if (!depois.has(k)) del.push(k);
      const limpa = l => { const x = { ...l }; if (T.semId) { delete x.id; delete x.chave; } return x; };

      if (ins.length && T.ops.includes('i')) {
        mudou = true;
        for (const l of ins) {                        // um a um: o erro aponta o registro certo
          const { error } = await sb.from(T.t).insert(limpa(l));
          if (error && !(T.ignoraRepetido && error.code === '23505')) throw error;
        }
      }
      if (upd.length && T.ops.includes('u')) {
        mudou = true;
        for (const l of upd) {
          const x = limpa(l); const chave = x[T.k];
          if (T.t === 'cafe_do_mes') { const { error } = await sb.from(T.t).upsert(x); if (error) throw error; continue; }
          delete x[T.k];
          const { error } = await sb.from(T.t).update(x).eq(T.k, chave);
          if (error) throw error;
        }
      }
      if (del.length && T.ops.includes('d')) {
        mudou = true;
        for (const k of del) { const { error } = await sb.from(T.t).delete().eq(T.k, k); if (error) throw error; }
      }
    }
    return mudou;
  }

  function guardaLocal() {
    try { localStorage.setItem(LS_LOCAL, JSON.stringify({ carrinho: D.carrinho || [] })); } catch (e) { }
  }

  const editando = () => { const a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('#app'); };

  /* salvar() do modo banco. Devolve true na hora (a tela segue) e grava em fila. */
  function salvar() {
    guardaLocal();
    if (!snap) return true;
    fila = fila.then(async () => {
      try {
        const mudou = await empurrar();
        if (mudou) { await carregar(); if (!editando()) render(); }
      } catch (e) {
        console.error('[Benni] gravação recusada:', e);
        toast('Não deu para gravar: ' + erroHumano(e));
        try { await carregar(); } catch (e2) { console.error(e2); }
        render();
      }
    });
    return true;
  }

  /* Ação que mexe em mais de uma tabela (venda + estoque, apagar venda, ajuste, situação do pedido):
     vai para a função do servidor, que grava tudo ou nada. Entra na mesma fila das gravações, então
     espera o que estava pendente. Devolve true quando deu certo (e a tela já foi relida). */
  /* acaoDados (08/12): igual a acao, mas devolve o que a função respondeu ({ ok, dados }) */
  function acaoDados(fn, args) {
    return new Promise(ok => {
      fila = fila.then(async () => {
        try {
          const { data, error } = await sb.rpc(fn, args);
          if (error) throw error;
          await carregar(); render(); ok({ ok: true, dados: data });
        } catch (e) {
          console.error('[Benni] ação recusada:', fn, e);
          toast('Não deu para gravar: ' + erroHumano(e));
          try { await carregar(); } catch (e2) { console.error(e2); }
          render(); ok({ ok: false, erro: erroHumano(e) });
        }
      });
    });
  }
  function acao(fn, args) {
    return new Promise(ok => {
      fila = fila.then(async () => {
        try {
          const { error } = await sb.rpc(fn, args);
          if (error) throw error;
          await carregar(); render(); ok(true);
        } catch (e) {
          console.error('[Benni] ação recusada:', fn, e);
          toast('Não deu para gravar: ' + erroHumano(e));
          try { await carregar(); } catch (e2) { console.error(e2); }
          render(); ok(false);
        }
      });
    });
  }

  /* Funções da loja no servidor (frete, checkout). Devolve o JSON da resposta;
     resposta de erro vira exceção com a mensagem do servidor em .message e o corpo em .dados. */
  async function funcao(nome, corpo) {
    let r;
    try {
      r = await fetch(`${BANCO_CFG.url}/functions/v1/${nome}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: BANCO_CFG.chave }, body: JSON.stringify(corpo),
      });
    } catch (e) {
      console.error('[Benni] função', nome, 'sem resposta:', e);
      throw Object.assign(new Error('Sem conexão com a loja agora. Confira sua internet e tente de novo.'), { dados: {} });
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error('[Benni] função', nome, 'recusou:', r.status, d);
      throw Object.assign(new Error(d.erro || `A loja respondeu com erro ${r.status}. Tente de novo em instantes.`), { status: r.status, dados: d });
    }
    return d;
  }
  /* Funções do painel no servidor (etiquetas do Melhor Envio): iguais a funcao, mas
     com o token da sessão do dono, que a função confere em public.admins. */
  async function funcaoAdmin(nome, corpo) {
    const { data } = await sb.auth.getSession();
    const token = data && data.session && data.session.access_token;
    if (!token) throw Object.assign(new Error('A sessão do painel expirou. Entre de novo.'), { status: 401, dados: {} });
    let r;
    try {
      r = await fetch(`${BANCO_CFG.url}/functions/v1/${nome}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: BANCO_CFG.chave, Authorization: 'Bearer ' + token }, body: JSON.stringify(corpo),
      });
    } catch (e) {
      console.error('[Benni] função', nome, 'sem resposta:', e);
      throw Object.assign(new Error('Sem conexão com o servidor agora. Confira a internet e tente de novo.'), { dados: {} });
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error('[Benni] função', nome, 'recusou:', r.status, d);
      throw Object.assign(new Error(d.erro || `O servidor respondeu com erro ${r.status}. Tente de novo em instantes.`), { status: r.status, dados: d });
    }
    return d;
  }
  /* Relê tudo do banco e redesenha (depois de uma ação feita fora do banco, como gerar etiqueta).
     Entra na fila das gravações para não atropelar o que estava pendente. */
  function recarregar() {
    return new Promise(ok => {
      fila = fila.then(async () => {
        try { await carregar(); } catch (e) { console.error('[Benni] releitura falhou:', e); toast('Não deu para reler os dados: ' + erroHumano(e)); }
        render(); ok();
      });
    });
  }
  /* "Já pagou?": o cliente consulta o próprio pedido com número + chave (sem login) */
  async function statusPedido(id, chave) {
    const { data, error } = await sb.rpc('status_pedido_site', { p_id: Number(id), p_chave: chave });
    if (error) throw error;
    return data;
  }

  /* Funções públicas do banco (Minha conta). Sem token/código certo não devolvem nada. */
  async function publica(nome, args) {
    const { data, error } = await sb.rpc(nome, args);
    if (error) { console.error('[Benni] rpc', nome, error); throw new Error(erroHumano(error)); }
    return data;
  }

  /* histórico de uma etiqueta (página do pedido no painel): lido só quando a página abre */
  async function eventosEnvio(meId) {
    const { data, error } = await sb.from('envio_eventos').select('status, origem, recebido_em').eq('me_id', meId).order('recebido_em');
    if (error) { console.error('[Benni] envio_eventos', error); throw new Error(erroHumano(error)); }
    return data || [];
  }

  /* ---------------- painel: entrar, sair, senha ---------------- */
  async function confereAdmin() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { admin = false; return false; }
    /* 08/12 (Edu): conta marcada para trocar a senha só passa pela tela "Senha nova".
       Pergunta antes de sou_admin, porque o banco recusa a conta marcada como dona
       até a senha mudar (a marca desliga sozinha por gatilho no Auth). */
    const r = await sb.rpc('preciso_trocar_senha');
    if (r.error) throw r.error;
    if (r.data === true) { novaSenha = true; trocaObrigatoria = true; admin = false; return false; }
    const { data, error } = await sb.rpc('sou_admin');
    if (error) throw error;
    admin = data === true;
    return admin;
  }

  async function entrar(form) {
    entrarErro = ''; entrarAviso = '';
    const email = form.email.value.trim(), senha = form.senha.value;
    entrarEmail = email;
    const { error } = await sb.auth.signInWithPassword({ email, password: senha });
    if (error) { entrarErro = erroHumano(error); return render(); }
    try {
      if (!(await confereAdmin())) {
        if (trocaObrigatoria) return render();
        await sb.auth.signOut();
        entrarErro = 'Esta conta entrou, mas não tem acesso ao painel. Peça para liberarem o e-mail ' + email + '.';
        return render();
      }
      await carregar();
      ADM_LOGADO = true; render();
    } catch (e) { entrarErro = erroHumano(e); render(); }
  }

  async function esqueci(form) {
    entrarErro = ''; entrarAviso = '';
    const email = form.email.value.trim();
    entrarEmail = email;
    if (!email) { entrarErro = 'Escreva o e-mail da conta e clique de novo em "Esqueci a senha".'; return render(); }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/' });
    if (error) entrarErro = erroHumano(error);
    else entrarAviso = 'Se esse e-mail tiver conta, chega em instantes um link para criar uma senha nova.';
    render();
  }

  async function trocarSenha(form) {
    entrarErro = '';
    const s = form.senha.value;
    if (s.length < 8) { entrarErro = 'A senha nova precisa ter pelo menos 8 caracteres.'; return render(); }
    if (s !== form.senha2.value) { entrarErro = 'As duas senhas não são iguais. Digite de novo.'; return render(); }
    const { error } = await sb.auth.updateUser({ password: s });
    if (error) { entrarErro = /same|different/i.test(error.message || '') ? 'A senha nova precisa ser diferente da atual.' : erroHumano(error); return render(); }
    novaSenha = false; trocaObrigatoria = false; /* a marca no banco desliga pelo gatilho da troca */
    try { if (await confereAdmin()) { await carregar(); ADM_LOGADO = true; } } catch (e) { entrarErro = erroHumano(e); }
    toast('Senha nova salva.'); render();
  }

  async function sair() {
    await sb.auth.signOut();
    admin = false; ADM_LOGADO = false; novaSenha = false; trocaObrigatoria = false;
    try { await carregar(); } catch (e) { }
    toast('Você saiu do painel.'); location.hash = '#/sala-de-torra'; render();
  }

  /* Tela de entrada do painel no modo banco. */
  function telaEntrar() {
    const m = typeof marca === 'function' ? marca('var(--cafe)', 'var(--papel)') : '';
    const msg = (entrarErro ? `<div class="erro">${esc(entrarErro)}</div>` : '') + (entrarAviso ? `<p class="sub" style="margin:0;color:var(--oliva)">${esc(entrarAviso)}</p>` : '');
    if (novaSenha) return `<div class="entrar"><form onsubmit="event.preventDefault();Banco.trocarSenha(this)">${m}<h1>Senha nova</h1>
      <p class="sub" style="margin:0">${trocaObrigatoria ? 'Antes de entrar no painel, escolha uma senha só sua (pelo menos 8 caracteres).' : 'Escolha a senha nova do painel.'}</p>${msg}
      <label class="campo">Senha nova<input name="senha" type="password" minlength="8" required autocomplete="new-password"></label>
      <label class="campo">Repita a senha nova<input name="senha2" type="password" minlength="8" required autocomplete="new-password"></label>
      <button class="btn btn-cafe">Salvar senha</button>
      ${trocaObrigatoria ? '<button type="button" class="btn-txt" onclick="Banco.sair()">Sair</button>' : ''}</form></div>`;
    return `<div class="entrar"><form onsubmit="event.preventDefault();Banco.entrar(this)">${m}<h1>Painel do dono</h1>
      <p class="sub" style="margin:0">Acesso só para a equipe Benni.</p>${msg}
      <label class="campo">E-mail<input name="email" type="email" required autocomplete="username" value="${esc(entrarEmail)}"></label>
      <label class="campo">Senha<input name="senha" type="password" required autocomplete="current-password"></label>
      <button class="btn btn-cafe">Entrar</button>
      <button type="button" class="btn-txt" onclick="Banco.esqueci(this.form)">Esqueci a senha</button></form></div>`;
  }

  /* ---------------- partida ---------------- */
  function telaCarregando(texto) {
    $('#app').innerHTML = `<div class="wrap" style="padding:80px 0;text-align:center"><p class="sub">${esc(texto)}</p></div>`;
  }
  function telaFalha(e) {
    const motivo = erroHumano(e);
    $('#app').innerHTML = `<div class="wrap" style="padding:80px 0;max-width:36em;text-align:center">
      <h1 style="color:var(--cafe)">Não conseguimos abrir a loja agora</h1>
      <div class="erro" style="margin:18px 0;text-align:left">${esc(motivo)}</div>
      <button class="btn btn-cafe" onclick="Banco.iniciar()">Tentar de novo</button></div>`;
  }

  async function iniciar() {
    telaCarregando('Carregando os cafés…');
    try {
      await carregaLib();
      if (!sb) {
        sb = window.supabase.createClient(BANCO_CFG.url, BANCO_CFG.chave, { auth: { persistSession: true, storageKey: 'benni-auth', detectSessionInUrl: true } });
        sb.auth.onAuthStateChange((ev) => {
          if (ev === 'PASSWORD_RECOVERY') { novaSenha = true; location.hash = '#/sala-de-torra'; setTimeout(render, 0); }
          if (ev === 'SIGNED_OUT' && admin) { admin = false; ADM_LOGADO = false; setTimeout(render, 0); }
        });
      }
      await confereAdmin();
      await carregar();
      ADM_LOGADO = admin;
      render();
    } catch (e) {
      console.error('[Benni] falha ao abrir:', e);
      telaFalha(e);
    }
  }

  /* Ações de compra que dependem da fase 2. Devolve true quando barrou. */
  function fase2(oque) {
    if (!ligado()) return false;
    const w = D && D.site && D.site.whatsapp;
    toast(`${oque} pelo site ainda não está ligado. Por enquanto, fale com a gente pelo WhatsApp${w ? ' ' + w : ''}.`);
    return true;
  }

  return { ligado, iniciar, salvar, acao, acaoDados, funcao, funcaoAdmin, eventosEnvio, recarregar, publica, statusPedido, mpPublica: () => MP_PUBLICA, entrar, esqueci, trocarSenha, sair, telaEntrar, fase2, novoId, erroHumano, get admin() { return admin; } };
})();
