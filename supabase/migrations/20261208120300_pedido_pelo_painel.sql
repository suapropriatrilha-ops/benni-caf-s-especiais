-- =====================================================================
-- Benni Cafés · Pedido lançado pelo painel (08/12, pedido do Edu)
--
-- Venda que saiu pelo WhatsApp, Instagram, feira ou balcão entra como
-- PEDIDO de verdade: aparece em Pedidos, na fila para separar, no
-- Financeiro (pelo canal) e baixa o estoque em gramas, como o site.
--   origem = 'painel'; canal = de onde veio; obs = anotação do dono.
-- Preço vem do cadastro (pelo tamanho); o dono ajusta com o desconto.
-- =====================================================================

alter table public.pedidos drop constraint pedidos_origem_check;
alter table public.pedidos add constraint pedidos_origem_check
  check (origem in ('avulso', 'clube', 'embalagem', 'embalagem-extra', 'painel'));

alter table public.pedidos drop constraint pedidos_pagamento_check;
alter table public.pedidos add constraint pedidos_pagamento_check
  check (pagamento in ('Pix', 'Cartão', 'Dinheiro', 'Transferência', 'Outro'));

alter table public.pedidos add column if not exists canal text
  check (canal is null or canal in ('whatsapp', 'instagram', 'feira', 'loja', 'outro'));
alter table public.pedidos add column if not exists obs text not null default '';

-- Pix "aguardando" lançado pelo dono não é cobrança do Mercado Pago: não cancela sozinho
create or replace function privado.cancelar_pix_vencidos()
returns int
language plpgsql
set search_path = ''
as $$
declare
  r record;
  n int := 0;
begin
  for r in select id from public.pedidos
            where status = 'aguardando' and pagamento = 'Pix' and origem <> 'painel'
              and criado_em < now() - interval '35 minutes'
            for update skip locked
  loop
    perform privado.aplicar_status_pedido(r.id, 'cancelado');
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function privado.cancelar_pix_vencidos() from public, anon, authenticated;

-- O dono já combinou o pagamento com o cliente: pedido do painel não manda
-- "pagamento confirmado". O de envio (com rastreio) e o de entregue continuam.
create or replace function privado.fila_email_pedido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_tipo  text := case when new.status = 'pago' then 'confirmado'
                       when new.status = 'enviado' then 'enviado'
                       when new.status = 'entregue' then 'entregue' end;
begin
  if v_tipo is null or new.status is not distinct from old.status then return new; end if;
  if new.origem = 'painel' and v_tipo = 'confirmado' then return new; end if;
  select nullif(trim(c.email), '') into v_email from public.clientes c where c.id = new.cliente_id;
  if v_email is null then return new; end if;
  insert into privado.emails_fila (pedido_id, tipo, para) values (new.id, v_tipo, lower(v_email))
  on conflict (pedido_id, tipo) do nothing;
  return new;
end;
$$;
revoke execute on function privado.fila_email_pedido() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- p_cliente_id: cliente que já existe; ou p_cliente {nome, telefone, email, instagram}
-- p_itens: [{"cafe_id":"n2","qtd":2,"peso":250,"moagem":"Moído"}]  (peso só para café)
-- p_status: aguardando | pago | moendo | entregue
-- p_entrega: {} = em mãos/retirada; ou {cep, rua, numero, complemento, bairro, cidade, uf}
-- ---------------------------------------------------------------------
create or replace function public.lancar_pedido_painel(
  p_cliente_id uuid, p_cliente jsonb, p_itens jsonb, p_canal text, p_pagamento text, p_status text,
  p_frete numeric default 0, p_desconto numeric default 0, p_entrega jsonb default '{}'::jsonb, p_obs text default '')
returns bigint
language plpgsql
set search_path = ''
as $$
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
    if v_cafe.perfil in ('kit', 'drip') then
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
    insert into public.pedido_itens (pedido_id, cafe_id, qtd, peso, moagem, preco_unit)
    values (v_ped, v_cafe.id, v_qtd, v_peso, v_moagem, v_preco);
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
      from (select pi.cafe_id, sum(pi.qtd * privado.peso_estoque(c2.perfil, pi.peso)) as qtd
              from public.pedido_itens pi join public.cafes c2 on c2.id = pi.cafe_id
             where pi.pedido_id = v_ped group by pi.cafe_id) s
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
$$;
revoke execute on function public.lancar_pedido_painel(uuid, jsonb, jsonb, text, text, text, numeric, numeric, jsonb, text) from public, anon;
grant  execute on function public.lancar_pedido_painel(uuid, jsonb, jsonb, text, text, text, numeric, numeric, jsonb, text) to authenticated;
