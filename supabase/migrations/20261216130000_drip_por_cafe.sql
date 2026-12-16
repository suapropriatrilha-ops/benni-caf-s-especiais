-- =====================================================================
-- 16/12 (Edu): drip coffee por café, e o kit degustação sai do site
--
-- O cliente escolhe quantos drips quer DE CADA café. O drip não tem
-- estoque próprio: cada sachê tira 10 g do estoque do café escolhido
-- (valor provisório, o Gerson confirma; muda só em privado.drip_gramas).
-- Drip de café esgotado não passa. O café vai em pedido_itens.sabor_id
-- (coluna que já existia) e o nome dele em moagem, para aparecer nas telas.
-- Drip antigo sem café escolhido continua contando no estoque do próprio drip.
-- =====================================================================

create or replace function privado.drip_gramas()
returns int language sql immutable set search_path = '' as $$ select 10 $$;

-- de qual café sai o estoque do item
create or replace function privado.cafe_estoque(p_cafe text, p_perfil text, p_sabor text)
returns text language sql immutable set search_path = '' as $$
  select case when p_perfil = 'drip' and p_sabor is not null then p_sabor else p_cafe end;
$$;

-- quanto o item tira do estoque, por unidade
create or replace function privado.qtd_estoque(p_perfil text, p_peso int, p_sabor text)
returns int language sql immutable set search_path = '' as $$
  select case when p_perfil = 'drip' and p_sabor is not null then privado.drip_gramas()
              else privado.peso_estoque(p_perfil, p_peso) end;
$$;

