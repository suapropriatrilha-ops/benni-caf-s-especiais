-- =====================================================================
-- Benni Cafés · 03 · Estoque e ações do painel
--
-- Ações que mexem em mais de uma tabela de uma vez viram função, para
-- acontecerem inteiras ou não acontecerem (venda + baixa de estoque,
-- cancelamento + devolução ao estoque). Todas conferem se quem chama é
-- o dono e devolvem o motivo em português quando recusam.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Gatilho: cada movimento soma no saldo do café
-- ---------------------------------------------------------------------
create or replace function privado.aplica_movimento()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.cafes set estoque = estoque + new.qtd where id = new.cafe_id;
  return new;
end;
$$;

create trigger estoque_mov_aplica
  after insert on public.estoque_movimentos
  for each row execute function privado.aplica_movimento();

-- ---------------------------------------------------------------------
-- Gatilho: o saldo não se edita direto (só por movimento), senão o
-- histórico do estoque deixa de bater com o número da tela.
-- pg_trigger_depth() = 1 quer dizer "update vindo de fora", não do gatilho acima.
-- ---------------------------------------------------------------------
create or replace function privado.trava_estoque_direto()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() = 1 then
    if tg_op = 'INSERT' and new.estoque <> 0 then
      raise exception 'Café novo começa com estoque zero. Lance os pacotes em Estoque › Entrada.'
        using errcode = 'P0001';
    elsif tg_op = 'UPDATE' and new.estoque is distinct from old.estoque then
      raise exception 'O estoque muda só por Estoque › Entrada ou Ajuste, para o histórico continuar batendo.'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger cafes_trava_estoque
  before insert or update of estoque on public.cafes
  for each row execute function privado.trava_estoque_direto();

revoke execute on function privado.aplica_movimento()     from public, anon, authenticated;
revoke execute on function privado.trava_estoque_direto() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Ajuda interna: barra quem não é dono
-- ---------------------------------------------------------------------
create or replace function privado.exige_admin()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not privado.e_admin() then
    raise exception 'Só a equipe Benni pode fazer isso. Entre no painel com a conta do dono.'
      using errcode = '42501';
  end if;
end;
$$;
revoke execute on function privado.exige_admin() from public, anon;
grant execute on function privado.exige_admin() to authenticated;

create or replace function privado.nome_canal(p_canal text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_canal
    when 'site' then 'Site' when 'clube' then 'Clube' when 'instagram' then 'Instagram'
    when 'whatsapp' then 'WhatsApp' when 'feira' then 'Feira' when 'loja' then 'Loja / balcão'
    else 'Outro' end;
$$;
revoke execute on function privado.nome_canal(text) from public, anon;
grant execute on function privado.nome_canal(text) to authenticated;

-- ---------------------------------------------------------------------
-- Estoque › Ajuste: "agora são N pacotes" (a função calcula a diferença)
-- A entrada de torra é um insert simples em estoque_movimentos.
-- ---------------------------------------------------------------------
create or replace function public.ajustar_estoque(p_cafe_id text, p_novo int, p_motivo text default '')
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_atual int;
begin
  perform privado.exige_admin();
  if p_novo is null or p_novo < 0 then
    raise exception 'O estoque ajustado precisa ser zero ou mais.' using errcode = 'P0001';
  end if;

  select estoque into v_atual from public.cafes where id = p_cafe_id for update;
  if not found then
    raise exception 'Não encontramos o café %.', p_cafe_id using errcode = 'P0002';
  end if;

  if p_novo <> v_atual then
    insert into public.estoque_movimentos (cafe_id, qtd, motivo, ref)
    values (p_cafe_id, p_novo - v_atual, 'Ajuste', coalesce(p_motivo, ''));
  end if;
  return p_novo;
end;
$$;

-- ---------------------------------------------------------------------
-- Financeiro › Nova venda (feira, Instagram, WhatsApp, balcão...)
-- O valor é calculado aqui com o preço do cadastro, não o da tela.
-- p_itens: [{"cafe_id": "n4", "qtd": 2}, ...]
-- ---------------------------------------------------------------------
create or replace function public.registrar_venda(
  p_canal      text,
  p_itens      jsonb,
  p_pagamento  text,
  p_data       date    default current_date,
  p_cliente_id uuid    default null,
  p_nome       text    default '',
  p_desconto   numeric default 0
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_item     record;
  v_cafe     record;
  v_subtotal numeric := 0;
  v_id       uuid;
begin
  perform privado.exige_admin();

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Escolha pelo menos um café vendido.' using errcode = 'P0001';
  end if;
  if coalesce(p_desconto, 0) < 0 then
    raise exception 'O desconto não pode ser negativo.' using errcode = 'P0001';
  end if;

  -- soma por café (o mesmo café pode vir em duas linhas) e confere o saldo
  for v_item in
    select x.cafe_id, sum(x.qtd)::int as qtd
      from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int)
     group by x.cafe_id
     order by x.cafe_id                     -- ordem fixa: evita travamento cruzado
  loop
    if v_item.cafe_id is null or coalesce(v_item.qtd, 0) <= 0 then
      raise exception 'Cada café vendido precisa de uma quantidade maior que zero.' using errcode = 'P0001';
    end if;
    select id, nome, preco, estoque into v_cafe from public.cafes where id = v_item.cafe_id for update;
    if not found then
      raise exception 'Não encontramos o café %.', v_item.cafe_id using errcode = 'P0002';
    end if;
    if v_cafe.estoque < v_item.qtd then
      raise exception '% tem só % pacote(s) no estoque. Lance a torra em Estoque antes, ou diminua a quantidade.',
        v_cafe.nome, greatest(v_cafe.estoque, 0) using errcode = 'P0001';
    end if;
    v_subtotal := v_subtotal + v_cafe.preco * v_item.qtd;
  end loop;

  insert into public.lancamentos (data, tipo, canal, cliente_id, nome, itens, valor, pagamento)
  values (
    coalesce(p_data, current_date), 'entrada', p_canal, p_cliente_id, coalesce(p_nome, ''),
    (select jsonb_agg(jsonb_build_object('cafe_id', x.cafe_id, 'qtd', x.qtd))
       from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int)),
    round(greatest(v_subtotal - coalesce(p_desconto, 0), 0), 2),
    p_pagamento
  )
  returning id into v_id;

  insert into public.estoque_movimentos (cafe_id, qtd, motivo, lancamento_id)
  select x.cafe_id, -sum(x.qtd)::int, 'Venda ' || privado.nome_canal(p_canal), v_id
    from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int)
   group by x.cafe_id;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Financeiro › apagar lançamento (venda apagada devolve os pacotes)
