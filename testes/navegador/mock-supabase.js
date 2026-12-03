// Supabase falso, em memória, para testar a camada de dados no navegador.
// Imita o suficiente do supabase-js: from().select/insert/update/delete/upsert,
// filtros eq/lte/is/order/limit, rpc('sou_admin'), auth e storage.
(() => {
  const SEED = window.__SEED;              // injetado pelo teste
  const T = JSON.parse(JSON.stringify(SEED));
  window.__T = T;                          // o teste põe linhas só durante um teste
  const log = window.__log = [];
  let sessao = null, seq = 100;
  const falhas = window.__falhas = {};     // ex.: {cupons:{insert:{code:'23505',message:'...cupons_pkey'}}}
  const ouvintes = [];

  function aplicaTrigger(t, row) {
    if (t === 'estoque_movimentos') {
      row.id = ++seq; row.criado_em = new Date().toISOString();
      const c = T.cafes.find(c => c.id === row.cafe_id); c.estoque += row.qtd;
    }
    if (t === 'clientes' || t === 'lancamentos' || t === 'cupons') row.criado_em = row.criado_em || new Date().toISOString();
  }

  function consulta(t) {
    const st = { t, op: 'select', filtros: [], ordem: [], lim: null, dados: null, cols: '*' };
    const exec = () => {
      log.push({ t, op: st.op, dados: st.dados, filtros: st.filtros });
      const f = falhas[t] && falhas[t][st.op];
      if (f) return { data: null, error: f };
      if (st.op !== 'select' && !sessao && t !== 'avise_me') return { data: null, error: { code: '42501', message: 'permission denied for table ' + t } };
      const tab = T[t] || (T[t] = []);
      const casa = r => st.filtros.every(([k, op, v]) => op === 'eq' ? String(r[k]) === String(v) : op === 'lte' ? r[k] <= v : op === 'is' ? r[k] == v : op === 'neq' ? String(r[k] ?? '') !== String(v) : true);
      if (st.op === 'insert') {
        const row = { ...st.dados }; aplicaTrigger(t, row);
        if (t === 'avise_me' && tab.some(a => a.cafe_id === row.cafe_id && a.email.toLowerCase() === row.email.toLowerCase())) return { data: null, error: { code: '23505', message: 'duplicate key avise_me_unico' } };
        tab.push(row); return { data: null, error: null };
      }
      if (st.op === 'upsert') { const i = tab.findIndex(r => r.mes === st.dados.mes); if (i >= 0) tab[i] = { ...tab[i], ...st.dados }; else tab.push({ ...st.dados }); return { data: null, error: null }; }
      if (st.op === 'update') {
        if ('estoque' in st.dados) return { data: null, error: { code: 'P0001', message: 'O estoque muda só por Estoque › Entrada ou Ajuste' } };
        tab.filter(casa).forEach(r => Object.assign(r, st.dados)); return { data: null, error: null };
      }
      if (st.op === 'delete') { T[t] = tab.filter(r => !casa(r)); return { data: null, error: null }; }
      let rows = tab.filter(casa).map(r => ({ ...r }));
      if (t === 'pedidos' && /pedido_itens/.test(st.cols)) rows.forEach(r => r.pedido_itens = (T.pedido_itens || []).filter(i => i.pedido_id === r.id));
      for (const [k, asc] of st.ordem.slice().reverse()) rows.sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (asc ? 1 : -1));
      if (st.lim) rows = rows.slice(0, st.lim);
      return { data: rows, error: null };
    };
    const q = {
      select(c) { st.cols = c || '*'; return q; },
      insert(d) { st.op = 'insert'; st.dados = d; return q; },
      update(d) { st.op = 'update'; st.dados = d; return q; },
      upsert(d) { st.op = 'upsert'; st.dados = d; return q; },
      delete() { st.op = 'delete'; return q; },
      eq(k, v) { st.filtros.push([k, 'eq', v]); return q; },
      lte(k, v) { st.filtros.push([k, 'lte', v]); return q; },
      is(k, v) { st.filtros.push([k, 'is', v]); return q; },
      neq(k, v) { st.filtros.push([k, 'neq', v]); return q; },
      order(k, o) { st.ordem.push([k, !(o && o.ascending === false)]); return q; },
      limit(n) { st.lim = n; return q; },
      then(ok, err) { return Promise.resolve(exec()).then(ok, err); },
    };
    return q;
  }

  window.supabase = {
    createClient() {
      return {
        from: consulta,
        rpc: async (fn, a = {}) => {
          log.push({ rpc: fn, args: a });
          if (fn === 'sou_admin') return { data: !!sessao, error: null };
          if (fn === 'conta_entrar') return { data: a.p_codigo === '123456' && a.p_email === 'bia@teste.com' ? { token: 'tk-bia' } : { erro: 'Código errado. Confira os 6 números no e-mail.' }, error: null };
          if (fn === 'conta_dados') return { data: a.p_token === 'tk-bia' && !window.__contaSaiu ? { nome: 'Bia Souza', email: 'bia@teste.com', telefone: '11 90000-0000', cidade: 'São Paulo', uf: 'SP', pedidos: [{ id: 1001, data: '2026-12-01T12:00:00Z', status: 'enviado', total: 142.56, rastreio: 'BR123', envio_status: 'postada', rastreio_url: null, itens: [{ nome: 'Nº 4 · Frutas Amarelas', qtd: 2, peso: 250, moagem: 'Moído' }] }] } : null, error: null };
          if (fn === 'conta_sair') { window.__contaSaiu = true; return { data: null, error: null }; }
          if (fn === 'status_pedido_site') return { data: (window.__statusPedido || {})[a.p_id + '|' + a.p_chave] || null, error: null };
          if (!sessao) return { data: null, error: { code: '42501', message: 'permission denied for function ' + fn } };
          const f = falhas.rpc && falhas.rpc[fn]; if (f) return { data: null, error: f };
          const mov = (cafe_id, qtd, motivo, extra = {}) => { const r = { cafe_id, qtd, motivo, ref: '', ...extra }; aplicaTrigger('estoque_movimentos', r); T.estoque_movimentos.push(r); };
          const cafe = id => T.cafes.find(c => c.id === id);
          // imitam as funções das migrations 03 e 06: tudo ou nada, preço do servidor, motivo em português
          if (fn === 'registrar_venda') {
            const soma = {}; a.p_itens.forEach(i => soma[i.cafe_id] = (soma[i.cafe_id] || 0) + i.qtd);
            for (const [id, q] of Object.entries(soma)) if (cafe(id).estoque < q) return { data: null, error: { code: 'P0001', message: `${cafe(id).nome} tem só ${cafe(id).estoque} pacote(s) no estoque.` } };
            const sub = Object.entries(soma).reduce((s, [id, q]) => s + Number(cafe(id).preco) * q, 0);
            const id = 'venda-' + (++seq);
            T.lancamentos.push({ id, data: a.p_data, tipo: 'entrada', canal: a.p_canal, categoria: null, cliente_id: a.p_cliente_id, nome: a.p_nome, itens: a.p_itens, valor: Math.round(Math.max(0, sub - (a.p_desconto || 0)) * 100) / 100, pagamento: a.p_pagamento, descricao: '', resumo: false, criado_em: new Date().toISOString() });
            Object.entries(soma).forEach(([c, q]) => mov(c, -q, 'Venda', { lancamento_id: id }));
            return { data: id, error: null };
          }
          if (fn === 'apagar_lancamento') {
            const s = {}; T.estoque_movimentos.filter(m => m.lancamento_id === a.p_id).forEach(m => s[m.cafe_id] = (s[m.cafe_id] || 0) + m.qtd);
            Object.entries(s).forEach(([c, q]) => q && mov(c, -q, 'Venda apagada'));
            T.lancamentos = T.lancamentos.filter(l => l.id !== a.p_id); return { data: null, error: null };
          }
          if (fn === 'ajustar_estoque') { const d = a.p_novo - cafe(a.p_cafe_id).estoque; if (d) mov(a.p_cafe_id, d, 'Ajuste', { ref: a.p_motivo }); return { data: a.p_novo, error: null }; }
          // imitam a migration 20261203120000 (config de envio) e a 120400 (embalagens)
          if (fn === 'ler_envio_config') return { data: T.__envcfg || (T.__envcfg = { remetente: {}, servicos: [], opcionais: { aviso: false, mao_propria: false } }), error: null };
          if (fn === 'salvar_envio_config') {
            const c = T.__envcfg || (T.__envcfg = { remetente: {}, servicos: [], opcionais: { aviso: false, mao_propria: false } });
            const r = a.p && a.p.remetente;
            if (r && String(r.cep || '').replace(/\D/g, '').length !== 8) return { data: null, error: { code: '22023', message: 'O CEP da loja precisa ter 8 números.' } };
            if (r) c.remetente = { ...r, cep: String(r.cep).replace(/\D/g, '') };
            if (a.p && a.p.servicos) c.servicos = a.p.servicos;
            if (a.p && a.p.opcionais) c.opcionais = a.p.opcionais;
            return { data: c, error: null };
          }
          if (fn === 'ler_embalagens') return { data: T.__emb || (T.__emb = { 250: { peso: 0.3, altura: 7, largura: 13, comprimento: 20 }, 500: { peso: 0.56, altura: 8, largura: 16, comprimento: 25 }, estimativa: true }), error: null };
          if (fn === 'salvar_embalagens') { T.__emb = { ...(T.__emb || {}), ...a.p, estimativa: false }; return { data: T.__emb, error: null }; }
          if (fn === 'marcar_moido') { let n = 0; (T.pedido_itens || []).forEach(i => { const p = T.pedidos.find(x => x.id === i.pedido_id); if (!a.p_itens.includes(i.id)) return; if (a.p_feito !== false && ['pago', 'moendo'].includes(p.status) && !i.moido_em) { i.moido_em = new Date().toISOString(); n++; } else if (a.p_feito === false && i.moido_em) { i.moido_em = null; n++; } }); return { data: n, error: null }; }
          if (fn === 'mudar_status_pedido') { const p = T.pedidos.find(x => x.id === a.p_id); p.status = a.p_status; if (a.p_rastreio) p.rastreio = a.p_rastreio.toUpperCase(); return { data: p, error: null }; }
          return { data: null, error: { message: 'rpc ' + fn } };
        },
        auth: {
          getSession: async () => ({ data: { session: sessao } }),
          signInWithPassword: async ({ email, password }) => {
            if (email === 'dono@benni.com.br' && password === 'senha-certa') { sessao = { user: { email }, access_token: 'tk-dono' }; return { error: null }; }
            return { error: { message: 'Invalid login credentials' } };
          },
          signOut: async () => { sessao = null; ouvintes.forEach(f => f('SIGNED_OUT')); return { error: null }; },
          onAuthStateChange: (f) => { ouvintes.push(f); return { data: { subscription: { unsubscribe() { } } } }; },
          resetPasswordForEmail: async () => ({ error: null }),
          updateUser: async () => ({ error: null }),
        },
        storage: {
          from: () => ({
            upload: async (p) => { log.push({ upload: p }); return { error: null }; },
            getPublicUrl: (p) => ({ data: { publicUrl: 'https://fake.storage/' + p } }),
          }),
        },
      };
    },
  };
  window.__tabelas = T;
})();
