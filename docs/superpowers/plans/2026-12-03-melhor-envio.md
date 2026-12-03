# Melhor Envio completo (cotação, etiqueta, pagamento, rastreio): plano de implementação

> **Para quem for executar:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendada) ou superpowers:executing-plans. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** levar o Benni do "cota o frete" ao ciclo inteiro de envio: o cliente escolhe a entrega com os opcionais, o Gerson gera, paga (com saldo ou Pix na hora) e imprime a etiqueta pelo painel, e o pedido anda sozinho até "entregue", com e-mail e rastreio para o cliente.

**Arquitetura:** a lógica pura do Melhor Envio fica em `supabase/functions/_shared/envio.mjs`, sem `Deno.*`, para ser testada no Node, igual `loja.mjs`. Três Edge Functions novas: `envios` (ações do painel, só admin), `me-webhook` (avisos do Melhor Envio) e `envios-atualizar` (rede de segurança por cron, como o `pix-conferir`). Estado em `public.envios` e no log `public.envio_eventos`. A mudança do pedido para enviado ou entregue passa pela `privado.aplicar_status_pedido` que já existe, então o e-mail "Seu café saiu" já sai pela fila atual.

**Stack:** Supabase (Postgres 17, Edge Functions Deno), HTML/JS puro em `prototipo/`, testes em Node (PGlite e Playwright).

**Especificação:** não há documento separado. As decisões fechadas com o Edu em 03/12 estão em "Decisões" logo abaixo. O inventário da API está no fim deste arquivo.

## Decisões (Edu, 03/12/2026)

- **Loja:** entra tudo. Cotação por CEP (já existe), seguro pelo valor dos produtos, **aviso de recebimento e mão própria como opcionais que o cliente marca** (Correios, custo extra) e empacotamento automático pelo Melhor Envio (modo `products`).
- **Painel:** botão "Gerar etiqueta", que põe no carrinho do Melhor Envio. **Pagar pelo painel:** com saldo, se houver. Se faltar, o painel mostra um Pix de crédito na carteira, paga a etiqueta sozinho quando o crédito entra e libera "Imprimir". O caminho antigo ("Abrir no Melhor Envio" para pagar lá) continua disponível. Também: impressão em lote, cancelar etiqueta e lista de agências para postar.
- **Acompanhamento:** entra tudo. Rastreio automático, aviso do Melhor Envio (webhook), e-mail ao cliente e rastreio na "Minha conta".
- **Documento fiscal:** **declaração de conteúdo eletrônica (DCe)**, envio não comercial. Sem NF-e e sem inscrição estadual.
- **Fora desta fase:** logística reversa (devolução).
- **Conta:** o Gerson ainda vai criar a dele. Tudo é feito e testado no **sandbox**. Ligar em produção é trocar segredos (Tarefa 9).

## Restrições globais

- Textos de tela em português do Brasil, **sem travessão (— ou –)**. Use vírgula, dois-pontos ou ponto.
- Toda falha mostra o motivo em português na tela. Nunca "tente de novo" sozinho e nunca só `console.error`. O 422 do Melhor Envio traz os campos com problema: traduza.
- Cabeçalhos do Melhor Envio: `Authorization: Bearer`, `Accept/Content-Type: application/json`, `User-Agent: Benni Cafes (<ME_CONTATO>)`.
- Base: `https://sandbox.melhorenvio.com.br` quando `ME_AMBIENTE != 'producao'`, senão `https://melhorenvio.com.br`.
- Segredos novos: `ME_APP_SECRET` (assinatura do webhook). Já existiam no código: `ME_TOKEN`, `ME_AMBIENTE`, `ME_CEP_ORIGEM`, `ME_CONTATO`. O `ME_SERVICOS` vira só reserva: a lista oficial passa para a configuração do painel.
- Dado do remetente (CPF/CNPJ e endereço do Gerson) **nunca** em tabela legível por `anon`.
- Toda Edge Function nova entra no `config.toml` com `verify_jwt = false`. A `envios` confere o admin por conta própria (token do usuário e tabela `admins`).
- Migrations: número `20261203120000` em diante, conferido na pasta antes de criar.
- Commit e push no repo do Benni ao fim de cada tarefa (`git -C C:/Users/wexle/Desktop/benni-caf-s-especiais`).

