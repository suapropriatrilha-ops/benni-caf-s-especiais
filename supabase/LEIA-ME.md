# Banco do Benni (Supabase)

Projeto Supabase **separado** do Ranketes: **`benni-cafes`** (ref `zzdwukfjpnrppuzfxafu`),
org Digivora, São Paulo, criado em 01/12/2026. ⚠️ A org está no **plano grátis**: o projeto
**pausa depois de 7 dias sem uso**. Antes de lançar de verdade, passar a org para o Pro.

Já feito em 01/12: as 5 migrations aplicadas (`db push`), cadastro aberto desligado,
senha mínima de 10, endereço do site e redirecionamento em `config.toml`
(enviado com `supabase config push`). Conferido pela API pública: o visitante lê o
catálogo e é barrado em clientes, em gravação no catálogo e nas funções do painel.
Falta a partir do passo 3 abaixo.

⚠️ **`supabase config push` manda o `config.toml` inteiro.** Valor que não está no arquivo
volta ao padrão local, e esse padrão é mais frouxo que o do projeto (em 01/12 ele desligou
o MFA e baixou o intervalo de e-mail para 1s, e foi corrigido no arquivo). Leia o diff
que ele mostra antes de confirmar.

## O que tem

| Arquivo | O que faz |
|---|---|
| `migrations/…_estrutura.sql` | Tabelas: catálogo (cafés, produtores, planos, site, café do mês, posts), clientes, cupons, pedidos e itens, assinaturas, avise-me, financeiro e estoque |
| `migrations/…_seguranca.sql` | RLS em todas as tabelas. Visitante lê o catálogo e se inscreve no avise-me; o resto é só do dono |
| `migrations/…_estoque_e_acoes.sql` | Estoque por movimento (o saldo é a soma) e as ações do painel: `registrar_venda`, `apagar_lancamento`, `mudar_status_pedido`, `ajustar_estoque` |
| `migrations/…_fotos.sql` | Bucket `fotos` (público para ver, só o dono envia) |
| `migrations/…_dados_iniciais.sql` | Cafés, preços, produtor, textos do site, planos, cupons BEMVINDO10 e AMIGO5, posts. **Estoque começa em zero** |
| `migrations/…_moagem_e_produto.sql` | "torrando" vira **"moendo"** (o café já sai pronto da torra; no pedido ele é moído). Cafés ganham `apresentacao` (card da inicial), `harmonizacao` (combina com / dicas) e `etiqueta`; títulos da inicial e frases das linhas vão para `conteudo_site`. Aplicada em 01/12 |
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
6. Ligar o site no banco: em `prototipo/dados.js`, preencher `BANCO_CFG` com a **URL** e a
   **chave publicável** (Settings › API). Nunca a service_role/secret.
   Com isso o site e o painel passam a ler e gravar no Supabase.
   Para apresentar com os dados de exemplo mesmo assim: abrir com `?modo=demo`.
7. Em **Authentication › URL Configuration**, pôr o endereço do site em *Site URL* e
   `<site>/#/admin` em *Redirect URLs* (é para onde volta o link de "Esqueci a senha").
8. Lançar o estoque real em **Estoque › Entrada** no painel.

## Camada de dados (`prototipo/dados.js`)

As telas continuam mexendo no objeto `D` e chamando `salvar()`. No modo banco, o
`salvar()` compara `D` com a última leitura, manda só o que mudou (fotos novas vão
para o Storage), relê tudo e, se o banco recusar, mostra o motivo e volta a tela ao
que está gravado. A tabela `TABELAS` no arquivo diz o que cada tela pode gravar.

Ficam para a fase 2 (no modo banco avisam e apontam o WhatsApp): compra no site,
pagamento pelo QR da embalagem, clube e Minha conta. O carrinho continua no aparelho.

Teste no navegador, nos dois modos e com um Supabase falso:
`cd testes/navegador && npm install && npm test`.

## Regras que valem para quem mexer depois

- **Estoque não se edita direto.** `cafes.estoque` só muda por `estoque_movimentos` (há gatilho que recusa).
  Ajuste = `ajustar_estoque()`. Pode ficar negativo quando um pagamento confirma depois de o café acabar.
- **Preço sempre do servidor.** `registrar_venda` calcula o valor com o preço do cadastro.
- **Cliente nunca escreve direto** em pedidos, clientes ou cupons. Na fase 2, compra, "meus pedidos"
  e validação de cupom entram como funções do servidor.
- Função nova: `revoke execute … from public, anon` e conferir com `has_function_privilege`.
  Revogar só de `anon` não basta (o grant de PUBLIC continua).
