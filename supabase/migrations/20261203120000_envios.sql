-- Envios pelo Melhor Envio (03/12). Plano: docs/superpowers/plans/2026-12-03-melhor-envio.md
--  * privado.envio_config: remetente (CPF/CNPJ e endereço do dono, nunca legível
--    pela API pública), transportadoras oferecidas na loja e opcionais (aviso de
--    recebimento, mão própria) que o cliente pode marcar.
--  * public.envios: uma etiqueta por pedido (ativa). Quem grava é o servidor
--    (Edge Functions com service_role); o dono só lê.
--  * public.envio_eventos: todo aviso que chegou (painel, webhook, cron).
--  * privado.aplicar_envio: o envio só avança; postada/entregue movem o pedido
--    pelo mesmo caminho do painel (aplicar_status_pedido), então estoque e
--    e-mail "Seu café saiu" seguem as regras que já existem.

-- 1) configuração ----------------------------------------------------------
create table privado.envio_config (
  id            int primary key default 1 check (id = 1),
  remetente     jsonb not null default '{}'::jsonb check (jsonb_typeof(remetente) = 'object'),
  servicos      int[] not null default '{}',
  opcionais     jsonb not null default '{"aviso": false, "mao_propria": false}'::jsonb check (jsonb_typeof(opcionais) = 'object'),
  atualizado_em timestamptz not null default now()
);
comment on table privado.envio_config is 'Envio pelo Melhor Envio: remetente, transportadoras da loja (vazio = todas) e opcionais oferecidos ao cliente.';
alter table privado.envio_config enable row level security;
revoke all on privado.envio_config from public, anon, authenticated;
insert into privado.envio_config (id) values (1);

create or replace function privado.envio_config_json()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('remetente', c.remetente, 'servicos', to_jsonb(c.servicos), 'opcionais', c.opcionais)
    from privado.envio_config c where c.id = 1;
$$;

create or replace function public.ler_envio_config()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform privado.exige_admin();
  return privado.envio_config_json();
end;
$$;

