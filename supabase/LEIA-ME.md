# Banco do Benni (Supabase)

Projeto Supabase **separado** do Ranketes: **`benni-cafes`** (ref `zzdwukfjpnrppuzfxafu`),
org Digivora, São Paulo, criado em 01/12/2026. ⚠️ A org está no **plano grátis**: o projeto
**pausa depois de 7 dias sem uso**. Antes de lançar de verdade, passar a org para o Pro.

Já feito em 01/12: as 5 migrations aplicadas (`db push`), cadastro aberto desligado,
senha mínima de 10, endereço do site e redirecionamento em `config.toml`
(enviado com `supabase config push`). Conferido pela API pública: o visitante lê o
catálogo e é barrado em clientes, em gravação no catálogo e nas funções do painel.
Feito em 02/12: passos 3, 4 e 6. O dono (Gerson) tem conta no Auth e está em `admins`, com a
senha provisória entregue fora do repo. O site está **ligado no banco** (`BANCO_CFG`), e a Public
Key do Mercado Pago está em `MP_PUBLICA`. `MP_ACCESS_TOKEN` e `MP_WEBHOOK_SECRET` estão nos
segredos. Os testes de navegador trocam as duas linhas sozinhos e nunca tocam o banco real.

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
| `migrations/…_harmonizacao_em_branco.sql` | Harmonização sem rascunho: o dono preenche |
| `migrations/…_loja_online.sql` | Loja: `orcar_carrinho`, `criar_pedido_site`, `registrar_pagamento_mp` (só o servidor chama), `status_pedido_site` (o cliente consulta com número + chave), registro `pagamentos_mp` e medidas das embalagens (**estimativas**) em `conteudo_site.embalagens` |
| `migrations/…_origem_cliente.sql` | "Como conheceu a Benni?" na compra: origens `google` e `outro`, texto em `origem_detalhe`; não sobrescreve a origem anotada pelo dono |
| `migrations/…_minha_conta_codigo.sql` | Minha conta sem senha: código de 6 números por e-mail (só hash, 10 min, 5 tentativas, 3 códigos/15 min), entrada de 30 dias guardada como hash. `conta_pedir_codigo` só o servidor; `conta_entrar`/`conta_dados`/`conta_sair` públicas |
| `migrations/…_pix_vencido_e_emails.sql` | Pix "aguardando" com mais de 35 min cancela sozinho (pg_cron a cada 10 min; cartão em análise não). Fila `privado.emails_fila`: pago gera "Pedido confirmado", enviado gera "Pedido enviado" (uma vez por pedido); a Edge Function `enviar-emails` manda pelo Resend, chamada na hora e de reserva a cada 2 min |
| `migrations/…_frete_gratis_cliente.sql` | 07/12: `clientes.frete_gratis` (caixinha na ficha do painel). `orcar_carrinho` reconhece pelo e-mail (sem diferenciar maiúscula) e liga `gratis` (entrega mais barata de graça) + devolve `gratis_cliente`. Quem digitar o e-mail de um cliente marcado também ganha: compra é sem conta |
| `migrations/…_fotos_novas_cafes.sql` | 07/12: `cafes.foto` dos Nº 1, 2, 3, 4, 5 e 7 passa para as fotos novas (`img/produtos/benni-0N-v2.jpg`, frente e verso). |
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
   `<site>/` em *Redirect URLs* (é para onde volta o link de "Esqueci a senha"; o site leva sozinho para o painel, que desde 08/12 fica em `#/sala-de-torra`, não mais `#/admin`).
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

## Loja online: frete (Melhor Envio) e pagamento (Mercado Pago) — 01/12

Quatro Edge Functions públicas em `supabase/functions/` (regras comuns em `_shared/loja.mjs`,
testadas em `testes/testa-loja.mjs`). **Desde 02/12 o pagamento usa a API de Orders** do Mercado
Pago (`/v1/orders`), porque a de Payments está marcada como "será descontinuada". `lerOrder`
traduz o status da order para o vocabulário que `registrar_pagamento_mp` já entendia.

