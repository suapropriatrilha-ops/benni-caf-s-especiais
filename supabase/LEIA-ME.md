# Banco do Benni (Supabase)

Projeto Supabase **separado** do Ranketes. As migrations estão prontas e testadas;
falta só o projeto existir.

## O que tem

| Arquivo | O que faz |
|---|---|
| `migrations/…_estrutura.sql` | Tabelas: catálogo (cafés, produtores, planos, site, café do mês, posts), clientes, cupons, pedidos e itens, assinaturas, avise-me, financeiro e estoque |
| `migrations/…_seguranca.sql` | RLS em todas as tabelas. Visitante lê o catálogo e se inscreve no avise-me; o resto é só do dono |
| `migrations/…_estoque_e_acoes.sql` | Estoque por movimento (o saldo é a soma) e as ações do painel: `registrar_venda`, `apagar_lancamento`, `mudar_status_pedido`, `ajustar_estoque` |
| `migrations/…_fotos.sql` | Bucket `fotos` (público para ver, só o dono envia) |
| `migrations/…_dados_iniciais.sql` | Cafés, preços, produtor, textos do site, planos, cupons BEMVINDO10 e AMIGO5, posts. **Estoque começa em zero** |
| `testes/testa.mjs` | 47 testes num Postgres em memória (sem Docker): `cd supabase/testes && npm install && npm test` |
| `ferramentas/` | `extrai.js` + `gera_seed.js`: regeram os dados iniciais a partir do protótipo |

## Quando o projeto existir

1. Criar o projeto (org dos sites de clientes, região São Paulo).
2. Nesta pasta do repo:
   ```bash
   supabase login
   supabase link --project-ref <ID do projeto>
   supabase db push          # aplica as 5 migrations
   ```
3. Criar a conta do dono: **Authentication › Users › Add user** (e-mail e senha).
4. No **SQL Editor**, liberar o painel para ela:
   ```sql
   insert into public.admins (user_id, nome)
   select id, 'Dono' from auth.users where email = '<e-mail do dono>';
   ```
5. Desligar o cadastro aberto até a fase 2 (Minha conta): **Authentication › Sign In / Providers › Allow new users to sign up = off**.
6. Lançar o estoque real em **Estoque › Entrada** no painel.

## Regras que valem para quem mexer depois

- **Estoque não se edita direto.** `cafes.estoque` só muda por `estoque_movimentos` (há gatilho que recusa).
  Ajuste = `ajustar_estoque()`. Pode ficar negativo quando um pagamento confirma depois de o café acabar.
- **Preço sempre do servidor.** `registrar_venda` calcula o valor com o preço do cadastro.
- **Cliente nunca escreve direto** em pedidos, clientes ou cupons. Na fase 2, compra, "meus pedidos"
  e validação de cupom entram como funções do servidor.
- Função nova: `revoke execute … from public, anon` e conferir com `has_function_privilege`.
  Revogar só de `anon` não basta (o grant de PUBLIC continua).