## Foco da revisão

1. **Clique duplo em "Gerar etiqueta"** ou duas abas abertas: não pode criar dois envios ativos para o mesmo pedido. Índice único parcial em `envios(pedido_id) where status not in ('cancelada','expirada')`. Teste na Tarefa 1.
2. **Aviso fora de ordem** (webhook "entregue" antes de "postada", ou o cron relendo um estado velho): o envio só avança, nunca volta. O pedido vai a "enviado" e depois a "entregue" sem pular a baixa de estoque. Teste na Tarefa 1 (SQL) e na Tarefa 2.
3. **Frete grátis:** o cliente pagou R$ 0, mas a etiqueta custa. O painel mostra o custo real da etiqueta ao lado do frete cobrado. Teste na Tarefa 7.
4. **Pedido cancelado com etiqueta paga:** cancelar o pedido no painel precisa avisar "este pedido tem etiqueta paga, cancele a etiqueta para o dinheiro voltar" e oferecer o botão. Teste na Tarefa 7.
5. **Pix de crédito abandonado:** o Gerson fecha a tela antes de pagar. Na volta, o painel reaproveita o Pix pendente (mesmo valor, ainda válido) em vez de gerar outro. Crédito que entrou e não foi usado aparece como saldo. Teste na Tarefa 5.

---

### Tarefa 0: conferência no sandbox (manual, antes das Tarefas 4 a 6)

A documentação tem lacunas e erros de digitação. Cinco coisas precisam ser vistas funcionando antes de escrever código em cima delas.

**Precisa do Edu:** uma conta em `sandbox.melhorenvio.com.br` (gratuita, separada da do Gerson) e um token com todos os escopos de `cart-*`, `shipping-*`, `orders-read`, `transactions-read`, `purchases-read` e `users-read`.

- [ ] **1.** `GET /api/v2/me/balance`: existe? Qual o formato (`balance`, `reserved`, `debts`)? Se não existir, o plano B é tentar o checkout e ler o erro de saldo.
- [ ] **2.** `POST /api/v2/me/shipment/checkout` sem saldo: código HTTP e texto exato do erro.
- [ ] **3.** `POST /api/v2/me/balance` com `gateway`, `slug: 'pix'` e `value`: formato do QR em `payment` e como saber que o crédito entrou (o sandbox aprova em 5 min).
- [ ] **4.** `POST /api/v2/me/cart` não comercial com Correios PAC e com Jadlog: o que é obrigatório de verdade (`document` e `company_document`, `agency` na Jadlog, `products` da DCe)?
- [ ] **5.** Webhook: cadastrar uma URL de teste no app do sandbox e ver o formato real do `X-ME-Signature` (base64 ou hex).
- [ ] **6.** Anotar tudo em `supabase/LEIA-ME.md`, seção "Melhor Envio: o que a doc não diz". Ajustar as Tarefas 2, 4, 5 e 6 se algo contradisser o plano. Commit.

### Tarefa 1: banco (configuração de envio, envios, eventos)

**Arquivos:**
- Criar: `supabase/migrations/20261203120000_envios.sql`
- Teste: `supabase/testes/testa.mjs` (casos novos no fim)

