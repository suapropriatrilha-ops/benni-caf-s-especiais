-- 08/12/2026 (Edu): o painel pode exigir senha nova no próximo login.
-- admins.trocar_senha = true → depois de entrar, o site mostra só a tela
-- "Senha nova" e não abre o painel até a pessoa trocar.
-- Usado para o Gerson (senha que foi passada por outra pessoa) e para contas
-- novas criadas com senha provisória.

alter table public.admins
  add column trocar_senha boolean not null default false;

comment on column public.admins.trocar_senha is
  'true = no próximo login o painel exige senha nova (o site chama senha_trocada() depois).';

-- O site pergunta logo depois do login.
create or replace function public.preciso_trocar_senha()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select a.trocar_senha from public.admins a where a.user_id = auth.uid()), false);
$$;
revoke execute on function public.preciso_trocar_senha() from public, anon;
grant  execute on function public.preciso_trocar_senha() to authenticated;

-- O site avisa depois que a senha nova foi salva no Auth. Só desliga a
-- própria linha; não liga nada nem mexe em outra conta.
create or replace function public.senha_trocada()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.admins set trocar_senha = false where user_id = auth.uid();
$$;
revoke execute on function public.senha_trocada() from public, anon;
grant  execute on function public.senha_trocada() to authenticated;

-- Gerson: troca a senha no próximo login.
update public.admins a
   set trocar_senha = true
  from auth.users u
 where u.id = a.user_id
   and u.email = 'gerson.servilieri@gmail.com';
