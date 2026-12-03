-- Atalhos do servidor para a função "envios" do painel (Edge Function com
-- service_role; a API só enxerga o schema public). Ninguém mais executa. 03/12

-- Tudo o que a etiqueta precisa de cada pedido, numa ida só.
create or replace function public.envio_dados_pedido(p_ids bigint[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'status', p.status, 'total', p.total, 'frete', p.frete,
    'cliente', jsonb_build_object('nome', c.nome, 'email', c.email, 'cpf', c.cpf, 'telefone', c.telefone),
    'entrega', p.entrega,
    'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                'cafe_id', i.cafe_id, 'nome', f.nome, 'perfil', f.perfil, 'qtd', i.qtd,
                'peso', i.peso, 'moagem', i.moagem, 'preco_unit', i.preco_unit) order by i.id), '[]'::jsonb)
                from public.pedido_itens i join public.cafes f on f.id = i.cafe_id
               where i.pedido_id = p.id),
    'envio', (select to_jsonb(e) from public.envios e
               where e.pedido_id = p.id and e.status not in ('cancelada', 'expirada') limit 1),
    'embalagens', (select s.embalagens from public.conteudo_site s limit 1)
  ) order by p.id), '[]'::jsonb)
  from public.pedidos p join public.clientes c on c.id = p.cliente_id
  where p.id = any (p_ids);
$$;

-- Etiqueta que acabou de entrar no carrinho do Melhor Envio. Se o pedido já
-- tem uma ativa (clique duplo, duas abas), devolve a existente.
create or replace function public.envio_registrar(
  p_pedido bigint, p_me_id uuid, p_protocolo text, p_servico_id int, p_servico_nome text, p_preco numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.envios;
begin
  select * into v from public.envios
   where pedido_id = p_pedido and status not in ('cancelada', 'expirada');
  if found then
    return to_jsonb(v) || jsonb_build_object('ja_existia', true);
  end if;
  insert into public.envios (pedido_id, me_id, protocolo, servico_id, servico_nome, preco, status)
  values (p_pedido, p_me_id, coalesce(p_protocolo, ''), p_servico_id, coalesce(p_servico_nome, ''), coalesce(p_preco, 0), 'carrinho')
  returning * into v;
  insert into public.envio_eventos (envio_id, me_id, origem, status) values (v.id, v.me_id, 'painel', 'carrinho');
  return to_jsonb(v) || jsonb_build_object('ja_existia', false);
exception when unique_violation then
  select * into v from public.envios
   where pedido_id = p_pedido and status not in ('cancelada', 'expirada');
  return to_jsonb(v) || jsonb_build_object('ja_existia', true);
end;
$$;

-- Pix de crédito na carteira enquanto não cai (o painel reaproveita o mesmo).
create or replace function public.envio_credito(p_me_ids uuid[], p_credito jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.envios set credito = p_credito where me_id = any (p_me_ids);
$$;

create or replace function public.envio_aplicar(
  p_me_id uuid, p_status text, p_rastreio text, p_rastreio_url text, p_origem text, p_bruto jsonb)
returns public.envios
language sql
security definer
set search_path = ''
as $$
  select privado.aplicar_envio(p_me_id, p_status, p_rastreio, p_rastreio_url, p_origem, p_bruto);
$$;

revoke execute on function public.envio_dados_pedido(bigint[]) from public, anon, authenticated;
revoke execute on function public.envio_registrar(bigint, uuid, text, int, text, numeric) from public, anon, authenticated;
revoke execute on function public.envio_credito(uuid[], jsonb) from public, anon, authenticated;
revoke execute on function public.envio_aplicar(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant  execute on function public.envio_dados_pedido(bigint[]) to service_role;
grant  execute on function public.envio_registrar(bigint, uuid, text, int, text, numeric) to service_role;
grant  execute on function public.envio_credito(uuid[], jsonb) to service_role;
grant  execute on function public.envio_aplicar(uuid, text, text, text, text, jsonb) to service_role;