**Interfaces que esta tarefa entrega:**
- `privado.envio_config` (linha única, `id = 1`): `remetente jsonb` (nome, documento, telefone, email, rua, numero, complemento, bairro, cidade, uf, cep), `servicos int[]` (ids do Melhor Envio oferecidos na loja; vazio = todos), `opcionais jsonb` (`{"aviso":bool,"mao_propria":bool}`, o que a loja oferece ao cliente), `atualizado_em`.
- `public.ler_envio_config() returns jsonb` e `public.salvar_envio_config(p jsonb) returns jsonb`: só admin (`privado.exige_admin()`). A segunda valida CEP com 8 dígitos, documento com 11 ou 14 e UF com 2 letras.
- `privado.config_envio_servidor() returns jsonb`: igual à de leitura, só para `service_role` (usada pelas Edge Functions).
- `public.envios`: `id uuid pk`, `pedido_id bigint fk pedidos`, `me_id uuid unique` (id do carrinho no Melhor Envio), `protocolo text`, `servico_id int`, `servico_nome text`, `preco numeric(10,2)`, `status text check in ('carrinho','paga','gerada','postada','entregue','nao_entregue','cancelada','expirada')`, `rastreio text default ''`, `rastreio_url text default ''`, `credito jsonb` (Pix de crédito pendente: valor, copia_cola, qr, expira), `criado_em`, `atualizado_em`. Índice único parcial do item 1 do Foco da revisão. RLS: select só admin. Sem insert, update ou delete para `authenticated`.
- `public.envio_eventos`: `id`, `envio_id`, `origem text check in ('painel','webhook','cron')`, `status_me text`, `bruto jsonb`, `recebido_em`. RLS como `pagamentos_mp`.
- `privado.aplicar_envio(p_me_id uuid, p_status text, p_rastreio text, p_rastreio_url text, p_origem text, p_bruto jsonb) returns public.envios`, só `service_role`:
  - grava o evento;
  - avança o status só se a nova posição for maior. Ordem: carrinho < paga < gerada < postada < entregue. `nao_entregue`, `cancelada` e `expirada` são finais e entram de qualquer posição, menos de `entregue`;
  - em `postada`, chama `privado.aplicar_status_pedido(pedido, 'enviado', rastreio)` se o pedido estiver em `pago` ou `moendo`;
  - em `entregue`, se o pedido ainda não foi a "enviado", passa antes por "enviado" e depois vai a "entregue".
- Revoke de `public, anon, authenticated` nas funções `privado.*` e grant a `service_role`. Conferir com `has_function_privilege`.

- [ ] **Passo 1: testes que falham** em `testa.mjs`:
  - `anon` não lê `envio_config` nem `envios` (permission denied ou 0 linhas);
  - cliente logado (`UID_CLIENTE`) não chama `salvar_envio_config` (erro de admin);
  - dono salva remetente com CEP `13560-000` e a leitura devolve `13560000`;
  - `salvar_envio_config` com documento de 9 dígitos dá erro em português;
  - dois envios ativos para o mesmo pedido: o segundo insert falha (índice único);
  - `aplicar_envio` sequência `gerada → entregue → postada`: termina `entregue`, o pedido termina `entregue` e o estoque baixou uma vez;
  - `aplicar_envio('postada', 'QB123BR')` com pedido em `moendo`: o pedido vira `enviado` com rastreio `QB123BR` e entra uma linha `enviado` em `privado.emails_fila`.
- [ ] **Passo 2:** `cd supabase/testes && npm test`. Esperado: os casos novos falham.
- [ ] **Passo 3:** escrever a migration.
- [ ] **Passo 4:** `npm test`. Esperado: tudo passa, inclusive os casos antigos.
- [ ] **Passo 5:** aplicar no projeto `benni-cafes` pelo CLI (`supabase db push --linked`), conferir os privilégios por SQL e fazer commit.

### Tarefa 2: regras puras do Melhor Envio (`envio.mjs`)

**Arquivos:**
- Criar: `supabase/functions/_shared/envio.mjs`
- Mover para lá, de `loja.mjs`: `montarProdutos` e o trecho de base e cabeçalhos de `cotar`. `loja.mjs` passa a importar de `envio.mjs`.
- Teste: criar `supabase/testes/testa-envio.mjs` e incluir no script `test` do `package.json`.