-- p: {"remetente": {...}, "servicos": [1,2], "opcionais": {"aviso": true, "mao_propria": false}}
-- Chave ausente fica como está.
create or replace function public.salvar_envio_config(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r     jsonb := p->'remetente';
  v_doc text;
  v_cep text;
  v_uf  text;
begin
  perform privado.exige_admin();

  if r is not null then
    if jsonb_typeof(r) <> 'object' then
      raise exception 'Dados da loja em formato inválido.' using errcode = '22023';
    end if;
    v_doc := regexp_replace(coalesce(r->>'documento', ''), '\D', '', 'g');
    v_cep := regexp_replace(coalesce(r->>'cep', ''), '\D', '', 'g');
    v_uf  := upper(trim(coalesce(r->>'uf', '')));
    if length(trim(coalesce(r->>'nome', ''))) = 0 then
      raise exception 'Informe o nome de quem envia.' using errcode = '22023';
    end if;
    if length(v_doc) not in (11, 14) then
      raise exception 'O documento de quem envia precisa ser CPF (11 números) ou CNPJ (14 números).' using errcode = '22023';
    end if;
    if length(v_cep) <> 8 then
      raise exception 'O CEP da loja precisa ter 8 números.' using errcode = '22023';
    end if;
    if v_uf !~ '^[A-Z]{2}$' then
      raise exception 'A UF da loja precisa ter 2 letras (ex.: SP).' using errcode = '22023';
    end if;
    if length(trim(coalesce(r->>'rua', ''))) = 0 or length(trim(coalesce(r->>'cidade', ''))) = 0 or length(trim(coalesce(r->>'bairro', ''))) = 0 then
      raise exception 'Preencha rua, bairro e cidade da loja.' using errcode = '22023';
    end if;
    update privado.envio_config set remetente = jsonb_build_object(
      'nome', trim(r->>'nome'), 'documento', v_doc,
      'telefone', regexp_replace(coalesce(r->>'telefone', ''), '\D', '', 'g'),
      'email', lower(trim(coalesce(r->>'email', ''))),
      'rua', trim(r->>'rua'), 'numero', trim(coalesce(r->>'numero', '')),
      'complemento', trim(coalesce(r->>'complemento', '')),
      'bairro', trim(r->>'bairro'), 'cidade', trim(r->>'cidade'), 'uf', v_uf, 'cep', v_cep)
     where id = 1;
  end if;

  if p ? 'servicos' then
    if jsonb_typeof(p->'servicos') <> 'array' then
      raise exception 'Lista de transportadoras em formato inválido.' using errcode = '22023';
    end if;
    update privado.envio_config
       set servicos = coalesce((select array_agg(distinct (x)::int) from jsonb_array_elements_text(p->'servicos') x), '{}')
     where id = 1;
  end if;

  if p ? 'opcionais' then
    update privado.envio_config set opcionais = jsonb_build_object(
      'aviso', coalesce((p#>>'{opcionais,aviso}')::boolean, false),
      'mao_propria', coalesce((p#>>'{opcionais,mao_propria}')::boolean, false))
     where id = 1;
  end if;

  update privado.envio_config set atualizado_em = now() where id = 1;
  return privado.envio_config_json();
end;
$$;

-- Para as Edge Functions (service_role): cotação e etiqueta.
create or replace function privado.config_envio_servidor()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select privado.envio_config_json();
$$;

revoke execute on function privado.envio_config_json() from public, anon, authenticated;
revoke execute on function privado.config_envio_servidor() from public, anon, authenticated;
grant  execute on function privado.config_envio_servidor() to service_role;
revoke execute on function public.ler_envio_config() from public, anon;
revoke execute on function public.salvar_envio_config(jsonb) from public, anon;
grant  execute on function public.ler_envio_config() to authenticated;
grant  execute on function public.salvar_envio_config(jsonb) to authenticated;

-- 2) envios e eventos -------------------------------------------------------
create table public.envios (
  id            uuid primary key default gen_random_uuid(),
  pedido_id     bigint not null references public.pedidos (id) on delete restrict,
  me_id         uuid not null unique,                 -- id da etiqueta (carrinho) no Melhor Envio
  protocolo     text not null default '',
  servico_id    int not null,
  servico_nome  text not null default '',
  preco         numeric(10,2) not null default 0 check (preco >= 0),
  status        text not null default 'carrinho'
                check (status in ('carrinho', 'paga', 'gerada', 'postada', 'entregue', 'nao_entregue', 'cancelada', 'expirada')),
  rastreio      text not null default '',
  rastreio_url  text not null default '',
  credito       jsonb,                                -- Pix de crédito na carteira, enquanto pendente
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index envios_um_ativo_por_pedido on public.envios (pedido_id) where status not in ('cancelada', 'expirada');
create index envios_status_idx on public.envios (status, atualizado_em);
create trigger envios_atualizado before update on public.envios for each row execute function privado.carimba_atualizado();
comment on table public.envios is 'Etiquetas do Melhor Envio. Gravadas só pelo servidor; uma ativa por pedido.';
alter table public.envios enable row level security;
revoke all on public.envios from anon;
revoke insert, update, delete, truncate on public.envios from authenticated;
create policy "dono: envios" on public.envios for select to authenticated using ((select privado.e_admin()));

create table public.envio_eventos (
  id          bigint generated always as identity primary key,
  envio_id    uuid references public.envios (id) on delete set null,
  me_id       uuid,
  origem      text not null check (origem in ('painel', 'webhook', 'cron')),
  status      text not null default '',
  bruto       jsonb,
  recebido_em timestamptz not null default now()
);
create index envio_eventos_envio on public.envio_eventos (envio_id);
comment on table public.envio_eventos is 'Todo aviso de envio que chegou (painel, webhook do Melhor Envio, conferência do cron).';
alter table public.envio_eventos enable row level security;
revoke all on public.envio_eventos from anon;
revoke insert, update, delete, truncate on public.envio_eventos from authenticated;
create policy "dono: eventos de envio" on public.envio_eventos for select to authenticated using ((select privado.e_admin()));

-- 3) aplicar um aviso -------------------------------------------------------
create or replace function privado.envio_ordem(p_status text)
returns int
language sql
immutable
set search_path = ''
as $$
  select case p_status when 'carrinho' then 1 when 'paga' then 2 when 'gerada' then 3
                       when 'postada' then 4 when 'entregue' then 5 else 9 end;
$$;

create or replace function privado.aplicar_envio(
  p_me_id uuid, p_status text, p_rastreio text, p_rastreio_url text, p_origem text, p_bruto jsonb)
returns public.envios
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_env   public.envios;
  v_ped   public.pedidos;
  v_novo  text := p_status;
  v_ras   text := upper(trim(coalesce(p_rastreio, '')));
  v_final boolean;
  v_pode  boolean;
begin
  if p_status not in ('carrinho', 'paga', 'gerada', 'postada', 'entregue', 'nao_entregue', 'cancelada', 'expirada') then
    raise exception 'Situação de envio desconhecida: %.', p_status using errcode = '22023';
  end if;

  select * into v_env from public.envios where me_id = p_me_id for update;
  insert into public.envio_eventos (envio_id, me_id, origem, status, bruto)
  values (v_env.id, p_me_id, p_origem, p_status, p_bruto);
  if v_env.id is null then
    return null;   -- etiqueta que não é do site (ou ainda não gravada): fica só no log
  end if;

  v_final := v_env.status in ('nao_entregue', 'cancelada', 'expirada', 'entregue');
  v_pode := case
    when v_env.status = 'nao_entregue' and v_novo = 'entregue' then true          -- reentrega deu certo
    when v_final then false
    when privado.envio_ordem(v_novo) = 9 then true                                 -- não entregue, cancelada, expirada
    else privado.envio_ordem(v_novo) > privado.envio_ordem(v_env.status)
  end;

  update public.envios
     set status       = case when v_pode then v_novo else status end,
         rastreio     = case when v_ras <> '' then v_ras else rastreio end,
         rastreio_url = case when coalesce(p_rastreio_url, '') <> '' and v_ras <> '' then p_rastreio_url else rastreio_url end,
         credito      = case when v_pode and v_novo <> 'carrinho' then null else credito end
   where id = v_env.id
  returning * into v_env;

  -- o pedido acompanha (idempotente: roda a cada aviso, e o rastreio pode chegar depois da postagem)
  select * into v_ped from public.pedidos where id = v_env.pedido_id for update;
  if v_env.status in ('postada', 'entregue') and v_ped.status in ('pago', 'moendo') then
    v_ras := coalesce(nullif(v_env.rastreio, ''), case when v_env.status = 'entregue' then nullif(upper(v_env.protocolo), '') end, '');
    if v_ras <> '' then
      v_ped := privado.aplicar_status_pedido(v_ped.id, 'enviado', v_ras);
    elsif v_env.status = 'entregue' then
      v_ped := privado.aplicar_status_pedido(v_ped.id, 'enviado', 'MELHOR ENVIO');
    end if;
  end if;
  if v_env.status = 'entregue' and v_ped.status = 'enviado' then
    perform privado.aplicar_status_pedido(v_ped.id, 'entregue', null);
  end if;

  return v_env;
end;
$$;

revoke execute on function privado.envio_ordem(text) from public, anon, authenticated;
revoke execute on function privado.aplicar_envio(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant  execute on function privado.aplicar_envio(uuid, text, text, text, text, jsonb) to service_role;
