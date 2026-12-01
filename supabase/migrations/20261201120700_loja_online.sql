-- =====================================================================
-- Benni Cafés · 08 · Loja online: frete (Melhor Envio) e pagamento (Mercado Pago)
--
-- Quem chama estas funções são as Edge Functions (frete, checkout e
-- mp-webhook), com a chave de serviço. O navegador nunca manda preço,
-- desconto nem frete: só o que quer comprar. Tudo é recalculado aqui.
--
--   orcar_carrinho       preço de cada item pelo cadastro, estoque, cupom,
--                        e se já passou do frete grátis
--   criar_pedido_site    cliente (acha pelo e-mail) + pedido "aguardando"
--   registrar_pagamento_mp
--                        o aviso do Mercado Pago, já conferido na API dele:
--                        aprovado vira "pago" (baixa estoque, conta o cupom),
--                        recusado/expirado cancela. Repetido não duplica.
--   status_pedido_site   a página de obrigado/Pix pergunta "já pagou?"
--                        com o número e a chave secreta do pedido
--
-- Também: pedidos.chave (para o cliente consultar o próprio pedido sem
-- login, sem dar para adivinhar o dos outros), o registro pagamentos_mp
-- (todo aviso que chega, com o problema quando há) e as medidas das
-- embalagens para a cotação, em conteudo_site.embalagens (coluna à parte
-- porque o painel regrava conteudo_site.dados inteiro).
-- =====================================================================

-- 1) estrutura -----------------------------------------------------------
alter table public.pedidos add column chave uuid not null default gen_random_uuid();
comment on column public.pedidos.chave is 'Segredo do pedido: o cliente consulta a situação com número + chave, sem login.';

alter table public.conteudo_site add column embalagens jsonb not null default '{}'::jsonb
  check (jsonb_typeof(embalagens) = 'object');
comment on column public.conteudo_site.embalagens is
  'Peso (kg) e caixa (cm) de cada embalagem, para a cotação do Melhor Envio. Chave = gramas do pacote, "drip" ou "kit-drip".';
-- ESTIMATIVAS (01/12): trocar pelas medidas reais que o dono passar.
update public.conteudo_site set embalagens = '{
  "50":  {"peso": 0.08, "altura": 4, "largura": 8,  "comprimento": 12},
  "100": {"peso": 0.13, "altura": 5, "largura": 9,  "comprimento": 14},
  "200": {"peso": 0.24, "altura": 6, "largura": 11, "comprimento": 18},
  "250": {"peso": 0.30, "altura": 7, "largura": 13, "comprimento": 20},
  "300": {"peso": 0.35, "altura": 7, "largura": 13, "comprimento": 21},
  "400": {"peso": 0.46, "altura": 8, "largura": 15, "comprimento": 23},
  "500": {"peso": 0.56, "altura": 8, "largura": 16, "comprimento": 25},
  "600": {"peso": 0.67, "altura": 9, "largura": 16, "comprimento": 26},
  "drip":     {"peso": 0.015, "altura": 1, "largura": 8,  "comprimento": 10},
  "kit-drip": {"peso": 0.20,  "altura": 6, "largura": 15, "comprimento": 15},
  "estimativa": true
}'::jsonb where id = 1;

create table public.pagamentos_mp (
  id            bigint generated always as identity primary key,
  pedido_id     bigint references public.pedidos (id) on delete set null,
  mp_id         text not null,
  status        text not null,
  status_detalhe text not null default '',
  valor         numeric(10,2),
  metodo        text not null default '',
  resultado     text not null default '',   -- o que foi feito: pago, cancelado, ja_pago, pendente...
  problema      text not null default '',   -- quando algo não bate e o dono precisa olhar
  recebido_em   timestamptz not null default now()
);
create index pagamentos_mp_pedido on public.pagamentos_mp (pedido_id);
comment on table public.pagamentos_mp is 'Todo aviso de pagamento do Mercado Pago que chegou, já conferido na API dele.';
alter table public.pagamentos_mp enable row level security;
grant usage on schema privado to service_role;
revoke all on public.pagamentos_mp from anon;
revoke insert, update, delete, truncate on public.pagamentos_mp from authenticated;
create policy "dono: pagamentos" on public.pagamentos_mp for select to authenticated using ((select privado.e_admin()));

-- 2) situação do pedido: o miolo vai para o privado, para o webhook usar --
-- (mudar_status_pedido continua igual para o painel: confere o dono e chama este)
create or replace function privado.aplicar_status_pedido(p_id bigint, p_status text, p_rastreio text default null)
returns public.pedidos
language plpgsql
set search_path = ''
as $$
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
      from (select cafe_id, sum(qtd) as qtd from public.pedido_itens where pedido_id = p_id group by cafe_id) i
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
$$;
revoke execute on function privado.aplicar_status_pedido(bigint, text, text) from public, anon;
grant  execute on function privado.aplicar_status_pedido(bigint, text, text) to authenticated, service_role;