| Função | O que faz | Sem as chaves |
|---|---|---|
| `frete` | Recalcula o carrinho no banco e cota no Melhor Envio | Tabela por região, marcada como estimativa |
| `checkout` | Confere tudo de novo, cria o pedido "aguardando" e a order (Pix ou cartão) | Responde "pagamento ainda não foi ligado" (503), sem criar pedido |
| `mp-webhook` | Aviso do Mercado Pago (evento **Order**): confere a assinatura, consulta a order na API e só então marca pago/cancelado | Recusa (503) |
| `pix-conferir` | **Rede de segurança do Pix**: a tela do QR chama a cada ~12 s com número + chave do pedido; consulta a order e registra se já decidiu. Pix confirma mesmo se o aviso do MP se perder | Não faz nada; a tela segue perguntando ao banco |

Testado de verdade no modo de teste em 02/12: cartão APRO (pago), OTHE (cancelado com motivo),
CONT (em análise) e Pix (QR gerado; aprovado e confirmado pela `pix-conferir`). Para Pix de teste
aprovar sozinho, o nome do comprador começa com **APRO**; para cartão, o nome no cartão é APRO/OTHE/CONT.

Publicar: `supabase functions deploy <nome> --no-verify-jwt --project-ref zzdwukfjpnrppuzfxafu`.

### Para ligar (segredos ficam no Supabase, nunca no site)

```bash
# Melhor Envio — conta de TESTE em sandbox.melhorenvio.com.br › Integrações › Permissões de acesso › Gerar token
#   (escopos: shipping-calculate; para etiqueta, mais tarde: cart-write, shipping-checkout, shipping-generate, shipping-print)
supabase secrets set --project-ref zzdwukfjpnrppuzfxafu \
  ME_TOKEN=... ME_AMBIENTE=sandbox ME_CEP_ORIGEM=00000000 ME_CONTATO=email-de-contato
#   opcional: ME_SERVICOS=1,2  (só PAC e SEDEX; vazio = todas as transportadoras)

# Mercado Pago — Suas integrações › criar aplicação › Credenciais de TESTE
supabase secrets set --project-ref zzdwukfjpnrppuzfxafu MP_ACCESS_TOKEN=TEST-...
#   Webhooks: URL https://zzdwukfjpnrppuzfxafu.supabase.co/functions/v1/mp-webhook , evento "Order (Mercado Pago)", na aba de TESTE e depois na de produção;
#   a "assinatura secreta" que ele mostra vai em:
supabase secrets set --project-ref zzdwukfjpnrppuzfxafu MP_WEBHOOK_SECRET=...
```

- A **Public Key** do Mercado Pago (pública) vai em `MP_PUBLICA`, no `prototipo/dados.js`. Vazia = o site oferece só Pix.
- Produção: trocar `ME_AMBIENTE=producao`, o token pelo da conta real e as credenciais do MP pelas de produção.
- O site só usa tudo isso no **modo banco** (`BANCO_CFG` preenchido no `dados.js`). Hoje o site no ar está em modo apresentação.
- **Pendências do dono:** CEP de onde o café sai, peso e caixa reais de cada embalagem (trocar em
  `conteudo_site.embalagens`; hoje são estimativas) e quais transportadoras oferecer.
- Pagamento com problema (valor diferente, cobrança em dobro, estorno, aprovado depois de cancelado)
  fica em `pagamentos_mp.problema` e aparece em vermelho no Início do painel.

## Minha conta: código de 6 números por e-mail — 01/12

Sem senha e sem o Supabase Auth (que fica só para o painel do dono). O cliente digita o e-mail da
compra, a Edge Function `conta-codigo` gera o código no banco e manda pelo **Resend**; o cliente digita
o código e entra por 30 dias naquele aparelho. A tela responde igual tendo ou não compra com o e-mail.

