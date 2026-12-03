-- 03/12 (Edu): dar baixa na fila de moer. Cada item do pedido guarda quando foi moído
-- (ou separado, se for em grão). Não mexe no status do pedido.
alter table public.pedido_itens add column if not exists moido_em timestamptz;

-- marca (p_feito = true) ou desfaz (false) itens; só itens de pedido pago ou moendo entram na baixa
create or replace function public.marcar_moido(p_itens bigint[], p_feito boolean default true)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  perform privado.exige_admin();
  update public.pedido_itens i
     set moido_em = case when p_feito then now() else null end
    from public.pedidos p
   where p.id = i.pedido_id
     and i.id = any(p_itens)
     and case when p_feito then p.status in ('pago', 'moendo') and i.moido_em is null
              else i.moido_em is not null end;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.marcar_moido(bigint[], boolean) from public, anon;
grant  execute on function public.marcar_moido(bigint[], boolean) to authenticated;