create or replace function public.mudar_status_pedido(p_id bigint, p_status text, p_rastreio text default null)
returns public.pedidos
language plpgsql
set search_path = ''
as $$
begin
  perform privado.exige_admin();
  return privado.aplicar_status_pedido(p_id, p_status, p_rastreio);
end;
$$;
revoke execute on function public.mudar_status_pedido(bigint, text, text) from public, anon;
grant  execute on function public.mudar_status_pedido(bigint, text, text) to authenticated;

-- 3) orçamento do carrinho ------------------------------------------------
-- p_itens: [{"cafe_id":"n4","qtd":2,"peso":250,"moagem":"Moído"}, ...]
create or replace function public.orcar_carrinho(p_itens jsonb, p_cupom text default null, p_email text default null)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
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

  -- estoque: soma por café (o mesmo café pode vir em dois tamanhos)
  select c.nome, c.estoque, s.qtd into v_falta
    from (select x->>'cafe_id' as id, sum((x->>'qtd')::int) as qtd from jsonb_array_elements(v_itens) x group by 1) s
    join public.cafes c on c.id = s.id
   where c.estoque < s.qtd
   limit 1;
  if found then
    raise exception '% tem só % pacote(s) agora. Diminua a quantidade no carrinho.', v_falta.nome, greatest(v_falta.estoque, 0)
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

  return jsonb_build_object(
    'itens', v_itens,
    'subtotal', round(v_sub, 2),
    'desconto', v_desc,
    'base', round(v_sub - v_desc, 2),
    'cupom', nullif(v_cod, ''),
    'frete_gratis_acima', v_fg,
    'gratis', v_fg is not null and (v_sub - v_desc) >= v_fg,
    'embalagens', (select embalagens from public.conteudo_site where id = 1));
end;
$$;
revoke execute on function public.orcar_carrinho(jsonb, text, text) from public, anon, authenticated;
grant  execute on function public.orcar_carrinho(jsonb, text, text) to service_role;