Para ligar:
1. Criar conta em resend.com, adicionar o domínio `bennicafe.com.br` e colocar no DNS da Vercel
   os registros que ele mostrar (Vercel › Domains › bennicafe.com.br › DNS Records). Esperar ficar "Verified".
2. Gerar uma API Key (permissão "Sending access") e:
   ```bash
   supabase secrets set --project-ref zzdwukfjpnrppuzfxafu RESEND_API_KEY=re_...
   # opcional (padrão: Benni Cafés <nao-responda@bennicafe.com.br>)
   supabase secrets set --project-ref zzdwukfjpnrppuzfxafu EMAIL_REMETENTE="Benni Cafés <nao-responda@bennicafe.com.br>"
   ```
Sem a chave, a tela diz que o acesso ainda não foi ligado e mostra o WhatsApp. Plano grátis do Resend:
3.000 e-mails/mês (100/dia). O mesmo serviço serve depois para "pedido confirmado" e "pedido enviado".

## E-mails do pedido e Pix vencido — 01/12

- **Pedido confirmado** (com itens, total e endereço) sai quando o pagamento é aprovado; **Pedido enviado**
  (com rastreio e link do Melhor Rastreio) sai quando o dono marca "enviado" no painel.
- Usam a mesma `RESEND_API_KEY` da Minha conta. Sem a chave, a fila espera; e-mail com mais de 3 dias
  na fila não sai mais (para não chegar "pedido confirmado" de semana passada quando ligar).
- Agendamentos (`select * from cron.job`): `benni-cancela-pix-vencido` (10 min) e `benni-emails-reserva`
  (2 min, só chama a função se houver e-mail esperando). Ver falhas: `select * from privado.emails_fila where erro <> ''`.

## Envios pelo Melhor Envio (03/12)

Plano: `docs/superpowers/plans/2026-12-03-melhor-envio.md`. Ligar na conta do Gerson:
`docs/melhor-envio-ligar-producao.md`.

**Onde fica cada coisa**

- Regras puras: `functions/_shared/envio.mjs` (carrinho com declaração de conteúdo, erros em
  português, leitura do rastreio, assinatura do aviso) e `functions/_shared/envio-acoes.mjs`
  (gerar, pagar, imprimir, cancelar, rodada do cron). Testes no Node: `testa-envio.mjs` e
  `testa-acoes.mjs`, com Melhor Envio e banco simulados.
- Funções: `envios` (painel; só quem está em `admins`), `me-webhook` (aviso do Melhor Envio,
  confere `X-ME-Signature` com `ME_APP_SECRET`), `envios-atualizar` (pg_cron
  `benni-envios-atualizar`, a cada 30 min). `frete` e `checkout` cotam a partir do CEP da tela
  Envios (o mesmo da etiqueta); `ME_CEP_ORIGEM` só vale enquanto a tela estiver vazia.
- Banco: `privado.envio_config` (remetente, transportadoras, opcionais), `conteudo_site.embalagens`
  (medidas; `ler/salvar_embalagens`, só o dono), `public.envios` (uma etiqueta ativa por pedido,
  índice `envios_um_ativo_por_pedido`), `public.envio_eventos` (todo aviso, até de etiqueta
  desconhecida), `privado.aplicar_envio` (só avança; postada/entregue movem o pedido e disparam o
  e-mail). Atalhos do servidor `envio_*` só para `service_role`.
- Painel: card do pedido (Gerar · Pagar · Imprimir · Cancelar etiqueta, lote, janela do Pix) e a tela
  **Envios**. Minha conta: etapas e "Acompanhar entrega" (`conta_dados` traz `envio_status` e
  `rastreio_url`).

**Regras que não são óbvias**

- O webhook só avisa etiquetas criadas por um **aplicativo** do Melhor Envio. Com token pessoal,
  quem acompanha é o cron. `envio_para_conferir` trava cada etiqueta 25 min, então chamar a função
  de novo não gasta API.
