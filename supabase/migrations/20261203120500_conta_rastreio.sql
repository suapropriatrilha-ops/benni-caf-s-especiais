-- Minha conta: cada pedido traz a situação da etiqueta do Melhor Envio
-- (envio_status) e o link de rastreio dele (rastreio_url). Só a etiqueta ativa;
-- cancelada ou expirada não aparece. O cliente só vê os próprios pedidos (token). 03/12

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
                      'envio_status', e.status, 'rastreio_url', e.rastreio_url,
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
$$;
revoke execute on function public.conta_dados(text) from public;
grant  execute on function public.conta_dados(text) to anon, authenticated;
