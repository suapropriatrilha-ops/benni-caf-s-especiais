-- =====================================================================
-- Benni Cafés · Estoque em GRAMAS (08/12, pedido do Edu)
--
-- Antes o estoque contava pacotes: um de 50 g e um de 600 g baixavam a
-- mesma "1 unidade". Agora o café é guardado em gramas (o painel mostra
-- em kg) e cada venda baixa qtd × peso do pacote. Drip e kit continuam
-- em unidades, porque são sachês.
--
-- Os movimentos antigos de café são convertidos para gramas (os de pedido
-- pelo peso real dos itens; os outros a 250 g por pacote), para o histórico
-- continuar somando o saldo e para uma mudança de situação num pedido já
-- pago não baixar de novo. Depois, os cafés que tinham estoque ficam com
-- 1 kg provisório (o Gerson acerta com o peso real). Os que estavam zerados
-- (esgotado, em desenvolvimento) continuam zerados, senão voltariam à venda.
-- =====================================================================

-- quanto um item tira do estoque, por pacote: gramas (café) ou 1 (drip/kit)
create or replace function privado.peso_estoque(p_perfil text, p_peso int)
returns int
language sql
immutable
set search_path = ''
as $$
  select case when p_perfil in ('kit', 'drip') then 1 else coalesce(p_peso, 250) end;
$$;

-- 1250 → '1,25'
create or replace function privado.fmt_kg(p_g int)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(rtrim(rtrim(to_char(greatest(coalesce(p_g, 0), 0) / 1000.0, 'FM999990.000'), '0'), '.'), '.', ',');
$$;

revoke execute on function privado.peso_estoque(text, int) from public, anon;
revoke execute on function privado.fmt_kg(int)             from public, anon;
grant  execute on function privado.peso_estoque(text, int) to authenticated, service_role;
grant  execute on function privado.fmt_kg(int)             to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Situação do pedido: baixa em gramas
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION privado.aplicar_status_pedido(p_id bigint, p_status text, p_rastreio text DEFAULT NULL::text)
 RETURNS pedidos
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_ped  public.pedidos;
  v_ras  text;
begin
  if p_status not in ('aguardando', 'pago', 'moendo', 'enviado', 'entregue', 'cancelado') then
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

  elsif p_status in ('pago', 'moendo', 'enviado', 'entregue') and v_ped.origem <> 'embalagem' then
    insert into public.estoque_movimentos (cafe_id, qtd, motivo, ref, pedido_id)
    select i.cafe_id,
           -(i.qtd + coalesce(m.saldo, 0))::int,
           case when v_ped.origem = 'clube' then 'Clube' else 'Venda no site' end,
           '#' || p_id, p_id
      from (select pi.cafe_id, sum(pi.qtd * privado.peso_estoque(c.perfil, pi.peso))::int as qtd
              from public.pedido_itens pi join public.cafes c on c.id = pi.cafe_id
             where pi.pedido_id = p_id group by pi.cafe_id) i
      left join (select cafe_id, sum(qtd) as saldo from public.estoque_movimentos where pedido_id = p_id group by cafe_id) m
        on m.cafe_id = i.cafe_id
     where i.qtd + coalesce(m.saldo, 0) > 0;
  end if;

  update public.pedidos
     set status   = p_status,
         rastreio = v_ras,
         pago_em  = case when p_status in ('pago', 'moendo', 'enviado', 'entregue') then coalesce(pago_em, now()) else pago_em end
   where id = p_id
  returning * into v_ped;

  return v_ped;
end;
$function$;

-- ---------------------------------------------------------------------
-- Orçamento do carrinho: confere o estoque em gramas
-- ---------------------------------------------------------------------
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
    v_desc := case when v_cup.tipo = '%' then round(v_sub * v_cup.valor / 100, 2) else least(v_cup.valor, v_sub) end;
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
    'frete_gratis_acima', v_fg,
    'gratis', v_fg_cli or (v_fg is not null and (v_sub - v_desc) >= v_fg),
    'gratis_cliente', v_fg_cli,
    'embalagens', (select embalagens from public.conteudo_site where id = 1));
end;
$function$;

-- ---------------------------------------------------------------------
-- Venda fora do site (Financeiro › Nova venda): itens podem ter "peso"
-- p_itens: [{"cafe_id": "n4", "qtd": 2, "peso": 250}, ...]  (peso só para café)
-- ---------------------------------------------------------------------
create or replace function public.registrar_venda(p_canal text, p_itens jsonb, p_pagamento text,
  p_data date default current_date, p_cliente_id uuid default null, p_nome text default '', p_desconto numeric default 0)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_item     record;
  v_cafe     record;
  v_subtotal numeric := 0;
  v_preco    numeric;
  v_id       uuid;