- `atualizado_em` de `envios` só muda quando algo além de `conferido_em` muda (gatilho com `when`).
- Cancelar etiqueta paga marca "cancelada" na hora; o Melhor Envio confirma depois e o valor volta à
  carteira em até 12 h.
- Sem saldo, o painel pede um Pix de crédito com o que falta (arredondado para cima) e reaproveita o
  mesmo Pix enquanto o valor bater e ele não vencer.

**Segredos hoje (03/12):** `ME_TOKEN` da **conta de TESTE** do Edu no sandbox, `ME_AMBIENTE=sandbox`,
`ME_CEP_ORIGEM=08771910` (perto do Gerson). `ME_CONTATO` não definido (vai
`contato@bennicafe.com.br`). `ME_APP_SECRET` não definido: o `me-webhook` recusa tudo até ter.
**O token do painel vence em 12/2027** (campo `exp` do JWT). Ao trocar pelo do Gerson, anotar aqui
a nova data.

### Melhor Envio: o que a doc não diz (visto no sandbox em 03/12)

- **Saldo:** `GET /api/v2/me/balance` → `{"balance": 10000, "reserved": 0, "debts": 0}`.
- **Sandbox, trecho Mogi → São Paulo:** Correios (PAC, SEDEX, Mini Envios) respondem "Transportadora
  não atende este trecho"; só Jadlog (.Package 3, .Com 4) cota. Aviso de recebimento e mão própria
  não mudam nada na Jadlog (são dos Correios).
- **Empacotamento:** 2 × 500 g (16×8×25, 0,56 kg) + 1 × 250 g viraram 1 caixa 15×23×25 de 1,42 kg.
- **Carrinho Jadlog:** não pediu `agency`. Exige `from.phone` e `to.phone` (o celular do cliente é
  opcional no site: sem ele vai o telefone da loja). CPF é conferido pelos dígitos ("deve ter um CPF
  válido"): o checkout passou a barrar CPF inválido. Remetente pessoa física com `document` funcionou.
  Número vazio foi aceito (mandamos "S/N").
- **422:** `{"message": "... (e mais 8 erros)", "errors": {"from.phone": [...], ...}}`.
  Erro de etiqueta vem como `{"message": "E-PRT-0011: ...", "suggestion": "..."}`.
- **Checkout:** com saldo, `purchase.status = "paid"` na hora. Pagar de novo a mesma etiqueta
  devolve **204 vazio** (não é erro).
- **Gerar:** `{"<id>": {"message": "Envio encaminhado para geração", "status": true}}`: é assíncrono.
  `POST /shipment/print` devolve a URL do portal na hora; `GET /me/imprimir/pdf/{id}` dá 422
  (E-PRT-0011) até a geração terminar, depois devolve `["<url do PDF>"]`.
- **Cancelar:** `{"<id>": {"canceled": true, "status": "pending"}}`: o pedido de cancelamento fica
  pendente; o rastreio continuou "released" e o saldo não voltou na hora (estorno em até 12 h).
- **Crédito por Pix:** `POST /me/balance` com `gateway: "yapay-transparente"`, `slug: "pix"`,
  `value: "8.40"`. Resposta: `payment.status = "pending"` e, dentro de `payment.response` (JSON em
  texto), `data_response.transaction.payment.qrcode_original_path` (copia e cola),
  `qrcode_path` (imagem) e `url_payment`; validade em `max_days_to_keep_waiting_payment` (~1 dia).
  `mercado-pago` está "descontinuado"; `pagarme`/`pix` são inválidos.
- **Webhook:** não há API para cadastrar (`/api/v2/me/webhooks` devolve a página HTML). Cadastro só no
  painel, num aplicativo da Área Dev. Formato da assinatura ainda não visto (o código aceita
  base64 e hex do HMAC-SHA256; quando chegar o primeiro aviso, conferir no log e restringir).