**Interfaces:**
- `meBase(ambiente) -> string` e `meCab(cfg) -> object`.
- `meChamar(cfg, metodo, caminho, corpo?, f = fetch) -> {ok, status, dados, erro}`. Nunca lança exceção. Em 4xx, `erro` sai de `erroME(status, dados)`.
- `erroME(status, dados) -> string`: traduz. 401 = "O token do Melhor Envio venceu ou foi trocado". 422 com `errors` = "Falta ou está errado: <campo em português>" (mapa `to.document → CPF do cliente`, `to.number → número do endereço`, `from.* → endereço da loja (painel › Envios)` etc.). Saldo insuficiente = texto da Tarefa 0. Sem mapa conhecido, o texto cru do Melhor Envio.
- `corpoCarrinho({pedido, itens, remetente, servicoId, opcoes, volumes}) -> object`: `options.non_commercial = true`, sem `invoice`, `insurance_value` = soma dos itens, `receipt` e `own_hand` vindos de `opcoes`, `products` = `[{name, quantity, unitary_value}]` com nome do café, peso e moagem (vai na DCe), `tags: [{tag: 'Pedido #<id>', url: null}]`, `platform: 'Benni Cafés'`. Destinatário com `document` = CPF do cliente. Remetente com `document` ou `company_document` conforme 11 ou 14 dígitos.
- `volumesDoServico(cotacao, servicoId) -> [{height,width,length,weight}]`: pega os `packages` do serviço escolhido numa cotação nova e devolve `null` se o serviço sumiu.
- `STATUS_ME` (mapa `pending→carrinho`, `released→paga`, `generated→gerada`, `posted→postada`, `delivered→entregue`, `undelivered→nao_entregue`, `canceled|cancelled→cancelada`, `expired→expirada`) e `lerEnvioME(o) -> {meId, status, rastreio, rastreioUrl}`, que aceita tanto o `data` do webhook quanto a resposta do `/shipment/tracking`.
- `assinaturaMEValida(segredo, corpoCru, cabecalho) -> Promise<bool>`: HMAC-SHA256 do corpo cru, comparação em tempo constante, no formato confirmado na Tarefa 0.

- [ ] **Passo 1: testes que falham:**
  - corpo não comercial sem `invoice`, com `non_commercial: true`, seguro de 2 × 53,33 + 5 × 6,11 = 137,21 e nome do produto contendo "Nº 4 · 250 g · Moído";
  - remetente com CNPJ vai em `company_document`, com CPF vai em `document`;
  - `volumesDoServico` acha o PAC e devolve `null` para id ausente;
  - `lerEnvioME` com `status: 'cancelled'` e com `'canceled'` dá `cancelada`;
  - `erroME(422, {errors: {'to.number': ['...']}})` contém "número do endereço";
  - assinatura certa passa, um byte trocado no corpo reprova, cabeçalho vazio reprova;
  - os testes antigos de `testa-loja.mjs` continuam passando depois da mudança.
