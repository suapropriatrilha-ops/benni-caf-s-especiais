-- Medidas das embalagens pelo painel › Envios (03/12). Ficam em
-- conteudo_site.embalagens, que o painel não regrava (ele regrava só "dados").
-- Salvar qualquer medida tira a marca de estimativa: o dono passou a cuidar delas.

create or replace function public.ler_embalagens()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform privado.exige_admin();
  return (select embalagens from public.conteudo_site where id = 1);
end;
$$;

-- p: {"250": {"peso": 0.32, "altura": 8, "largura": 14, "comprimento": 21}, ...}
-- Chave ausente fica como está. Peso em kg; medidas em cm.
create or replace function public.salvar_embalagens(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k     text;
  e     jsonb;
  v_atu jsonb;
  v_n   numeric;
  m     text;
  v_nova jsonb;
begin
  perform privado.exige_admin();
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Medidas em formato inválido.' using errcode = '22023';
  end if;
  select embalagens into v_atu from public.conteudo_site where id = 1 for update;

  for k, e in select * from jsonb_each(p) loop
    if k not in ('50', '100', '200', '250', '300', '400', '500', '600', '1000', 'drip', 'kit-drip') then
      raise exception 'Embalagem desconhecida: %.', k using errcode = '22023';
    end if;
    if jsonb_typeof(e) <> 'object' then
      raise exception 'Medidas da embalagem % em formato inválido.', k using errcode = '22023';
    end if;
    v_nova := '{}'::jsonb;
    foreach m in array array['peso', 'altura', 'largura', 'comprimento'] loop
      begin
        v_n := replace(coalesce(e->>m, ''), ',', '.')::numeric;
      exception when others then
        v_n := null;
      end;
      if m = 'peso' and (v_n is null or v_n <= 0 or v_n > 30) then
        raise exception 'O peso da embalagem % precisa ficar entre 0,001 e 30 kg.', k using errcode = '22023';
      end if;
      if m <> 'peso' and (v_n is null or v_n < 1 or v_n > 100) then
        raise exception 'As medidas da embalagem % precisam ficar entre 1 e 100 cm.', k using errcode = '22023';
      end if;
      v_nova := v_nova || jsonb_build_object(m, case when m = 'peso' then round(v_n, 3) else round(v_n, 1) end);
    end loop;
    v_atu := v_atu || jsonb_build_object(k, v_nova);
  end loop;

  v_atu := v_atu || '{"estimativa": false}'::jsonb;
  update public.conteudo_site set embalagens = v_atu where id = 1;
  return v_atu;
end;
$$;

revoke execute on function public.ler_embalagens() from public, anon, authenticated;
revoke execute on function public.salvar_embalagens(jsonb) from public, anon, authenticated;
grant  execute on function public.ler_embalagens() to authenticated;
grant  execute on function public.salvar_embalagens(jsonb) to authenticated;
