-- As Edge Functions falam com o banco pela API (PostgREST), que só enxerga o
-- schema public. Porta pública para a configuração de envio, liberada só para
-- o servidor (service_role), no mesmo molde de emails_pegar. 03/12
create or replace function public.config_envio_servidor()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select privado.envio_config_json();
$$;
revoke execute on function public.config_envio_servidor() from public, anon, authenticated;
grant  execute on function public.config_envio_servidor() to service_role;
