-- =====================================================================
-- Benni Cafés · 09 · "Como conheceu a Benni?" no cadastro da compra
--
-- Pedido do Edu (01/12): a pessoa diz de onde veio ao se cadastrar
-- (opções prontas e "Outro" com texto opcional). A resposta é opcional.
--   * clientes.origem ganha 'google' e 'outro'
--   * clientes.origem_detalhe: o texto do "Outro" (ou quem indicou)
--   * criar_pedido_site grava a resposta no cliente novo; no cliente que
--     já existe, só preenche se ele ainda estava como "site", para não
--     apagar a origem que o dono anotou no painel.
-- =====================================================================
alter table public.clientes drop constraint clientes_origem_check;
alter table public.clientes add constraint clientes_origem_check
  check (origem in ('site', 'instagram', 'whatsapp', 'feira', 'loja', 'indicacao', 'embalagem', 'google', 'outro'));
alter table public.clientes add column origem_detalhe text not null default ''
  check (length(origem_detalhe) <= 120);
comment on column public.clientes.origem_detalhe is 'Texto livre de "Como conheceu a Benni?" (quando escolhe Outro ou Indicação).';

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

  insert into public.pedido_itens (pedido_id, cafe_id, qtd, peso, moagem, preco_unit)
  select v_ped.id, x->>'cafe_id', (x->>'qtd')::int, (x->>'peso')::smallint, x->>'moagem', (x->>'preco_unit')::numeric
    from jsonb_array_elements(v_orc->'itens') x;

  return jsonb_build_object('id', v_ped.id, 'chave', v_ped.chave, 'subtotal', v_ped.subtotal, 'desconto', v_ped.desconto,
                            'frete', v_ped.frete, 'total', v_ped.total, 'cliente_id', v_cli, 'itens', v_orc->'itens');
end;
$$;
revoke execute on function public.criar_pedido_site(jsonb, text, jsonb, jsonb, numeric, text) from public, anon, authenticated;
grant  execute on function public.criar_pedido_site(jsonb, text, jsonb, jsonb, numeric, text) to service_role;
