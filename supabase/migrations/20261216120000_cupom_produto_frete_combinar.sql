-- =====================================================================
-- Benni Cafés · 16/12 (pedidos do Edu)
--
-- 1) CUPOM DE UM PRODUTO SÓ. cupons.cafe_id: vazio = vale para o carrinho
--    todo (como sempre); preenchido = o desconto conta só sobre aquele café
--    (todos os tamanhos dele). Sem o café no carrinho, o cupom não vale.
--
-- 2) FRETE A COMBINAR. No checkout entra a opção "Frete a combinar": a
--    pessoa paga só os cafés e o pedido não sai até o frete ser combinado
--    (WhatsApp). Depois ela escolhe a transportadora pelo link do pedido
--    (#/frete/<id>?k=<chave>, também na Minha conta) e paga só o frete.
--      pedidos.entrega->servico->a_combinar = true   enquanto não combinou
--      pedido_fretes                                cada cobrança de frete
--    O frete pago soma em pedidos.frete e pedidos.total e o serviço
--    escolhido passa a ser o da etiqueta. O dono também pode resolver como
--    "entregar em mãos" pelo painel (frete_combinado_em_maos).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Cupom de um produto
-- ---------------------------------------------------------------------
alter table public.cupons add column if not exists cafe_id text references public.cafes (id) on delete restrict;
comment on column public.cupons.cafe_id is 'Vazio = vale para o carrinho todo. Preenchido = o desconto conta só sobre este café.';

CREATE OR REPLACE FUNCTION public.orcar_carrinho(p_itens jsonb, p_cupom text DEFAULT NULL::text, p_email text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_it     jsonb;
  v_cafe   public.cafes;
  v_qtd    int;
  v_peso   int;
  v_moagem text;
  v_preco  numeric(10,2);
  v_itens  jsonb := '[]'::jsonb;
  v_sub    numeric(10,2) := 0;
  v_desc   numeric(10,2) := 0;
  v_cup    public.cupons;
  v_cod    text := upper(trim(coalesce(p_cupom, '')));
  v_fg     numeric(10,2);
  v_falta  record;
  v_fg_cli boolean := false;
  v_base_c numeric(10,2);
  v_cup_cafe text;
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'O carrinho está vazio.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_itens) > 30 then
    raise exception 'Carrinho grande demais para o site. Fale com a gente pelo WhatsApp.' using errcode = 'P0001';
  end if;

  for v_it in select * from jsonb_array_elements(p_itens) loop
    select * into v_cafe from public.cafes where id = v_it->>'cafe_id' and ativo;
    if not found then
      raise exception 'Um dos cafés do carrinho não está mais à venda. Tire ele do carrinho e tente de novo.' using errcode = 'P0001';
    end if;
    v_qtd := coalesce((v_it->>'qtd')::int, 0);
    if v_qtd < 1 or v_qtd > 50 then
      raise exception 'Quantidade inválida para %.', v_cafe.nome using errcode = 'P0001';
    end if;
    v_moagem := left(trim(coalesce(v_it->>'moagem', '')), 80);
    if v_cafe.precos is not null then
      v_peso := coalesce((v_it->>'peso')::int, 250);
      v_preco := (v_cafe.precos->>v_peso::text)::numeric;
      if v_preco is null then
        raise exception 'O % não tem o pacote de % g.', v_cafe.nome, v_peso using errcode = 'P0001';
      end if;
      if v_moagem not in ('Em grão', 'Moído') then v_moagem := 'Em grão'; end if;
    else
      v_peso := null;
      v_preco := v_cafe.preco;
    end if;
    v_sub := v_sub + v_preco * v_qtd;
    v_itens := v_itens || jsonb_build_object('cafe_id', v_cafe.id, 'nome', v_cafe.nome, 'perfil', v_cafe.perfil,
      'qtd', v_qtd, 'peso', v_peso, 'moagem', v_moagem, 'preco_unit', v_preco);
  end loop;

  -- estoque: café em gramas (qtd × peso do pacote), drip e kit em unidades; soma os tamanhos
  select c.nome, c.estoque, c.perfil, s.qtd into v_falta
    from (select x->>'cafe_id' as id,
                 sum((x->>'qtd')::int * privado.peso_estoque(x->>'perfil', nullif(x->>'peso', '')::int)) as qtd
            from jsonb_array_elements(v_itens) x group by 1) s
    join public.cafes c on c.id = s.id
   where c.estoque < s.qtd
   limit 1;
  if found then
    if v_falta.perfil in ('kit', 'drip') then
      raise exception '% tem só % unidade(s) agora. Diminua a quantidade no carrinho.', v_falta.nome, greatest(v_falta.estoque, 0)
        using errcode = 'P0001';
    end if;
    raise exception '% tem só % kg agora. Diminua a quantidade ou escolha um pacote menor.', v_falta.nome, privado.fmt_kg(v_falta.estoque)
      using errcode = 'P0001';
  end if;

  if v_cod <> '' then
    select * into v_cup from public.cupons where codigo = v_cod;
    if not found then
      raise exception 'Não encontramos o cupom %. Confira se digitou certinho.', v_cod using errcode = 'P0001';
    elsif not v_cup.ativo then
      raise exception 'O cupom % está desativado.', v_cod using errcode = 'P0001';
    elsif v_cup.validade is not null and v_cup.validade < now() then
      raise exception 'O cupom % venceu em %.', v_cod, to_char(v_cup.validade at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') using errcode = 'P0001';
    elsif v_cup.limite is not null and v_cup.usos >= v_cup.limite then
      raise exception 'O cupom % já foi usado o máximo de vezes.', v_cod using errcode = 'P0001';
    end if;
    if v_cup.primeira and nullif(trim(p_email), '') is not null and exists (
         select 1 from public.pedidos p join public.clientes c on c.id = p.cliente_id
          where lower(c.email) = lower(trim(p_email)) and p.status in ('pago', 'moendo', 'enviado', 'entregue')) then
      raise exception 'O cupom % vale só na primeira compra, e este e-mail já comprou com a gente.', v_cod using errcode = 'P0001';
    end if;
    -- 16/12: cupom de um café só. O desconto conta sobre aquele café, em todos os tamanhos.
    if v_cup.cafe_id is not null then
      select coalesce(sum((x->>'preco_unit')::numeric * (x->>'qtd')::int), 0) into v_base_c
        from jsonb_array_elements(v_itens) x where x->>'cafe_id' = v_cup.cafe_id;
      select nome into v_cup_cafe from public.cafes where id = v_cup.cafe_id;
      if v_base_c = 0 then
        raise exception 'O cupom % vale só para o %. Coloque ele no carrinho para usar o cupom.', v_cod, coalesce(v_cup_cafe, 'café do cupom')
          using errcode = 'P0001';
      end if;
    else
      v_base_c := v_sub;
    end if;
    v_desc := case when v_cup.tipo = '%' then round(v_base_c * v_cup.valor / 100, 2) else least(v_cup.valor, v_base_c) end;
  end if;

  select frete_gratis into v_fg from public.conteudo_site where id = 1;

  -- frete grátis marcado pelo dono na ficha do cliente (reconhece pelo e-mail)
  if nullif(trim(p_email), '') is not null then
    select exists (select 1 from public.clientes c
                    where lower(c.email) = lower(trim(p_email)) and c.frete_gratis)
      into v_fg_cli;
  end if;

  return jsonb_build_object(
    'itens', v_itens,
    'subtotal', round(v_sub, 2),
    'desconto', v_desc,
    'base', round(v_sub - v_desc, 2),
    'cupom', nullif(v_cod, ''),
    'cupom_cafe', v_cup_cafe,
    'frete_gratis_acima', v_fg,
    'gratis', v_fg_cli or (v_fg is not null and (v_sub - v_desc) >= v_fg),
    'gratis_cliente', v_fg_cli,
    'embalagens', (select embalagens from public.conteudo_site where id = 1));
end;
$function$;

-- ---------------------------------------------------------------------
-- 2) Frete a combinar
-- ---------------------------------------------------------------------
create table if not exists public.pedido_fretes (
  id         bigint generated always as identity primary key,
  pedido_id  bigint not null references public.pedidos (id) on delete cascade,
  servico    jsonb not null,                                  -- {id, nome, empresa, prazo, estimativa}
  valor      numeric(10,2) not null check (valor >= 0),
  pagamento  text check (pagamento in ('Pix', 'Cartão')),
  status     text not null default 'aguardando' check (status in ('aguardando', 'pago', 'cancelado')),
  mp_id      text,                                            -- order do Mercado Pago (ORD...)
  criado_em  timestamptz not null default now(),
  pago_em    timestamptz
);
create index if not exists pedido_fretes_pedido_idx on public.pedido_fretes (pedido_id);
comment on table public.pedido_fretes is 'Cobrança do frete de um pedido feito com "Frete a combinar". Pago, soma em pedidos.frete e pedidos.total.';
alter table public.pedido_fretes enable row level security;
revoke all on public.pedido_fretes from anon;
drop policy if exists "dono: fretes combinados" on public.pedido_fretes;
create policy "dono: fretes combinados" on public.pedido_fretes for all to authenticated using ((select privado.e_admin())) with check ((select privado.e_admin()));

create or replace function privado.a_combinar(p_entrega jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce((p_entrega->'servico'->>'a_combinar')::boolean, false) $$;
revoke execute on function privado.a_combinar(jsonb) from public, anon;
grant  execute on function privado.a_combinar(jsonb) to authenticated, service_role;

-- aplica uma cobrança de frete no pedido (já conferida por quem chama)
create or replace function privado.aplicar_frete(p_frete bigint)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_f public.pedido_fretes;
begin
  select * into v_f from public.pedido_fretes where id = p_frete for update;
  update public.pedidos
     set frete   = frete + v_f.valor,
         total   = total + v_f.valor,
         entrega = jsonb_set(entrega, '{servico}', (v_f.servico - 'a_combinar') || jsonb_build_object('combinado_em', now(), 'pago_a_parte', true))
   where id = v_f.pedido_id;
  update public.pedido_fretes set status = 'pago', pago_em = now() where id = p_frete;
  -- outras cobranças em aberto do mesmo pedido não valem mais
  update public.pedido_fretes set status = 'cancelado'
   where pedido_id = v_f.pedido_id and id <> p_frete and status = 'aguardando';
end;
$$;
revoke execute on function privado.aplicar_frete(bigint) from public, anon, authenticated;
grant  execute on function privado.aplicar_frete(bigint) to service_role;

-- O que a Edge Function frete-combinar precisa para cotar e cobrar (só service_role)
create or replace function public.frete_combinar_dados(p_id bigint, p_chave uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'id', p.id, 'status', p.status, 'a_combinar', privado.a_combinar(p.entrega),
           'cep', p.entrega->>'cep', 'servico', p.entrega->'servico',
           'subtotal', p.subtotal, 'desconto', p.desconto, 'frete', p.frete, 'total', p.total,
           'base', p.subtotal - p.desconto,
           'cliente', jsonb_build_object('nome', c.nome, 'email', c.email, 'cpf', c.cpf),
           'gratis_cliente', coalesce(c.frete_gratis, false),
           'frete_gratis_acima', s.frete_gratis,
           'gratis', coalesce(c.frete_gratis, false) or (s.frete_gratis is not null and (p.subtotal - p.desconto) >= s.frete_gratis),
           'embalagens', s.embalagens,
           'itens', coalesce((select jsonb_agg(jsonb_build_object('cafe_id', i.cafe_id, 'nome', f.nome, 'perfil', f.perfil, 'qtd', i.qtd,
                                                                  'peso', i.peso, 'moagem', i.moagem, 'preco_unit', i.preco_unit) order by i.id)
                                from public.pedido_itens i join public.cafes f on f.id = i.cafe_id
                               where i.pedido_id = p.id), '[]'::jsonb),
           'pendente', (select jsonb_build_object('id', x.id, 'valor', x.valor, 'servico', x.servico, 'pagamento', x.pagamento,
                                                  'mp_id', x.mp_id, 'criado_em', x.criado_em)
                          from public.pedido_fretes x
                         where x.pedido_id = p.id and x.status = 'aguardando'
                         order by x.id desc limit 1))
    from public.pedidos p
    join public.clientes c on c.id = p.cliente_id
    left join public.conteudo_site s on s.id = 1
   where p.id = p_id and p.chave = p_chave and p.origem = 'avulso';
$$;
revoke execute on function public.frete_combinar_dados(bigint, uuid) from public, anon, authenticated;
grant  execute on function public.frete_combinar_dados(bigint, uuid) to service_role;

-- Abre a cobrança do frete escolhido. Frete de valor zero já vale na hora. (só service_role)
create or replace function public.frete_combinar_criar(p_id bigint, p_chave uuid, p_servico jsonb, p_valor numeric, p_pagamento text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_ped public.pedidos;
  v_id  bigint;
begin
  select * into v_ped from public.pedidos where id = p_id and chave = p_chave and origem = 'avulso' for update;
  if not found then raise exception 'Pedido não encontrado.' using errcode = 'P0002'; end if;
  if not privado.a_combinar(v_ped.entrega) then
    raise exception 'O frete do pedido #% já foi combinado.', p_id using errcode = 'P0001';
  end if;
  if v_ped.status not in ('pago', 'moendo') then
    raise exception 'O pedido #% está "%": o frete só é escolhido depois de os cafés estarem pagos.', p_id, v_ped.status using errcode = 'P0001';
  end if;
  if p_valor is null or p_valor < 0 then raise exception 'Frete inválido.' using errcode = 'P0001'; end if;
  if p_valor > 0 and p_pagamento not in ('Pix', 'Cartão') then raise exception 'Escolha Pix ou cartão.' using errcode = 'P0001'; end if;

  update public.pedido_fretes set status = 'cancelado' where pedido_id = p_id and status = 'aguardando';
  insert into public.pedido_fretes (pedido_id, servico, valor, pagamento)
  values (p_id, p_servico, round(p_valor, 2), case when p_valor > 0 then p_pagamento end)
  returning id into v_id;

  if p_valor = 0 then
    perform privado.aplicar_frete(v_id);
    return jsonb_build_object('frete_id', v_id, 'valor', 0, 'aplicado', true);
  end if;
  return jsonb_build_object('frete_id', v_id, 'valor', round(p_valor, 2), 'aplicado', false,
                            'cliente', (select jsonb_build_object('nome', c.nome, 'email', c.email, 'cpf', c.cpf)
                                          from public.clientes c where c.id = v_ped.cliente_id));
end;
$$;
revoke execute on function public.frete_combinar_criar(bigint, uuid, jsonb, numeric, text) from public, anon, authenticated;
grant  execute on function public.frete_combinar_criar(bigint, uuid, jsonb, numeric, text) to service_role;

-- Resposta do Mercado Pago sobre uma cobrança de frete (checkout, webhook ou conferência). (só service_role)
create or replace function public.registrar_pagamento_frete(p_frete bigint, p_mp_id text, p_status text, p_detalhe text, p_valor numeric, p_metodo text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_f    public.pedido_fretes;
  v_ped  public.pedidos;
  v_res  text;
  v_prob text := '';
begin
  select * into v_f from public.pedido_fretes where id = p_frete for update;
  if not found then
    insert into public.pagamentos_mp (pedido_id, mp_id, status, status_detalhe, valor, metodo, resultado, problema)
    values (null, p_mp_id, p_status, coalesce(p_detalhe, ''), p_valor, coalesce(p_metodo, ''), 'ignorado',
            'Pagamento de frete sem cobrança correspondente (frete-' || coalesce(p_frete::text, 'vazio') || ').');
    return 'sem_frete';
  end if;
  select * into v_ped from public.pedidos where id = v_f.pedido_id for update;
  if v_f.mp_id is null then update public.pedido_fretes set mp_id = p_mp_id where id = p_frete; end if;

  if p_status = 'approved' then
    if abs(coalesce(p_valor, 0) - v_f.valor) > 0.01 then
      v_res := 'frete_valor_diferente';
      v_prob := format('Frete pago R$ %s, mas a cobrança é de R$ %s. O frete NÃO foi aplicado ao pedido: confira no Mercado Pago.', p_valor, v_f.valor);
    elsif v_f.status = 'pago' then
      v_res := 'frete_ja_pago';
    elsif privado.a_combinar(v_ped.entrega) then
      perform privado.aplicar_frete(p_frete);
      update public.pedido_fretes set pagamento = case when p_metodo = 'pix' then 'Pix' else 'Cartão' end where id = p_frete;
      v_res := 'frete_pago';
    else
      v_res := 'frete_duplicado';
      v_prob := 'Frete pago depois de o pedido já ter o frete combinado. Provável cobrança em dobro: estorne este pagamento no Mercado Pago.';
    end if;

  elsif p_status in ('rejected', 'cancelled') then
    if v_f.status = 'aguardando' then
      update public.pedido_fretes set status = 'cancelado' where id = p_frete;
      v_res := 'frete_cancelado';
    else
      v_res := 'ignorado';
    end if;

  elsif p_status in ('refunded', 'charged_back') then
    v_res := 'estorno';
    v_prob := case when p_status = 'refunded' then 'Pagamento do frete devolvido ao cliente no Mercado Pago.'
                   else 'O cliente contestou o pagamento do frete no cartão (chargeback).' end
              || ' O pedido não muda sozinho: confira no painel.';
  else
    v_res := 'frete_pendente';
  end if;

  insert into public.pagamentos_mp (pedido_id, mp_id, status, status_detalhe, valor, metodo, resultado, problema)
  values (v_f.pedido_id, p_mp_id, p_status, coalesce(p_detalhe, ''), p_valor, coalesce(p_metodo, ''), v_res, v_prob);
  return v_res;
end;
$$;
revoke execute on function public.registrar_pagamento_frete(bigint, text, text, text, numeric, text) from public, anon, authenticated;
grant  execute on function public.registrar_pagamento_frete(bigint, text, text, text, numeric, text) to service_role;

-- Painel: o dono combinou entregar em mãos (ou o cliente retira). Sem cobrança.
create or replace function public.frete_combinado_em_maos(p_id bigint)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_ped public.pedidos;
begin
  perform privado.exige_admin();
  select * into v_ped from public.pedidos where id = p_id for update;
  if not found then raise exception 'Não encontramos o pedido #%.', p_id using errcode = 'P0002'; end if;
  if not privado.a_combinar(v_ped.entrega) then
    raise exception 'O frete do pedido #% já foi combinado.', p_id using errcode = 'P0001';
  end if;
  update public.pedido_fretes set status = 'cancelado' where pedido_id = p_id and status = 'aguardando';
  update public.pedidos
     set entrega = jsonb_set(entrega, '{servico}', jsonb_build_object('id', 'gratis', 'nome', 'Entrega em mãos ou retirada', 'empresa', '',
                                                                    'em_maos', true, 'prazo', null, 'combinado_em', now()))
   where id = p_id;
end;
$$;
revoke execute on function public.frete_combinado_em_maos(bigint) from public, anon;
grant  execute on function public.frete_combinado_em_maos(bigint) to authenticated;

-- Consulta do pedido pelo site (número + chave): diz se o frete está a combinar
CREATE OR REPLACE FUNCTION public.status_pedido_site(p_id bigint, p_chave uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
           'id', p.id, 'status', p.status, 'pagamento', p.pagamento,
           'subtotal', p.subtotal, 'desconto', p.desconto, 'frete', p.frete, 'total', p.total,
           'a_combinar', privado.a_combinar(p.entrega), 'servico', p.entrega->'servico'->>'nome',
           'nome', split_part(c.nome, ' ', 1), 'email', c.email,
           'itens', coalesce((select jsonb_agg(jsonb_build_object('nome', f.nome, 'qtd', i.qtd, 'peso', i.peso,
                                                                  'moagem', i.moagem, 'preco_unit', i.preco_unit) order by i.id)
                                from public.pedido_itens i join public.cafes f on f.id = i.cafe_id
                               where i.pedido_id = p.id), '[]'::jsonb))
    from public.pedidos p join public.clientes c on c.id = p.cliente_id
   where p.id = p_id and p.chave = p_chave and p.origem = 'avulso';
$function$;

-- Minha conta: o pedido a combinar mostra o botão de escolher o frete (com a chave do próprio pedido)
CREATE OR REPLACE FUNCTION public.conta_dados(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
           'nome', c.nome, 'email', c.email, 'telefone', c.telefone, 'cidade', c.cidade, 'uf', c.uf,
           'pedidos', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', p.id, 'data', p.criado_em, 'status', p.status, 'total', p.total,
                      'frete', p.frete, 'desconto', p.desconto, 'rastreio', p.rastreio, 'pagamento', p.pagamento,
                      'envio_status', e.status, 'rastreio_url', e.rastreio_url,
                      'a_combinar', privado.a_combinar(p.entrega),
                      'chave', case when privado.a_combinar(p.entrega) and p.origem = 'avulso' then p.chave end,
                      'itens', coalesce((select jsonb_agg(jsonb_build_object('nome', f.nome, 'qtd', i.qtd, 'peso', i.peso, 'moagem', i.moagem) order by i.id)
                                           from public.pedido_itens i join public.cafes f on f.id = i.cafe_id
                                          where i.pedido_id = p.id), '[]'::jsonb))
                    order by p.criado_em desc)
               from public.pedidos p
               left join lateral (select x.status, nullif(x.rastreio_url, '') rastreio_url from public.envios x
                                   where x.pedido_id = p.id and x.status not in ('cancelada', 'expirada')
                                   order by x.criado_em desc limit 1) e on true
              where p.cliente_id = c.id
                and not (p.status = 'cancelado' and p.pago_em is null)), '[]'::jsonb))
    from privado.acesso_sessoes s join public.clientes c on c.id = s.cliente_id
   where s.token_hash = privado.hash_acesso(coalesce(p_token, '')) and s.expira_em > now();
$function$;
