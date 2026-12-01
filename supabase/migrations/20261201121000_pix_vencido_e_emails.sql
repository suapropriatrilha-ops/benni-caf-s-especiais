-- =====================================================================
-- Benni Cafés · 11 · Pix vencido cancela sozinho + e-mails do pedido
--
-- 1) O painel promete "Cancela sozinho em 30 min" e nada cancelava.
--    privado.cancelar_pix_vencidos() cancela Pix "aguardando" com mais de
--    35 min (o QR do Mercado Pago vence em 30; 5 min de folga para o aviso
--    atrasado). Cartão em análise NÃO é cancelado: o MP pode levar até 2 dias.
-- 2) Fila de e-mails: quando o pedido vira "pago" entra "Pedido confirmado";
--    quando vira "enviado" entra "Pedido enviado" (com rastreio). A Edge
--    Function enviar-emails esvazia a fila pelo Resend. Ela é chamada logo
--    depois do pagamento / da mudança no painel e, de reserva, a cada 2 min.
--    Uma linha por pedido e tipo: e-mail repetido não sai.
-- 3) pg_cron e pg_net só existem no Supabase; no banco de teste (PGlite)
--    o agendamento é pulado.
-- =====================================================================

-- 1) Pix vencido -----------------------------------------------------------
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
            where status = 'aguardando' and pagamento = 'Pix'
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

-- 2) fila de e-mails ---------------------------------------------------------
create table privado.emails_fila (
  id          bigint generated always as identity primary key,
  pedido_id   bigint not null references public.pedidos (id) on delete cascade,
  tipo        text not null check (tipo in ('confirmado', 'enviado')),
  para        text not null,
  criado_em   timestamptz not null default now(),
  pegou_em    timestamptz,
  enviado_em  timestamptz,
  tentativas  int not null default 0,
  erro        text not null default '',
  unique (pedido_id, tipo)
);
alter table privado.emails_fila enable row level security;
revoke all on privado.emails_fila from public, anon, authenticated;

create or replace function privado.fila_email_pedido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_tipo  text := case when new.status = 'pago' then 'confirmado'
                       when new.status = 'enviado' then 'enviado' end;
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

create trigger pedidos_fila_email
after update of status on public.pedidos
for each row execute function privado.fila_email_pedido();

-- pega até 20 e-mails para mandar (quem pegou tem 5 min antes de outro pegar de novo)
create or replace function public.emails_pegar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  with pegos as (
    update privado.emails_fila f
       set pegou_em = now(), tentativas = f.tentativas + 1
     where f.id in (select id from privado.emails_fila
                     where enviado_em is null and tentativas < 5
                       and criado_em > now() - interval '3 days'
                       and (pegou_em is null or pegou_em < now() - interval '5 minutes')
                     order by id limit 20
                     for update skip locked)
    returning f.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', g.id, 'tipo', g.tipo, 'para', g.para,
           'pedido', jsonb_build_object(
             'id', p.id, 'nome', split_part(c.nome, ' ', 1), 'subtotal', p.subtotal, 'desconto', p.desconto,
             'frete', p.frete, 'total', p.total, 'pagamento', p.pagamento, 'rastreio', p.rastreio, 'entrega', p.entrega,
             'itens', coalesce((select jsonb_agg(jsonb_build_object('nome', f.nome, 'qtd', i.qtd, 'peso', i.peso,
                                                                    'moagem', i.moagem, 'preco_unit', i.preco_unit) order by i.id)
                                  from public.pedido_itens i join public.cafes f on f.id = i.cafe_id
                                 where i.pedido_id = p.id), '[]'::jsonb))) order by g.id), '[]'::jsonb)
    into v
    from pegos g join public.pedidos p on p.id = g.pedido_id join public.clientes c on c.id = p.cliente_id;
  return v;
end;
$$;
revoke execute on function public.emails_pegar() from public, anon, authenticated;
grant  execute on function public.emails_pegar() to service_role;

create or replace function public.email_resultado(p_id bigint, p_erro text)
returns void
language sql
security definer
set search_path = ''
as $$
  update privado.emails_fila
     set enviado_em = case when coalesce(p_erro, '') = '' then now() end,
         erro = left(coalesce(p_erro, ''), 300),
         pegou_em = case when coalesce(p_erro, '') = '' then pegou_em end
   where id = p_id;
$$;
revoke execute on function public.email_resultado(bigint, text) from public, anon, authenticated;
grant  execute on function public.email_resultado(bigint, text) to service_role;

-- 3) agendamento (só no Supabase) -------------------------------------------
do $do$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron/pg_net indisponíveis: agendamento pulado (banco de teste).';
    return;
  end if;
  create extension if not exists pg_cron with schema pg_catalog;
  create extension if not exists pg_net with schema extensions;

  perform cron.schedule('benni-cancela-pix-vencido', '*/10 * * * *',
    $$select privado.cancelar_pix_vencidos()$$);
  perform cron.schedule('benni-emails-reserva', '*/2 * * * *',
    $$select net.http_post(
        url := 'https://zzdwukfjpnrppuzfxafu.supabase.co/functions/v1/enviar-emails',
        body := '{}'::jsonb,
        headers := '{"Content-Type": "application/json"}'::jsonb)
       where exists (select 1 from privado.emails_fila
                      where enviado_em is null and tentativas < 5
                        and criado_em > now() - interval '3 days')$$);
end;
$do$;