-- 4) criar o pedido -------------------------------------------------------
-- p_cliente: {nome, email, cpf, telefone}
-- p_entrega: {cep, cidade, uf, rua, numero, complemento, bairro, servico:{id,nome,empresa,prazo}}
-- p_frete:   valor cotado pela Edge Function (o navegador não manda frete)
create or replace function public.criar_pedido_site(p_itens jsonb, p_cupom text, p_cliente jsonb, p_entrega jsonb,
                                                    p_frete numeric, p_pagamento text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_orc   jsonb;
  v_nome  text := trim(coalesce(p_cliente->>'nome', ''));
  v_email text := lower(trim(coalesce(p_cliente->>'email', '')));
  v_cpf   text := regexp_replace(coalesce(p_cliente->>'cpf', ''), '\D', '', 'g');
  v_tel   text := nullif(trim(coalesce(p_cliente->>'telefone', '')), '');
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

  v_orc := public.orcar_carrinho(p_itens, p_cupom, v_email);
  v_frete := case when (v_orc->>'gratis')::boolean then 0 else round(p_frete, 2) end;

  select id into v_cli from public.clientes where lower(email) = v_email order by criado_em limit 1;
  if v_cli is null then
    insert into public.clientes (nome, email, cpf, telefone, origem, cidade, uf, cep, endereco)
    values (v_nome, v_email, v_cpf, v_tel, 'site', trim(p_entrega->>'cidade'), v_uf, v_cep,
            concat_ws(', ', trim(p_entrega->>'rua'), trim(p_entrega->>'numero'), nullif(trim(p_entrega->>'complemento'), ''), nullif(trim(p_entrega->>'bairro'), '')))
    returning id into v_cli;
  else
    update public.clientes
       set cpf = v_cpf, telefone = coalesce(v_tel, telefone),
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

  insert into public.pedido_itens (pedido_id, cafe_id, qtd, peso, moagem, preco_unit)
  select v_ped.id, x->>'cafe_id', (x->>'qtd')::int, (x->>'peso')::smallint, x->>'moagem', (x->>'preco_unit')::numeric
    from jsonb_array_elements(v_orc->'itens') x;

  return jsonb_build_object('id', v_ped.id, 'chave', v_ped.chave, 'subtotal', v_ped.subtotal, 'desconto', v_ped.desconto,
                            'frete', v_ped.frete, 'total', v_ped.total, 'cliente_id', v_cli, 'itens', v_orc->'itens');
end;
$$;
revoke execute on function public.criar_pedido_site(jsonb, text, jsonb, jsonb, numeric, text) from public, anon, authenticated;
grant  execute on function public.criar_pedido_site(jsonb, text, jsonb, jsonb, numeric, text) to service_role;

-- 5) aviso do Mercado Pago ------------------------------------------------
-- Recebe o pagamento JÁ CONSULTADO na API do Mercado Pago (a Edge Function
-- não confia no corpo do aviso). Idempotente: o mesmo aviso pode chegar várias vezes.
create or replace function public.registrar_pagamento_mp(p_pedido bigint, p_mp_id text, p_status text, p_detalhe text,
                                                         p_valor numeric, p_metodo text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_ped  public.pedidos;
  v_res  text;
  v_prob text := '';
begin
  select * into v_ped from public.pedidos where id = p_pedido for update;
  if not found then
    insert into public.pagamentos_mp (pedido_id, mp_id, status, status_detalhe, valor, metodo, resultado, problema)
    values (null, p_mp_id, p_status, coalesce(p_detalhe, ''), p_valor, coalesce(p_metodo, ''), 'ignorado',
            'Pagamento sem pedido correspondente (referência ' || coalesce(p_pedido::text, 'vazia') || ').');
    return 'sem_pedido';
  end if;

  if p_status = 'approved' then
    if abs(coalesce(p_valor, 0) - v_ped.total) > 0.01 then
      v_res := 'valor_diferente';
      v_prob := format('Pago R$ %s, mas o pedido é de R$ %s. O pedido NÃO foi marcado como pago: confira no Mercado Pago.', p_valor, v_ped.total);
    elsif v_ped.status in ('aguardando', 'cancelado') then
      if v_ped.status = 'cancelado' then
        v_prob := 'O pagamento foi aprovado depois de o pedido ter sido cancelado. Ele voltou para "pago": confira o estoque.';
      end if;
      perform privado.aplicar_status_pedido(p_pedido, 'pago', null);
      update public.pedidos
         set mp_pagamento_id = p_mp_id,
             pagamento = case when p_metodo = 'pix' then 'Pix' else 'Cartão' end
       where id = p_pedido;
      if v_ped.cupom_codigo is not null then
        update public.cupons set usos = usos + 1 where codigo = v_ped.cupom_codigo;
      end if;
      v_res := 'pago';
    elsif v_ped.mp_pagamento_id = p_mp_id then
      v_res := 'ja_pago';
    else
      v_res := 'duplicado';
      v_prob := 'Segundo pagamento aprovado para um pedido que já estava pago. Provável cobrança em dobro: estorne um deles no Mercado Pago.';
    end if;

  elsif p_status in ('rejected', 'cancelled') then
    if v_ped.status = 'aguardando' then
      perform privado.aplicar_status_pedido(p_pedido, 'cancelado', null);
      v_res := 'cancelado';
    else
      v_res := 'ignorado';
    end if;

  elsif p_status in ('refunded', 'charged_back') then
    v_res := 'estorno';
    v_prob := case when p_status = 'refunded' then 'Pagamento devolvido ao cliente no Mercado Pago.'
                   else 'O cliente contestou a compra no cartão (chargeback).' end
              || ' O pedido não muda sozinho: decida no painel se cancela.';
  else
    v_res := 'pendente';
  end if;

  insert into public.pagamentos_mp (pedido_id, mp_id, status, status_detalhe, valor, metodo, resultado, problema)
  values (p_pedido, p_mp_id, p_status, coalesce(p_detalhe, ''), p_valor, coalesce(p_metodo, ''), v_res, v_prob);
  return v_res;
end;
$$;
revoke execute on function public.registrar_pagamento_mp(bigint, text, text, text, numeric, text) from public, anon, authenticated;
grant  execute on function public.registrar_pagamento_mp(bigint, text, text, text, numeric, text) to service_role;

-- 6) o cliente pergunta pela situação do próprio pedido -------------------
create or replace function public.status_pedido_site(p_id bigint, p_chave uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'id', p.id, 'status', p.status, 'pagamento', p.pagamento,
           'subtotal', p.subtotal, 'desconto', p.desconto, 'frete', p.frete, 'total', p.total,
           'nome', split_part(c.nome, ' ', 1), 'email', c.email,
           'itens', coalesce((select jsonb_agg(jsonb_build_object('nome', f.nome, 'qtd', i.qtd, 'peso', i.peso,
                                                                  'moagem', i.moagem, 'preco_unit', i.preco_unit) order by i.id)
                                from public.pedido_itens i join public.cafes f on f.id = i.cafe_id
                               where i.pedido_id = p.id), '[]'::jsonb))
    from public.pedidos p join public.clientes c on c.id = p.cliente_id
   where p.id = p_id and p.chave = p_chave and p.origem = 'avulso';
$$;
revoke execute on function public.status_pedido_site(bigint, uuid) from public;
grant  execute on function public.status_pedido_site(bigint, uuid) to anon, authenticated;