revoke execute on function privado.drip_gramas()                   from public, anon;
revoke execute on function privado.cafe_estoque(text, text, text)  from public, anon;
revoke execute on function privado.qtd_estoque(text, int, text)    from public, anon;
grant  execute on function privado.drip_gramas()                   to authenticated, service_role;
grant  execute on function privado.cafe_estoque(text, text, text)  to authenticated, service_role;
grant  execute on function privado.qtd_estoque(text, int, text)    to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Orçamento do carrinho (site)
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
  v_base_c numeric(10,2);
  v_cup_cafe text;
  v_sabor  public.cafes;
  v_sab_id text;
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
    v_sab_id := null;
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
      -- 16/12: o drip é de um café da casa, escolhido pelo cliente; o estoque sai dele
      if v_cafe.perfil = 'drip' then
        select * into v_sabor from public.cafes
         where id = v_it->>'sabor' and ativo and perfil in ('classicos', 'frutados', 'fermentados');
        if not found then
          raise exception 'O café de um dos drips não está mais à venda. Tire o drip do carrinho e escolha de novo.' using errcode = 'P0001';
        end if;
        v_sab_id := v_sabor.id;
        v_moagem := v_sabor.nome;
      end if;
    end if;
    v_sub := v_sub + v_preco * v_qtd;
    v_itens := v_itens || jsonb_build_object('cafe_id', v_cafe.id, 'nome', v_cafe.nome, 'perfil', v_cafe.perfil,
      'qtd', v_qtd, 'peso', v_peso, 'moagem', v_moagem, 'preco_unit', v_preco, 'sabor_id', v_sab_id);
  end loop;

  -- estoque: café em gramas (qtd × peso do pacote; drip tira 10 g do café escolhido), kit em unidades
  select c.nome, c.estoque, c.perfil, s.qtd, s.drips into v_falta
    from (select privado.cafe_estoque(x->>'cafe_id', x->>'perfil', x->>'sabor_id') as id,
                 sum((x->>'qtd')::int * privado.qtd_estoque(x->>'perfil', nullif(x->>'peso', '')::int, x->>'sabor_id')) as qtd,
                 bool_or(x->>'sabor_id' is not null) as drips
            from jsonb_array_elements(v_itens) x group by 1) s
    join public.cafes c on c.id = s.id
   where c.estoque < s.qtd
   limit 1;
  if found then
    if v_falta.perfil in ('kit', 'drip') then
      raise exception '% tem só % unidade(s) agora. Diminua a quantidade no carrinho.', v_falta.nome, greatest(v_falta.estoque, 0)
        using errcode = 'P0001';
    end if;
    if v_falta.drips then
      raise exception '% tem só % kg agora, e cada drip usa % g. Diminua a quantidade no carrinho.', v_falta.nome, privado.fmt_kg(v_falta.estoque), privado.drip_gramas()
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
-- Pedido do site: grava o café do drip
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.criar_pedido_site(p_itens jsonb, p_cupom text, p_cliente jsonb, p_entrega jsonb, p_frete numeric, p_pagamento text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_orc   jsonb;
  v_nome  text := trim(coalesce(p_cliente->>'nome', ''));
  v_email text := lower(trim(coalesce(p_cliente->>'email', '')));
  v_cpf   text := regexp_replace(coalesce(p_cliente->>'cpf', ''), '\D', '', 'g');
  v_tel   text := nullif(trim(coalesce(p_cliente->>'telefone', '')), '');
  -- "Como conheceu a Benni?" (opcional). Fora da lista vira vazio.
  v_ori   text := nullif(lower(trim(coalesce(p_cliente->>'origem', ''))), '');
  v_det   text := left(trim(coalesce(p_cliente->>'origem_detalhe', '')), 120);
  v_cep   text := regexp_replace(coalesce(p_entrega->>'cep', ''), '\D', '', 'g');
  v_uf    text := upper(trim(coalesce(p_entrega->>'uf', '')));
  v_cli   uuid;
  v_frete numeric(10,2);
  v_ped   public.pedidos;
begin
  if v_nome = '' then raise exception 'Informe seu nome.' using errcode = 'P0001'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Confira o e-mail: ele parece incompleto.' using errcode = 'P0001'; end if;
  if length(v_cpf) <> 11 then raise exception 'O CPF precisa ter 11 números.' using errcode = 'P0001'; end if;
  if length(v_cep) <> 8 then raise exception 'O CEP precisa ter 8 números.' using errcode = 'P0001'; end if;
  if v_uf !~ '^[A-Z]{2}$' then raise exception 'Informe o estado (UF) da entrega.' using errcode = 'P0001'; end if;
  if trim(coalesce(p_entrega->>'rua', '')) = '' or trim(coalesce(p_entrega->>'numero', '')) = '' or trim(coalesce(p_entrega->>'cidade', '')) = '' then
    raise exception 'Complete o endereço: rua, número e cidade.' using errcode = 'P0001';
  end if;
  if p_pagamento not in ('Pix', 'Cartão') then raise exception 'Forma de pagamento desconhecida.' using errcode = 'P0001'; end if;
  if p_frete is null or p_frete < 0 then raise exception 'Calcule o frete antes de pagar.' using errcode = 'P0001'; end if;

  if v_ori is not null and v_ori not in ('instagram', 'indicacao', 'google', 'whatsapp', 'feira', 'embalagem', 'outro') then v_ori := null; end if;
  if v_ori is distinct from 'outro' and v_ori is distinct from 'indicacao' then v_det := ''; end if;

  v_orc := public.orcar_carrinho(p_itens, p_cupom, v_email);
  v_frete := case when (v_orc->>'gratis')::boolean then 0 else round(p_frete, 2) end;

  select id into v_cli from public.clientes where lower(email) = v_email order by criado_em limit 1;
  if v_cli is null then
    insert into public.clientes (nome, email, cpf, telefone, origem, origem_detalhe, cidade, uf, cep, endereco)
    values (v_nome, v_email, v_cpf, v_tel, coalesce(v_ori, 'site'), v_det, trim(p_entrega->>'cidade'), v_uf, v_cep,
            concat_ws(', ', trim(p_entrega->>'rua'), trim(p_entrega->>'numero'), nullif(trim(p_entrega->>'complemento'), ''), nullif(trim(p_entrega->>'bairro'), '')))
    returning id into v_cli;
  else
    update public.clientes
       set cpf = v_cpf, telefone = coalesce(v_tel, telefone),
           -- origem: só preenche quem ainda está como "site" (não apaga o que o dono anotou)
           origem = case when origem = 'site' and v_ori is not null then v_ori else origem end,
           origem_detalhe = case when origem = 'site' and v_ori is not null then v_det else origem_detalhe end,
           cidade = trim(p_entrega->>'cidade'), uf = v_uf, cep = v_cep,
           endereco = concat_ws(', ', trim(p_entrega->>'rua'), trim(p_entrega->>'numero'), nullif(trim(p_entrega->>'complemento'), ''), nullif(trim(p_entrega->>'bairro'), ''))
     where id = v_cli;
  end if;

  insert into public.pedidos (cliente_id, status, origem, pagamento, subtotal, desconto, frete, total, cupom_codigo, entrega)
  values (v_cli, 'aguardando', 'avulso', p_pagamento,
          (v_orc->>'subtotal')::numeric, (v_orc->>'desconto')::numeric, v_frete,
          (v_orc->>'base')::numeric + v_frete, v_orc->>'cupom',
          jsonb_build_object('nome', v_nome, 'cep', v_cep, 'cidade', trim(p_entrega->>'cidade'), 'uf', v_uf,
                             'rua', trim(p_entrega->>'rua'), 'numero', trim(p_entrega->>'numero'),
                             'complemento', trim(coalesce(p_entrega->>'complemento', '')), 'bairro', trim(coalesce(p_entrega->>'bairro', '')),
                             'servico', coalesce(p_entrega->'servico', '{}'::jsonb)))
  returning * into v_ped;

  insert into public.pedido_itens (pedido_id, cafe_id, qtd, peso, moagem, preco_unit, sabor_id)
  select v_ped.id, x->>'cafe_id', (x->>'qtd')::int, (x->>'peso')::smallint, x->>'moagem', (x->>'preco_unit')::numeric, x->>'sabor_id'
    from jsonb_array_elements(v_orc->'itens') x;

  return jsonb_build_object('id', v_ped.id, 'chave', v_ped.chave, 'subtotal', v_ped.subtotal, 'desconto', v_ped.desconto,
                            'frete', v_ped.frete, 'total', v_ped.total, 'cliente_id', v_cli, 'itens', v_orc->'itens');
end;
$function$;

-- ---------------------------------------------------------------------
-- Lançar pedido (painel)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lancar_pedido_painel(p_cliente_id uuid, p_cliente jsonb, p_itens jsonb, p_canal text, p_pagamento text, p_status text, p_frete numeric DEFAULT 0, p_desconto numeric DEFAULT 0, p_entrega jsonb DEFAULT '{}'::jsonb, p_obs text DEFAULT ''::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_cli    uuid := p_cliente_id;
  v_it     jsonb;
  v_cafe   public.cafes;
  v_qtd    int;
  v_peso   int;
  v_moagem text;
  v_preco  numeric(10,2);
  v_sub    numeric(10,2) := 0;
  v_ped    bigint;
  v_falta  record;
  v_nome   text  := left(trim(coalesce(p_cliente->>'nome', '')), 120);
  v_email  text  := lower(nullif(trim(coalesce(p_cliente->>'email', '')), ''));
  v_tel    text  := nullif(trim(coalesce(p_cliente->>'telefone', '')), '');
  v_insta  text  := nullif(trim(coalesce(p_cliente->>'instagram', '')), '');
  v_ent    jsonb := coalesce(p_entrega, '{}'::jsonb);
  v_maos   boolean;
  v_sabor  public.cafes;
  v_sab_id text;
begin
  perform privado.exige_admin();

  if p_canal not in ('whatsapp', 'instagram', 'feira', 'loja', 'outro') then
    raise exception 'Escolha de onde veio o pedido.' using errcode = 'P0001';
  end if;
  if p_pagamento not in ('Pix', 'Cartão', 'Dinheiro', 'Transferência', 'Outro') then
    raise exception 'Escolha a forma de pagamento.' using errcode = 'P0001';
  end if;
  if p_status not in ('aguardando', 'pago', 'moendo', 'entregue') then
    raise exception 'Situação inválida para um pedido novo.' using errcode = 'P0001';
  end if;
  if coalesce(p_frete, 0) < 0 or coalesce(p_desconto, 0) < 0 then
    raise exception 'Frete e desconto não podem ser negativos.' using errcode = 'P0001';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Escolha pelo menos um café.' using errcode = 'P0001';
  end if;

  -- cliente: o escolhido, um que já tem o mesmo e-mail, ou um novo
  if v_cli is not null then
    perform 1 from public.clientes where id = v_cli;
    if not found then raise exception 'Não encontramos esse cliente.' using errcode = 'P0002'; end if;
  else
    if v_nome = '' then
      raise exception 'Digite o nome do cliente.' using errcode = 'P0001';
    end if;
    if coalesce(v_email, v_tel, v_insta) is null then
      raise exception 'Informe pelo menos um contato do cliente: celular, e-mail ou Instagram.' using errcode = 'P0001';
    end if;
    if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'O e-mail % não parece certo.', v_email using errcode = 'P0001';
    end if;
    if v_email is not null then
      select id into v_cli from public.clientes where lower(email) = v_email limit 1;
    end if;
    if v_cli is null then
      insert into public.clientes (nome, email, telefone, instagram, origem)
      values (v_nome, v_email, v_tel, v_insta, case when p_canal in ('whatsapp', 'instagram', 'feira', 'loja') then p_canal else 'whatsapp' end)
      returning id into v_cli;
    end if;
  end if;

  v_maos := not (v_ent ? 'cep') or coalesce(trim(v_ent->>'cep'), '') = '';
  v_ent := case when v_maos
                then jsonb_build_object('servico', jsonb_build_object('id', 'gratis', 'nome', 'Entrega em mãos ou retirada', 'empresa', '', 'em_maos', true, 'prazo', null))
                else jsonb_strip_nulls(jsonb_build_object(
                  'nome', (select nome from public.clientes where id = v_cli),
                  'cep', regexp_replace(v_ent->>'cep', '\D', '', 'g'), 'rua', v_ent->>'rua', 'numero', v_ent->>'numero',
                  'complemento', v_ent->>'complemento', 'bairro', v_ent->>'bairro', 'cidade', v_ent->>'cidade',
                  'uf', upper(nullif(trim(coalesce(v_ent->>'uf', '')), ''))))
           end;

  insert into public.pedidos (cliente_id, status, origem, canal, pagamento, frete, entrega, obs)
  values (v_cli, 'aguardando', 'painel', p_canal, p_pagamento, round(coalesce(p_frete, 0), 2), v_ent, left(coalesce(p_obs, ''), 500))
  returning id into v_ped;

  for v_it in select * from jsonb_array_elements(p_itens) loop
    select * into v_cafe from public.cafes where id = v_it->>'cafe_id';
    if not found then
      raise exception 'Não encontramos o café %.', v_it->>'cafe_id' using errcode = 'P0002';
    end if;
    v_qtd := coalesce((v_it->>'qtd')::int, 0);
    if v_qtd < 1 or v_qtd > 200 then
      raise exception 'Quantidade inválida para %.', v_cafe.nome using errcode = 'P0001';
    end if;
    v_moagem := left(trim(coalesce(v_it->>'moagem', '')), 80);
    v_sab_id := null;
    if v_cafe.perfil = 'drip' then
      -- 16/12: drip é de um café da casa; o estoque sai dele (10 g por drip)
      select * into v_sabor from public.cafes
       where id = v_it->>'sabor' and perfil in ('classicos', 'frutados', 'fermentados');
      if not found then
        raise exception 'Escolha de qual café é o drip.' using errcode = 'P0001';
      end if;
      v_peso := null; v_preco := v_cafe.preco; v_sab_id := v_sabor.id; v_moagem := v_sabor.nome;
    elsif v_cafe.perfil = 'kit' then
      v_peso := null; v_preco := v_cafe.preco;
      if v_moagem = '' then v_moagem := 'Sachês prontos'; end if;
    else
      v_peso := coalesce((v_it->>'peso')::int, 250);
      v_preco := case when v_cafe.precos is not null then (v_cafe.precos->>v_peso::text)::numeric else v_cafe.preco end;
      if v_preco is null then
        raise exception 'O % não tem o pacote de % g.', v_cafe.nome, v_peso using errcode = 'P0001';
      end if;
      if v_moagem = '' then v_moagem := 'Em grão'; end if;
    end if;
    insert into public.pedido_itens (pedido_id, cafe_id, qtd, peso, moagem, preco_unit, sabor_id)
    values (v_ped, v_cafe.id, v_qtd, v_peso, v_moagem, v_preco, v_sab_id);
    v_sub := v_sub + v_preco * v_qtd;
  end loop;

  update public.pedidos
     set subtotal = round(v_sub, 2),
         desconto = round(least(coalesce(p_desconto, 0), v_sub), 2),
         total    = round(greatest(v_sub - coalesce(p_desconto, 0), 0) + coalesce(p_frete, 0), 2)
   where id = v_ped;

  -- estoque: confere antes de baixar (pedido "aguardando" não baixa, igual ao site)
  if p_status <> 'aguardando' then
    select c.nome, c.estoque, c.perfil, s.qtd into v_falta
      from (select privado.cafe_estoque(pi.cafe_id, c2.perfil, pi.sabor_id) as cafe_id,
                   sum(pi.qtd * privado.qtd_estoque(c2.perfil, pi.peso, pi.sabor_id)) as qtd
              from public.pedido_itens pi join public.cafes c2 on c2.id = pi.cafe_id
             where pi.pedido_id = v_ped group by 1) s
      join public.cafes c on c.id = s.cafe_id
     where c.estoque < s.qtd
     limit 1;
    if found then
      raise exception '% tem só % no estoque. Lance a entrada em Produtos e estoque antes, ou diminua a quantidade.',
        v_falta.nome, case when v_falta.perfil in ('kit', 'drip') then greatest(v_falta.estoque, 0) || ' unidade(s)' else privado.fmt_kg(v_falta.estoque) || ' kg' end
        using errcode = 'P0001';
    end if;
    perform privado.aplicar_status_pedido(v_ped, p_status, null);
  end if;

  return v_ped;
end;
$function$;

-- ---------------------------------------------------------------------
-- Baixa do estoque quando o pedido é pago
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
      from (select privado.cafe_estoque(pi.cafe_id, c.perfil, pi.sabor_id) as cafe_id,
                   sum(pi.qtd * privado.qtd_estoque(c.perfil, pi.peso, pi.sabor_id))::int as qtd
              from public.pedido_itens pi join public.cafes c on c.id = pi.cafe_id
             where pi.pedido_id = p_id group by 1) i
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
-- Venda fora do site (painel)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_venda(p_canal text, p_itens jsonb, p_pagamento text, p_data date DEFAULT CURRENT_DATE, p_cliente_id uuid DEFAULT NULL::uuid, p_nome text DEFAULT ''::text, p_desconto numeric DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  for v_item in select x.cafe_id, x.qtd, x.peso, x.sabor from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int, peso int, sabor text) loop
    if v_item.cafe_id is null or coalesce(v_item.qtd, 0) <= 0 then
      raise exception 'Cada café vendido precisa de uma quantidade maior que zero.' using errcode = 'P0001';
    end if;
    select id, nome, preco, precos, perfil into v_cafe from public.cafes where id = v_item.cafe_id;
    if not found then
      raise exception 'Não encontramos o café %.', v_item.cafe_id using errcode = 'P0002';
    end if;
    if v_cafe.perfil = 'drip' and not exists (select 1 from public.cafes
        where id = v_item.sabor and perfil in ('classicos', 'frutados', 'fermentados')) then
      raise exception 'Escolha de qual café é o drip.' using errcode = 'P0001';
    end if;
    v_preco := case when v_cafe.precos is not null then (v_cafe.precos->>coalesce(v_item.peso, 250)::text)::numeric end;
    if v_cafe.precos is not null and v_preco is null then
      raise exception 'O % não tem o pacote de % g.', v_cafe.nome, coalesce(v_item.peso, 250) using errcode = 'P0001';
    end if;
    v_subtotal := v_subtotal + coalesce(v_preco, v_cafe.preco) * v_item.qtd;
  end loop;

  -- confere o saldo por café (soma os tamanhos); ordem fixa evita travamento cruzado
  for v_item in
    select privado.cafe_estoque(x.cafe_id, c.perfil, x.sabor) as cafe_id,
           sum(x.qtd * privado.qtd_estoque(c.perfil, x.peso, x.sabor))::int as qtd
      from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int, peso int, sabor text)
      join public.cafes c on c.id = x.cafe_id
     group by 1
     order by 1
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
    (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('cafe_id', x.cafe_id, 'qtd', x.qtd, 'peso', x.peso, 'sabor', x.sabor)))
       from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int, peso int, sabor text)),
    round(greatest(v_subtotal - coalesce(p_desconto, 0), 0), 2),
    p_pagamento
  )
  returning id into v_id;

  insert into public.estoque_movimentos (cafe_id, qtd, motivo, lancamento_id)
  select privado.cafe_estoque(x.cafe_id, c.perfil, x.sabor),
         -sum(x.qtd * privado.qtd_estoque(c.perfil, x.peso, x.sabor))::int, 'Venda ' || privado.nome_canal(p_canal), v_id
    from jsonb_to_recordset(p_itens) as x(cafe_id text, qtd int, peso int, sabor text)
    join public.cafes c on c.id = x.cafe_id
   group by 1;

  return v_id;
end;
$function$;

-- ---------------------------------------------------------------------
-- Kit degustação sai do site (fica no painel, desativado)
-- ---------------------------------------------------------------------
update public.cafes set ativo = false where id = 'kit-drip';