- [ ] **Passo 2:** `npm test`. Esperado: os testes novos falham.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npm test`. Esperado: tudo passa.
- [ ] **Passo 5:** commit.

### Tarefa 3: loja com opcionais e transportadoras do painel

**Arquivos:**
- Modificar: `supabase/functions/_shared/loja.mjs` (`cotar` aceita `opcoes` e `servicos` como array), `supabase/functions/frete/index.ts`, `supabase/functions/checkout/index.ts`
- Modificar: `prototipo/index.html` (passo de entrega do checkout, perto da linha 2230)
- Teste: `supabase/testes/testa-loja.mjs` e `testes/navegador/testa-navegador.mjs`

**Interfaces:**
- `cotar(cep, orc, cfg, f, opcoes = {aviso:false, mao_propria:false})`: manda `options.receipt` e `options.own_hand`. Os serviços oferecidos vêm de `config_envio_servidor().servicos`, com reserva no `ME_SERVICOS`.
- `frete` e `checkout` recebem `opcoes`, que só valem se a configuração permitir (`opcionais.aviso` e `opcionais.mao_propria`). O checkout grava em `entrega.servico.opcoes` e recota com as mesmas opções antes de cobrar.
- `frete` passa a devolver também `opcionais` (o que a loja oferece), para a tela saber se mostra as caixas.

- [ ] **Passo 1: testes que falham:**
  - `cotar` com `{aviso:true}` manda `receipt: true`;
  - opcional que a loja não oferece é ignorado mesmo se vier do navegador;
  - no navegador: com o mock devolvendo `opcionais: {aviso:true}`, aparece a caixa "Aviso de recebimento (+ valor)". Marcar dispara uma cotação nova e o total muda;
  - com `opcionais` desligados, nenhuma caixa aparece.
- [ ] **Passo 2:** rodar os dois `npm test`. Esperado: falham.
- [ ] **Passo 3:** implementar. A caixa explica em uma linha: "Aviso de recebimento: os Correios devolvem um comprovante assinado" e "Mão própria: só entregam para você".
- [ ] **Passo 4:** os dois `npm test` passam.
- [ ] **Passo 5:** deploy de `frete` e `checkout` (`supabase functions deploy frete checkout`) e commit.

### Tarefa 4: Edge Function `envios`, ações do painel (gerar, imprimir, cancelar, agências)

**Arquivos:**
- Criar: `supabase/functions/envios/index.ts`
- Modificar: `supabase/config.toml` (`[functions.envios] verify_jwt = false`), `supabase/functions/_shared/loja.mjs` (CORS: `Access-Control-Allow-Methods` continua `POST, OPTIONS`)
- Teste: lógica de orquestração em `envio.mjs` como funções puras com `fetch` e banco injetados, testadas em `testa-envio.mjs`

**Interfaces:**
- `POST /functions/v1/envios` com `Authorization: Bearer <token do usuário>` e corpo `{acao, pedidos?: number[], ...}`. Sem token válido ou fora de `admins`: 401 ou 403 `{erro}`.
- `acao: 'gerar'`, para cada pedido em `pago` ou `moendo` sem envio ativo:
  1. recota com o serviço e as opções gravados no pedido e pega os volumes;
  2. `POST /me/cart`;
  3. grava em `envios` (`status 'carrinho'`, `preco` = preço devolvido pelo carrinho).

  Resposta: `{resultados: [{pedido, ok, envio?, erro?}]}`. Um pedido com erro não derruba os outros.
- `acao: 'imprimir'` (`pedidos`): para os envios em `paga`, chama `/shipment/generate`. Depois chama `/shipment/print` com `mode: 'private'` para todos, numa só URL (lote). Resposta `{url}`. Os gerados passam por `aplicar_envio(..., 'gerada', origem 'painel')`.
- `acao: 'cancelar'` (`pedidos`): `/shipment/cancellable` e depois `/shipment/cancel` com `reason_id: '2'` e descrição "Cancelado pelo painel da loja". Envio em `carrinho` sai com `DELETE /me/cart/{id}`. Os dois casos terminam em `aplicar_envio(..., 'cancelada')`.
- `acao: 'agencias'` (`{empresa}`): `/shipment/agencies` com a UF e a cidade do remetente. Resposta `[{nome, endereco, horario?}]`.
- `acao: 'link'` (`pedidos`): URL do carrinho no painel do Melhor Envio, para o caminho "pagar lá".

- [ ] **Passo 1: testes que falham** (`testa-envio.mjs`, com Melhor Envio e banco falsos):
  - `gerar` com 2 pedidos, um com CPF faltando: um ok e um com erro "CPF do cliente";
  - `gerar` de pedido que já tem envio ativo: devolve o envio existente, sem chamar `/me/cart`;
  - `imprimir` com um envio `paga` e um `gerada`: `generate` só para o primeiro, `print` com os dois;
  - `cancelar` de envio `carrinho` usa `DELETE` e de envio `paga` usa `/shipment/cancel`;
  - usuário que não é admin recebe 403.
- [ ] **Passo 2:** `npm test`. Esperado: falham.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npm test` passa.
- [ ] **Passo 5:** deploy e teste de ponta a ponta no sandbox: um pedido de teste vira etiqueta no carrinho da conta sandbox (confirmar abrindo o painel do sandbox). Commit.

