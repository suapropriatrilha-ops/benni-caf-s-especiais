// Supabase falso, em memória, para testar a camada de dados no navegador.
// Imita o suficiente do supabase-js: from().select/insert/update/delete/upsert,
// filtros eq/lte/is/order/limit, rpc('sou_admin'), auth e storage.
(() => {
  const SEED = window.__SEED;              // injetado pelo teste
  const T = JSON.parse(JSON.stringify(SEED));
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
      const casa = r => st.filtros.every(([k, op, v]) => op === 'eq' ? String(r[k]) === String(v) : op === 'lte' ? r[k] <= v : op === 'is' ? r[k] == v : true);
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
        rpc: async (fn) => { log.push({ rpc: fn }); return fn === 'sou_admin' ? { data: !!sessao, error: null } : { data: null, error: { message: 'rpc ' + fn } }; },
        auth: {
          getSession: async () => ({ data: { session: sessao } }),
          signInWithPassword: async ({ email, password }) => {
            if (email === 'dono@benni.com.br' && password === 'senha-certa') { sessao = { user: { email } }; return { error: null }; }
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
