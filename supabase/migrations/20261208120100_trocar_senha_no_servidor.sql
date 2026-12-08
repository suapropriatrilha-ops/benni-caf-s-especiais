-- 08/12/2026: a troca obrigatória de senha passa a valer NO BANCO, não só na tela.
-- Antes (20261208120000) uma conta marcada com trocar_senha seguia admin para a
-- RLS, e senha_trocada() desligava a marca sem conferir troca nenhuma: quem tem a
-- senha antiga (o motivo de marcar o Gerson) podia ir direto à API.
--
-- Agora:
-- 1. privado.e_admin() devolve false enquanto a marca estiver ligada → toda a
--    RLS do painel (e sou_admin) recusa a conta até a senha mudar.
-- 2. A marca só desliga quando a senha muda DE VERDADE no Auth: gatilho em
--    auth.users quando encrypted_password muda (troca no painel ou "Esqueci a senha").
-- 3. senha_trocada() vira inofensiva (não desliga mais nada); fica só para o
--    site antigo em cache não dar erro.

create or replace function privado.e_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins a
     where a.user_id = (select auth.uid())
       and not a.trocar_senha
  );
$$;

create or replace function public.senha_trocada()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select null::void;  -- 08/12: quem desliga a marca é o gatilho em auth.users
$$;

create or replace function privado.desliga_trocar_senha()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.admins set trocar_senha = false
   where user_id = new.id and trocar_senha;
  return new;
end;
$$;
revoke execute on function privado.desliga_trocar_senha() from public, anon, authenticated;

drop trigger if exists admins_senha_mudou on auth.users;
create trigger admins_senha_mudou
  after update of encrypted_password on auth.users
  for each row
  when (old.encrypted_password is distinct from new.encrypted_password)
  execute function privado.desliga_trocar_senha();