-- Devolve exatamente o que saiu, lendo os movimentos, não o JSON de itens.
-- ---------------------------------------------------------------------
create or replace function public.apagar_lancamento(p_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform privado.exige_admin();

  perform 1 from public.lancamentos where id = p_id for update;
  if not found then
    raise exception 'Esse lançamento não existe mais (talvez já tenha sido apagado).' using errcode = 'P0002';
  end if;

  insert into public.estoque_movimentos (cafe_id, qtd, motivo, ref)
  select m.cafe_id, -sum(m.qtd)::int, 'Venda apagada', ''
    from public.estoque_movimentos m
   where m.lancamento_id = p_id
   group by m.cafe_id
  having sum(m.qtd) <> 0;

  delete from public.lancamentos where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Pedidos › mudar a situação
--   * pago/torrando/enviado/entregue: garante que o estoque baixou uma vez
--     (o pedido "embalagem" não baixa: o pacote já tinha saído antes)
--   * cancelado: devolve ao estoque o que tinha baixado
--   * enviado: exige o rastreio
-- O saldo de cada café no pedido é lido dos movimentos ligados a ele,
-- então chamar duas vezes não baixa nem devolve em dobro.
-- ---------------------------------------------------------------------
create or replace function public.mudar_status_pedido(p_id bigint, p_status text, p_rastreio text default null)
returns public.pedidos
language plpgsql
set search_path = ''
as $$
declare
  v_ped  public.pedidos;
  v_ras  text;
begin
  perform privado.exige_admin();

  if p_status not in ('aguardando', 'pago', 'torrando', 'enviado', 'entregue', 'cancelado') then
    raise exception 'Situação desconhecida: %.', p_status using errcode = 'P0001';
  end if;

  select * into v_ped from public.pedidos where id = p_id for update;
  if not found then
    raise exception 'Não encontramos o pedido #%.', p_id using errcode = 'P0002';
  end if;

  v_ras := upper(trim(coalesce(nullif(trim(p_rastreio), ''), v_ped.rastreio)));
  if p_status = 'enviado' and v_ras = '' then
    raise exception 'Informe o código de rastreio antes de marcar como enviado.' using errcode = 'P0001';
  end if;

  if p_status = 'cancelado' then
    insert into public.estoque_movimentos (cafe_id, qtd, motivo, ref, pedido_id)
    select m.cafe_id, -sum(m.qtd)::int, 'Pedido cancelado', '#' || p_id, p_id
      from public.estoque_movimentos m
     where m.pedido_id = p_id
     group by m.cafe_id
    having sum(m.qtd) < 0;

  elsif p_status in ('pago', 'torrando', 'enviado', 'entregue') and v_ped.origem <> 'embalagem' then
    insert into public.estoque_movimentos (cafe_id, qtd, motivo, ref, pedido_id)
    select i.cafe_id,
           -(i.qtd + coalesce(m.saldo, 0))::int,
           case when v_ped.origem = 'clube' then 'Clube' else 'Venda no site' end,
           '#' || p_id, p_id
      from (select cafe_id, sum(qtd) as qtd from public.pedido_itens where pedido_id = p_id group by cafe_id) i
      left join (select cafe_id, sum(qtd) as saldo from public.estoque_movimentos where pedido_id = p_id group by cafe_id) m
        on m.cafe_id = i.cafe_id
     where i.qtd + coalesce(m.saldo, 0) > 0;
  end if;

  update public.pedidos
     set status   = p_status,
         rastreio = v_ras,
         pago_em  = case when p_status in ('pago', 'torrando', 'enviado', 'entregue') then coalesce(pago_em, now()) else pago_em end
   where id = p_id
  returning * into v_ped;

  return v_ped;
end;
$$;

-- ---------------------------------------------------------------------
-- Permissões das ações: só usuário logado (e dentro, só o dono)
-- ---------------------------------------------------------------------
revoke execute on function public.ajustar_estoque(text, int, text)                                  from public, anon;
revoke execute on function public.registrar_venda(text, jsonb, text, date, uuid, text, numeric)     from public, anon;
revoke execute on function public.apagar_lancamento(uuid)                                           from public, anon;
revoke execute on function public.mudar_status_pedido(bigint, text, text)                           from public, anon;
grant  execute on function public.ajustar_estoque(text, int, text)                                  to authenticated;
grant  execute on function public.registrar_venda(text, jsonb, text, date, uuid, text, numeric)     to authenticated;
grant  execute on function public.apagar_lancamento(uuid)                                           to authenticated;
grant  execute on function public.mudar_status_pedido(bigint, text, text)                           to authenticated;
