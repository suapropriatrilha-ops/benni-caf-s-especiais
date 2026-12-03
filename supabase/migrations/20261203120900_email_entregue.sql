-- 03/12 (Edu): o cliente acompanha o pedido pelo número em cada atualização. Além de
-- "confirmado" e "enviado", entra o e-mail "entregue" (pedido #X foi entregue).
alter table privado.emails_fila drop constraint if exists emails_fila_tipo_check;
alter table privado.emails_fila add constraint emails_fila_tipo_check
  check (tipo in ('confirmado', 'enviado', 'entregue'));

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
  select nullif(trim(c.email), '') into v_email from public.clientes c where c.id = new.cliente_id;
  if v_email is null then return new; end if;
  insert into privado.emails_fila (pedido_id, tipo, para) values (new.id, v_tipo, lower(v_email))
  on conflict (pedido_id, tipo) do nothing;
  return new;
end;
$$;
revoke execute on function privado.fila_email_pedido() from public, anon, authenticated;
