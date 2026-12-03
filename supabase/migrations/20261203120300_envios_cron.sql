-- Rastreio automático: a cada 30 min a função envios-atualizar pergunta ao
-- Melhor Envio como estão as etiquetas que andam (paga, gerada, postada).
-- Reserva do webhook, que só avisa etiquetas criadas pelo próprio app. 03/12

alter table public.envios add column if not exists conferido_em timestamptz;

-- marcar a conferência (ou um aviso repetido, sem novidade) não conta como mudança:
-- atualizado_em continua dizendo quando a etiqueta mudou de verdade
drop trigger if exists envios_atualizado on public.envios;
create trigger envios_atualizado before update on public.envios for each row
  when ((to_jsonb(old) - 'conferido_em' - 'atualizado_em') is distinct from (to_jsonb(new) - 'conferido_em' - 'atualizado_em'))
  execute function privado.carimba_atualizado();

-- Entrega a lista e já marca como conferida (25 min de trava): chamada repetida
-- não reconsulta a mesma etiqueta, então a função pode ficar pública como a de e-mails.
create or replace function public.envio_para_conferir(p_limite int default 200)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with escolhidos as (
    select id from public.envios
     where (status in ('paga', 'gerada') or (status = 'postada'))
       and atualizado_em < now() - interval '25 minutes'
       and coalesce(conferido_em, '-infinity') < now() - interval '25 minutes'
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

-- agendamento (só no Supabase) -------------------------------------------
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
                      where status in ('paga', 'gerada', 'postada')
                        and atualizado_em < now() - interval '25 minutes')$$);
end;
$do$;
