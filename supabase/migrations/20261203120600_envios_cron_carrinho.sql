-- Revisão final (03/12): o cron também confere
--  * carrinho parado há mais de 2 h: pode ter sido pago no site do Melhor Envio
--    (com token pessoal não há aviso) ou ter expirado (20 dias) e prender o pedido;
--  * nao_entregue: a reentrega pode dar certo (aplicar_envio aceita ir para entregue).
create or replace function public.envio_para_conferir(p_limite int default 200)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with escolhidos as (
    select id from public.envios
     where ((status in ('paga', 'gerada', 'postada', 'nao_entregue')
              and atualizado_em < now() - interval '25 minutes'
              and coalesce(conferido_em, '-infinity') < now() - interval '25 minutes')
         or (status = 'carrinho'
              and atualizado_em < now() - interval '2 hours'
              and coalesce(conferido_em, '-infinity') < now() - interval '2 hours'))
     order by coalesce(conferido_em, '-infinity'), atualizado_em
     limit greatest(1, least(coalesce(p_limite, 200), 500))
     for update skip locked
  ), marcados as (
    update public.envios e set conferido_em = now()
      from escolhidos x where e.id = x.id
    returning e.me_id, e.status, e.rastreio
  )
  select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from marcados m;
$$;
revoke execute on function public.envio_para_conferir(int) from public, anon, authenticated;
grant  execute on function public.envio_para_conferir(int) to service_role;

do $do$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron/pg_net indisponíveis: agendamento pulado (banco de teste).';
    return;
  end if;
  perform cron.schedule('benni-envios-atualizar', '*/30 * * * *',
    $$select net.http_post(
        url := 'https://zzdwukfjpnrppuzfxafu.supabase.co/functions/v1/envios-atualizar',
        body := '{}'::jsonb,
        headers := '{"Content-Type": "application/json"}'::jsonb)
       where exists (select 1 from public.envios
                      where (status in ('paga', 'gerada', 'postada', 'nao_entregue') and atualizado_em < now() - interval '25 minutes')
                         or (status = 'carrinho' and atualizado_em < now() - interval '2 hours'))$$);
end;
$do$;
