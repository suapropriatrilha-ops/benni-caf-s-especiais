-- =====================================================================
-- Frete grátis por cliente (Edu, 07/12/2026)
--
-- O dono marca na ficha do cliente (painel › Clientes) a caixinha
-- "Frete grátis". Na compra pelo site, o cliente é reconhecido pelo
-- e-mail digitado e ganha a mesma regra do "frete grátis acima de R$ X":
-- a entrega mais barata sai de graça, as mais rápidas continuam pagas.
--
-- Quem decide é o servidor (orcar_carrinho, usado pela cotação e de novo
-- no fechamento da compra); o navegador só mostra.
--
-- Limite conhecido: compra sem conta, então quem digitar o e-mail de um
-- cliente marcado também ganha o frete grátis. O e-mail não aparece em
-- lugar nenhum do site e a resposta só diz "grátis", sem nome.
-- =====================================================================

alter table public.clientes add column if not exists frete_gratis boolean not null default false;

comment on column public.clientes.frete_gratis is
  'Marcado pelo dono na ficha do cliente: a entrega mais barata sai grátis nas compras pelo site (reconhece pelo e-mail).';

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

-- create or replace mantém as permissões; reafirmado aqui de propósito
revoke execute on function public.orcar_carrinho(jsonb, text, text) from public, anon, authenticated;
grant  execute on function public.orcar_carrinho(jsonb, text, text) to service_role;
