-- =====================================================================
-- 16/12 (Edu): estoque de café VERDE, só para controle.
--
-- O verde não entra na venda: o site e as funções da loja continuam olhando
-- só cafes.estoque (torrado). O verde tem saldo próprio (cafes.estoque_verde,
-- em gramas) e histórico próprio (estoque_verde_movimentos), separados do
-- torrado de propósito, para nenhuma conta de venda ou de pedido somar verde.
--
-- "Torrei" (registrar_torra): tira do verde o que foi para o torrador e põe no
-- torrado o que saiu. São dois números porque a torra perde peso (água).
-- =====================================================================

alter table public.cafes add column estoque_verde int not null default 0;

create table public.estoque_verde_movimentos (
  id         bigint generated always as identity primary key,
  cafe_id    text not null references public.cafes (id) on delete cascade,
  qtd        int  not null check (qtd <> 0),                         -- gramas; positivo entra, negativo sai
  motivo     text not null check (length(trim(motivo)) > 0),         -- Entrada, Torra, Ajuste
  ref        text not null default '',
  criado_em  timestamptz not null default now(),
  criado_por uuid default auth.uid() references auth.users (id) on delete set null
);
create index estoque_verde_mov_cafe_idx  on public.estoque_verde_movimentos (cafe_id, criado_em desc);
create index estoque_verde_mov_autor_idx on public.estoque_verde_movimentos (criado_por);

alter table public.estoque_verde_movimentos enable row level security;
revoke all on public.estoque_verde_movimentos from anon;
revoke update, delete, truncate on public.estoque_verde_movimentos from authenticated;
create policy "dono: verde"       on public.estoque_verde_movimentos for select to authenticated using ((select privado.e_admin()));
create policy "dono: verde entra" on public.estoque_verde_movimentos for insert to authenticated with check ((select privado.e_admin()));

-- cada movimento soma no saldo do verde
create or replace function privado.aplica_movimento_verde()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.cafes set estoque_verde = estoque_verde + new.qtd where id = new.cafe_id;
  return new;
end;
$$;
revoke execute on function privado.aplica_movimento_verde() from public, anon, authenticated;
create trigger estoque_verde_mov_aplica
  after insert on public.estoque_verde_movimentos
  for each row execute function privado.aplica_movimento_verde();

-- o saldo do verde também não se edita direto (mesma trava do torrado)
create or replace function privado.trava_estoque_direto()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if pg_trigger_depth() = 1 then
    if tg_op = 'INSERT' and (new.estoque <> 0 or new.estoque_verde <> 0) then
      raise exception 'Café novo começa com estoque zero. Lance a entrada em Produtos e estoque.'
        using errcode = 'P0001';
    elsif tg_op = 'UPDATE' and (new.estoque is distinct from old.estoque or new.estoque_verde is distinct from old.estoque_verde) then
      raise exception 'O estoque muda só por Entrada, Torrei ou Ajuste (Produtos e estoque), para o histórico continuar batendo.'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger cafes_trava_estoque on public.cafes;
create trigger cafes_trava_estoque
  before insert or update of estoque, estoque_verde on public.cafes
  for each row execute function privado.trava_estoque_direto();

-- café de verdade (não drip nem kit, que não têm verde)
create or replace function privado.cafe_com_verde(p_cafe_id text)
returns public.cafes language plpgsql set search_path = '' as $$
declare v public.cafes;
begin
  select * into v from public.cafes where id = p_cafe_id for update;
  if not found then
    raise exception 'Não encontramos o café %.', p_cafe_id using errcode = 'P0002';
  end if;
  if v.perfil in ('kit', 'drip') then
    raise exception 'O % não tem café verde: ele sai de outro café.', v.nome using errcode = 'P0001';
  end if;
  return v;
end;
$$;
revoke execute on function privado.cafe_com_verde(text) from public, anon;
grant  execute on function privado.cafe_com_verde(text) to authenticated;

-- Entrada de verde (compra de saca, amostra...)
create or replace function public.lancar_verde(p_cafe_id text, p_qtd int, p_ref text default '')
returns int language plpgsql set search_path = '' as $$
declare v public.cafes;
begin
  perform privado.exige_admin();
  if p_qtd is null or p_qtd <= 0 then
    raise exception 'Digite quanto café verde entrou.' using errcode = 'P0001';
  end if;
  v := privado.cafe_com_verde(p_cafe_id);
  insert into public.estoque_verde_movimentos (cafe_id, qtd, motivo, ref)
  values (v.id, p_qtd, 'Entrada', left(coalesce(trim(p_ref), ''), 120));
  return v.estoque_verde + p_qtd;
end;
$$;

-- Ajuste do verde (a balança não bate)
create or replace function public.ajustar_verde(p_cafe_id text, p_novo int, p_motivo text default '')
returns int language plpgsql set search_path = '' as $$
declare v public.cafes;
begin
  perform privado.exige_admin();
  if p_novo is null or p_novo < 0 then
    raise exception 'O verde ajustado precisa ser zero ou mais.' using errcode = 'P0001';
  end if;
  v := privado.cafe_com_verde(p_cafe_id);
  if p_novo <> v.estoque_verde then
    insert into public.estoque_verde_movimentos (cafe_id, qtd, motivo, ref)
    values (v.id, p_novo - v.estoque_verde, 'Ajuste', left(coalesce(trim(p_motivo), ''), 120));
  end if;
  return p_novo;
end;
$$;

-- Torrei: sai do verde, entra no torrado (o que entra no torrado é o que pode ser vendido)
create or replace function public.registrar_torra(p_cafe_id text, p_verde int, p_torrado int, p_ref text default '')
returns jsonb language plpgsql set search_path = '' as $$
declare v public.cafes; v_ref text := left(coalesce(trim(p_ref), ''), 120);
begin
  perform privado.exige_admin();
  if p_verde is null or p_verde <= 0 then
    raise exception 'Digite quanto café verde foi para o torrador.' using errcode = 'P0001';
  end if;
  if p_torrado is null or p_torrado <= 0 then
    raise exception 'Digite quanto café saiu torrado.' using errcode = 'P0001';
  end if;
  if p_torrado > p_verde then
    raise exception 'O torrado não pode pesar mais que o verde que entrou (a torra perde peso). Confira os dois números.' using errcode = 'P0001';
  end if;
  v := privado.cafe_com_verde(p_cafe_id);
  if v.estoque_verde < p_verde then
    raise exception 'O % tem só % kg de verde. Lance a entrada do verde antes, ou ajuste o verde.',
      v.nome, privado.fmt_kg(greatest(v.estoque_verde, 0)) using errcode = 'P0001';
  end if;
  insert into public.estoque_verde_movimentos (cafe_id, qtd, motivo, ref) values (v.id, -p_verde, 'Torra', v_ref);
  insert into public.estoque_movimentos (cafe_id, qtd, motivo, ref) values (v.id, p_torrado, 'Torra', v_ref);
  return jsonb_build_object('verde', v.estoque_verde - p_verde, 'torrado', v.estoque + p_torrado);
end;
$$;

revoke execute on function public.lancar_verde(text, int, text)          from public, anon;
revoke execute on function public.ajustar_verde(text, int, text)         from public, anon;
revoke execute on function public.registrar_torra(text, int, int, text)  from public, anon;
grant  execute on function public.lancar_verde(text, int, text)          to authenticated;
grant  execute on function public.ajustar_verde(text, int, text)         to authenticated;
grant  execute on function public.registrar_torra(text, int, int, text)  to authenticated;