### Tarefa 5: pagar pelo painel (saldo ou Pix de crédito)

**Arquivos:** `supabase/functions/envios/index.ts`, `supabase/functions/_shared/envio.mjs`, `supabase/testes/testa-envio.mjs`

**Interfaces:**
- `acao: 'saldo'`: devolve `{saldo}` (endpoint conferido na Tarefa 0).
- `acao: 'pagar'` (`pedidos`):
  1. soma o `preco` dos envios em `carrinho`;
  2. se o saldo cobre, faz `/shipment/checkout` com os `me_id`, chama `aplicar_envio(...,'paga')` e responde `{pago: true}`;
  3. se não cobre, `falta = soma - saldo`, arredondado para cima no centavo. Se já existe `credito` válido com o mesmo valor em algum desses envios, reaproveita (item 5 do Foco da revisão). Senão, `POST /me/balance` Pix e grava em `envios.credito`. Responde `{pago: false, pix: {valor, copia_cola, qr, expira}}`.
- `acao: 'pagar_conferir'` (`pedidos`): o painel chama a cada 10 s enquanto o Pix está na tela. Se o saldo já cobre, faz o checkout e limpa o `credito`. Responde `{pago}`.

- [ ] **Passo 1: testes que falham:**
  - saldo 50 e etiquetas de 18,40 + 22,10: checkout direto, sem Pix;
  - saldo 10 e etiqueta de 18,40: Pix de 8,40;
  - segunda chamada a `pagar` com o mesmo Pix válido: não chama `/me/balance` de novo;
  - `pagar_conferir` com saldo ainda baixo: `{pago:false}` e nenhum checkout;
  - checkout que volta "já foi paga": trata como pago (o envio vai para `paga`), sem erro na tela.
- [ ] **Passo 2:** falham. **Passo 3:** implementar. **Passo 4:** passam.
- [ ] **Passo 5:** teste de ponta a ponta no sandbox, com saldo zerado se der, e commit.

### Tarefa 6: rastreio automático (webhook e cron)

**Arquivos:**
- Criar: `supabase/functions/me-webhook/index.ts` e `supabase/functions/envios-atualizar/index.ts`
- Criar: `supabase/migrations/20261203120100_envios_cron.sql` (`cron.schedule('benni-envios-atualizar', '*/30 * * * *', ...)` no mesmo molde de `benni-emails-reserva`)
- Modificar: `supabase/config.toml` (as duas com `verify_jwt = false`)

**Interfaces:**
- `me-webhook`: lê o corpo **cru**, valida com `assinaturaMEValida(ME_APP_SECRET, ...)` e responde 401 se for inválida. Válido: `lerEnvioME(data)` → `aplicar_envio(..., origem 'webhook', bruto = corpo)` → `emailsEmSegundoPlano`. Sempre responde 200 em menos de 6 s quando a assinatura confere, até se o `me_id` for desconhecido (só registra), para o Melhor Envio não ficar reenviando.
- `envios-atualizar`: aceita só chamada com a chave do servidor, igual `enviar-emails`. Pega os envios em `paga`, `gerada` ou `postada` que não mudaram há mais de 25 min, chama `/shipment/tracking` em lotes de 50 e faz `aplicar_envio(..., 'cron')` só quando o status muda. Depois drena os e-mails.

