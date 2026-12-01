-- =====================================================================
-- Benni Cafés · 10 · "Minha conta" com código de 6 números por e-mail
--
-- Pedido do Edu (01/12): a compra continua sem conta. Para ver os
-- pedidos, o cliente digita o e-mail, recebe um código de 6 números e
-- entra. Sem senha. Não usa o Supabase Auth de propósito: o login de lá
-- é o do painel do dono, e abrir cadastro nele mexeria na porta do painel.
--
--   * privado.acesso_codigos: o código guardado só como hash, vale 10 min,
--     no máximo 5 tentativas por código e 3 códigos a cada 15 min por e-mail
--   * privado.acesso_sessoes: a "entrada" do cliente (hash do token), 30 dias
--   * conta_pedir_codigo: só o servidor (Edge Function conta-codigo) chama,
--     porque devolve o código para ser mandado por e-mail
--   * conta_entrar / conta_dados / conta_sair: públicas; sem o código ou o
--     token certo não devolvem nada
-- =====================================================================

create table privado.acesso_codigos (
  id          bigint generated always as identity primary key,
  email       text not null,
  codigo_hash text not null,
  criado_em   timestamptz not null default now(),
  expira_em   timestamptz not null default now() + interval '10 minutes',
  tentativas  int not null default 0,
  usado       boolean not null default false
);
create index acesso_codigos_email on privado.acesso_codigos (email, criado_em desc);

create table privado.acesso_sessoes (
  token_hash text primary key,
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  criado_em  timestamptz not null default now(),
  expira_em  timestamptz not null default now() + interval '30 days'
);
create index acesso_sessoes_cliente on privado.acesso_sessoes (cliente_id);

alter table privado.acesso_codigos enable row level security;
alter table privado.acesso_sessoes enable row level security;
revoke all on privado.acesso_codigos, privado.acesso_sessoes from public, anon, authenticated;

create or replace function privado.hash_acesso(p text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(p, 'sha256'), 'hex');
$$;
revoke execute on function privado.hash_acesso(text) from public, anon, authenticated;

-- 1) gera o código (o servidor manda por e-mail) ---------------------------
-- Devolve {enviar:false} quando o e-mail não tem compra: a tela responde
-- igual nos dois casos, para ninguém descobrir quem é cliente.
create or replace function public.conta_pedir_codigo(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email  text := lower(trim(coalesce(p_email, '')));
  v_nome   text;
  v_codigo text;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('erro', 'Esse e-mail parece incompleto. Confira e tente de novo.');
  end if;
  if (select count(*) from privado.acesso_codigos
       where email = v_email and criado_em > now() - interval '15 minutes') >= 3 then
    return jsonb_build_object('erro', 'Você já pediu 3 códigos agora há pouco. Espere 15 minutos e peça de novo.');
  end if;

  select c.nome into v_nome from public.clientes c where lower(c.email) = v_email limit 1;
  if v_nome is null then return jsonb_build_object('enviar', false); end if;

  v_codigo := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  -- código novo invalida os anteriores
  update privado.acesso_codigos set usado = true where email = v_email and not usado;
  insert into privado.acesso_codigos (email, codigo_hash) values (v_email, privado.hash_acesso(v_email || ':' || v_codigo));
  return jsonb_build_object('enviar', true, 'codigo', v_codigo, 'nome', split_part(v_nome, ' ', 1));
end;
$$;
revoke execute on function public.conta_pedir_codigo(text) from public, anon, authenticated;
grant  execute on function public.conta_pedir_codigo(text) to service_role;

-- 2) confere o código e devolve o token da sessão --------------------------
create or replace function public.conta_entrar(p_email text, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_cod   text := regexp_replace(coalesce(p_codigo, ''), '\D', '', 'g');
  r       privado.acesso_codigos;
  v_cli   uuid;
  v_token text;
begin
  select * into r from privado.acesso_codigos
   where email = v_email and not usado
   order by criado_em desc limit 1
   for update;
  if r.id is null or r.expira_em < now() then
    return jsonb_build_object('erro', 'Esse código venceu. Peça um código novo.');
  end if;
  if r.tentativas >= 5 then
    return jsonb_build_object('erro', 'Foram 5 tentativas erradas. Peça um código novo.');
  end if;
  if r.codigo_hash <> privado.hash_acesso(v_email || ':' || v_cod) then
    update privado.acesso_codigos set tentativas = tentativas + 1 where id = r.id;
    return jsonb_build_object('erro', case when r.tentativas + 1 >= 5
      then 'Código errado. Foram 5 tentativas: peça um código novo.'
      else 'Código errado. Confira os 6 números no e-mail.' end);
  end if;

  update privado.acesso_codigos set usado = true where id = r.id;
  select c.id into v_cli from public.clientes c where lower(c.email) = v_email limit 1;
  if v_cli is null then return jsonb_build_object('erro', 'Não encontramos compras com esse e-mail.'); end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  delete from privado.acesso_sessoes where expira_em < now();
  insert into privado.acesso_sessoes (token_hash, cliente_id) values (privado.hash_acesso(v_token), v_cli);
  return jsonb_build_object('token', v_token);
end;
$$;
revoke execute on function public.conta_entrar(text, text) from public;
grant  execute on function public.conta_entrar(text, text) to anon, authenticated;

-- 3) os dados e os pedidos de quem entrou ---------------------------------
create or replace function public.conta_dados(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'nome', c.nome, 'email', c.email, 'telefone', c.telefone, 'cidade', c.cidade, 'uf', c.uf,
           'pedidos', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', p.id, 'data', p.criado_em, 'status', p.status, 'total', p.total,
                      'frete', p.frete, 'desconto', p.desconto, 'rastreio', p.rastreio, 'pagamento', p.pagamento,
                      'itens', coalesce((select jsonb_agg(jsonb_build_object('nome', f.nome, 'qtd', i.qtd, 'peso', i.peso, 'moagem', i.moagem) order by i.id)
                                           from public.pedido_itens i join public.cafes f on f.id = i.cafe_id
                                          where i.pedido_id = p.id), '[]'::jsonb))
                    order by p.criado_em desc)
               from public.pedidos p
              where p.cliente_id = c.id
                and not (p.status = 'cancelado' and p.pago_em is null)), '[]'::jsonb))
    from privado.acesso_sessoes s join public.clientes c on c.id = s.cliente_id
   where s.token_hash = privado.hash_acesso(coalesce(p_token, '')) and s.expira_em > now();
$$;
revoke execute on function public.conta_dados(text) from public;
grant  execute on function public.conta_dados(text) to anon, authenticated;

-- 4) sair ------------------------------------------------------------------
create or replace function public.conta_sair(p_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from privado.acesso_sessoes where token_hash = privado.hash_acesso(coalesce(p_token, ''));
$$;
revoke execute on function public.conta_sair(text) from public;
grant  execute on function public.conta_sair(text) to anon, authenticated;