begin
  perform privado.exige_admin();

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Escolha pelo menos um café vendido.' using errcode = 'P0001';
  end if;
  if coalesce(p_desconto, 0) < 0 then
    raise exception 'O desconto não pode ser negativo.' using errcode = 'P0001';
  end if;

  -- preço de cada linha (pelo tamanho, quando o café tem tabela)
  for v_item in select x.cafe_id, x.qtd, x.peso from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int, peso int) loop
    if v_item.cafe_id is null or coalesce(v_item.qtd, 0) <= 0 then
      raise exception 'Cada café vendido precisa de uma quantidade maior que zero.' using errcode = 'P0001';
    end if;
    select id, nome, preco, precos, perfil into v_cafe from public.cafes where id = v_item.cafe_id;
    if not found then
      raise exception 'Não encontramos o café %.', v_item.cafe_id using errcode = 'P0002';
    end if;
    v_preco := case when v_cafe.precos is not null then (v_cafe.precos->>coalesce(v_item.peso, 250)::text)::numeric end;
    if v_cafe.precos is not null and v_preco is null then
      raise exception 'O % não tem o pacote de % g.', v_cafe.nome, coalesce(v_item.peso, 250) using errcode = 'P0001';
    end if;
    v_subtotal := v_subtotal + coalesce(v_preco, v_cafe.preco) * v_item.qtd;
  end loop;

  -- confere o saldo por café (soma os tamanhos); ordem fixa evita travamento cruzado
  for v_item in
    select x.cafe_id, sum(x.qtd * privado.peso_estoque(c.perfil, x.peso))::int as qtd
      from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int, peso int)
      join public.cafes c on c.id = x.cafe_id
     group by x.cafe_id
     order by x.cafe_id
  loop
    select id, nome, estoque, perfil into v_cafe from public.cafes where id = v_item.cafe_id for update;
    if v_cafe.estoque < v_item.qtd then
      if v_cafe.perfil in ('kit', 'drip') then
        raise exception '% tem só % unidade(s) no estoque. Lance a entrada antes, ou diminua a quantidade.',
          v_cafe.nome, greatest(v_cafe.estoque, 0) using errcode = 'P0001';
      end if;
      raise exception '% tem só % kg no estoque. Lance a torra antes, ou diminua a quantidade.',
        v_cafe.nome, privado.fmt_kg(v_cafe.estoque) using errcode = 'P0001';
    end if;
  end loop;

  insert into public.lancamentos (data, tipo, canal, cliente_id, nome, itens, valor, pagamento)
  values (
    coalesce(p_data, current_date), 'entrada', p_canal, p_cliente_id, coalesce(p_nome, ''),
    (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('cafe_id', x.cafe_id, 'qtd', x.qtd, 'peso', x.peso)))
       from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int, peso int)),
    round(greatest(v_subtotal - coalesce(p_desconto, 0), 0), 2),
    p_pagamento
  )
  returning id into v_id;

  insert into public.estoque_movimentos (cafe_id, qtd, motivo, lancamento_id)
  select x.cafe_id, -sum(x.qtd * privado.peso_estoque(c.perfil, x.peso))::int, 'Venda ' || privado.nome_canal(p_canal), v_id
    from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int, peso int)
    join public.cafes c on c.id = x.cafe_id
   group by x.cafe_id;

  return v_id;
end;
$$;

-- textos do gatilho que protege o saldo
create or replace function privado.trava_estoque_direto()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() = 1 then
    if tg_op = 'INSERT' and new.estoque <> 0 then
      raise exception 'Café novo começa com estoque zero. Lance a entrada em Produtos e estoque.'
        using errcode = 'P0001';
    elsif tg_op = 'UPDATE' and new.estoque is distinct from old.estoque then
      raise exception 'O estoque muda só por Entrada ou Ajuste (Produtos e estoque), para o histórico continuar batendo.'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

comment on column public.cafes.estoque is 'Saldo: gramas para café; unidades para drip e kit (perfil). Muda só por estoque_movimentos.';
comment on column public.estoque_movimentos.qtd is 'Gramas para café; unidades para drip e kit. Positivo entra, negativo sai.';

-- ---------------------------------------------------------------------
-- Conversão dos dados de hoje
-- ---------------------------------------------------------------------
update public.estoque_movimentos m
   set qtd = m.qtd * coalesce(
         (select round(sum(pi.qtd * coalesce(pi.peso, 250))::numeric / nullif(sum(pi.qtd), 0))::int
            from public.pedido_itens pi
           where pi.pedido_id = m.pedido_id and pi.cafe_id = m.cafe_id), 250)
  from public.cafes c
 where c.id = m.cafe_id and c.perfil not in ('kit', 'drip');

alter table public.cafes disable trigger cafes_trava_estoque;
update public.cafes c
   set estoque = coalesce((select sum(m.qtd) from public.estoque_movimentos m where m.cafe_id = c.id), 0)
 where c.perfil not in ('kit', 'drip');
alter table public.cafes enable trigger cafes_trava_estoque;

insert into public.estoque_movimentos (cafe_id, qtd, motivo, ref)
select id, 1000 - estoque, 'Ajuste', 'Estoque passou a ser em kg: 1 kg provisório'
  from public.cafes
 where perfil not in ('kit', 'drip') and estoque > 0 and estoque <> 1000;