- [ ] **Passo 1: testes que falham** (a lógica testável fica em `envio.mjs`, com `processarAviso(corpoCru, cabecalho, segredo, aplicar)`):
  - aviso com assinatura errada: `aplicar` não é chamado;
  - `order.posted` com `tracking: 'QB1BR'`: `aplicar('postada','QB1BR')`;
  - id desconhecido: não lança exceção e responde 200;
  - o cron com tracking `delivered` de um envio `gerada` chama `aplicar('entregue')`, e o banco (Tarefa 1) cuida de passar por "enviado".
- [ ] **Passo 2:** falham. **Passo 3:** implementar. **Passo 4:** passam.
- [ ] **Passo 5:** deploy, cadastro do webhook no app do sandbox e espera do ciclo automático do sandbox (status muda a cada 15 min). Conferir que o pedido de teste chega a "entregue" sozinho e que a fila gravou o e-mail "enviado". Commit.

### Tarefa 7: painel do dono

**Arquivos:**
- Modificar: `prototipo/dados.js`. Criar `Banco.funcaoAdmin(nome, corpo)`, igual `funcao` mas com `Authorization: Bearer <access_token da sessão>`. Carregar `envios` junto dos pedidos em `carregar()`.
- Modificar: `prototipo/index.html`, `cardPedAdm`, `pedAcao` e a tela de pedidos (linhas ~3125 a 3165). Criar a tela `admEnvios` no menu do painel.
- Teste: `testes/navegador/testa-navegador.mjs`, com respostas de `envios` no `mock-supabase.js`

**Comportamento (o que a tela faz em cada estado do envio):**
- Pedido `pago` ou `moendo` sem envio: botão **"Gerar etiqueta"**. Com etiqueta em `carrinho`: **"Pagar etiqueta (R$ X)"** e o link discreto "ou pagar no Melhor Envio". Em `paga` ou `gerada`: **"Imprimir etiqueta"**, que abre a URL numa aba. Em `postada` ou depois: o status e o rastreio, sem botão. Mostrar **"Etiqueta R$ X"** ao lado do frete cobrado (item 3 do Foco da revisão).
- O campo manual de rastreio continua existindo para envio feito fora do Melhor Envio.
- **Lote:** caixas de seleção nos cards e a barra "3 selecionados: Gerar · Pagar · Imprimir".
- **Pix de crédito:** uma janela com o QR, o copia e cola, o valor e "Assim que o crédito cair, a etiqueta é paga sozinha". O painel chama `pagar_conferir` a cada 10 s e fecha a janela com um toast quando paga.
- **Cancelar pedido com etiqueta paga:** o aviso do item 4 do Foco da revisão e o botão "Cancelar etiqueta também".
- **Tela "Envios":** formulário do remetente, transportadoras oferecidas (lista vinda de `/shipment/companies` via `envios` `acao:'servicos'`, que entra nesta tarefa), opcionais oferecidos ao cliente, medidas das embalagens (`conteudo_site.embalagens`, que hoje são estimativas), saldo atual e agências para postar (`acao:'agencias'`).
- Toda resposta `{erro}` aparece no toast **com o motivo**.

- [ ] **Passo 1: testes de navegador que falham:**
  - card `pago` mostra "Gerar etiqueta". Clicar chama `envios` com `acao:'gerar'` e o card passa a "Pagar etiqueta (R$ 18,40)" **sem recarregar a página**;
  - resposta `{pago:false, pix}` abre a janela com o copia e cola;
  - erro "Falta ou está errado: CPF do cliente" aparece no toast;
  - pedido com frete grátis e etiqueta de 18,40 mostra os dois valores;
  - cancelar pedido com envio `paga` mostra o aviso da etiqueta;
  - a tela "Envios" salva o remetente (chama `salvar_envio_config`) e mostra o erro de CEP inválido.
- [ ] **Passo 2:** falham. **Passo 3:** implementar. **Passo 4:** passam.
- [ ] **Passo 5:** teste manual no sandbox pelo site publicado (preview da Vercel): gerar, pagar e imprimir um pedido de teste. Commit.

### Tarefa 8: rastreio na "Minha conta"

**Arquivos:**
- Modificar: a função do banco que devolve os pedidos da Minha conta (achar com `grep -n "Meus pedidos" prototipo/index.html` e a RPC chamada por `Banco.publica`) para incluir `envio_status` e `rastreio_url`
- Migration: `supabase/migrations/20261203120200_conta_rastreio.sql`
- Modificar: `prototipo/index.html`, bloco "Meus pedidos" (~linhas 2987 e 3019)
- Teste: `testa.mjs` (a função devolve os campos novos só para o dono do pedido) e `testa-navegador.mjs`

**Comportamento:** cada pedido mostra uma linha de etapas (Pago · Preparando · Postado · Entregue) e o botão "Acompanhar entrega" quando há rastreio. O link usa `rastreio_url` do Melhor Envio e, se vier vazio, o `melhorrastreio.com.br` que o e-mail já usa.

- [ ] **Passo 1:** testes que falham, incluindo "outro cliente não vê o rastreio". **Passo 2:** falham. **Passo 3:** implementar. **Passo 4:** passam. **Passo 5:** aplicar a migration e fazer commit.

### Tarefa 9: documentação e roteiro de ligar em produção

**Arquivos:** `supabase/LEIA-ME.md` (seção "Envios") e `docs/melhor-envio-ligar-producao.md` (roteiro para o Edu, em linguagem simples)

- [ ] **Passo 1:** escrever o roteiro do dia em que o Gerson tiver conta:
  1. criar o app em Integrações › Área Dev, com callback = URL do site;
  2. gerar o token com os escopos da Tarefa 0;
  3. cadastrar o webhook `https://zzdwukfjpnrppuzfxafu.supabase.co/functions/v1/me-webhook`;
  4. `supabase secrets set ME_TOKEN=… ME_AMBIENTE=producao ME_CEP_ORIGEM=… ME_CONTATO=… ME_APP_SECRET=…`;
  5. preencher a tela "Envios" (remetente, transportadoras, medidas reais);
  6. fazer um pedido real barato do começo ao fim.

  Anotar também: **o token do Melhor Envio vence** (30 dias se for OAuth, ou o prazo do token do painel). Registrar a data no LEIA-ME e pôr um lembrete.
- [ ] **Passo 2:** rodar todos os testes (`supabase/testes` e `testes/navegador`), conferir que passam e fazer commit.

---

## Inventário da API (lido em 03/12/2026, docs.melhorenvio.com.br)

Cotação `POST /api/v2/me/shipment/calculate` · transportadoras `GET /shipment/companies` · serviços `GET /shipment/services` · agências `GET /shipment/agencies` · carrinho `POST /me/cart`, `GET` e `DELETE /me/cart/{id}` (vale 20 dias) · compra `POST /shipment/checkout` · crédito `POST /me/balance` (Pix ou boleto) · gerar `POST /shipment/generate` · imprimir `POST /shipment/print` (link) e `GET /me/imprimir/{pdf|zpl|jpeg}/{id}` · DACE `GET /me/imprimir/dace/{formato}/{id}` · prévia `POST /shipment/preview` · cancelar `POST /shipment/cancellable` e `POST /shipment/cancel` (`reason_id` "2", estorno em 12 h) · rastreio `POST /shipment/tracking` · busca `GET /me/orders/search?q=` · lista `GET /me/orders` · reversa `POST /me/cart/reverse` (fora desta fase). Webhook: eventos `order.created|pending|released|generated|received|posted|delivered|cancelled|undelivered|paused|suspended`, `X-ME-Signature` HMAC-SHA256, 5 tentativas a cada 15 min, só para etiquetas criadas pelo mesmo app. Limite: 250 requisições por minuto. Sandbox: só Correios e Jadlog, R$ 10.000 fictícios, status mudam sozinhos a cada 15 min.
