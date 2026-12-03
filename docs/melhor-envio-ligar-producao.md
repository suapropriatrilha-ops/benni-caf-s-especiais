# Melhor Envio: ligar na conta do Gerson

Roteiro para o dia em que o Gerson tiver a conta do Melhor Envio. Hoje (03/12/2026) tudo roda no
**sandbox**, com a conta de teste do Edu: as etiquetas são de mentira e o dinheiro é fictício.

Leva uns 30 minutos. Os passos 1 a 3 são no site do Melhor Envio, com a conta do Gerson.

## 1. Conferir a conta

- Conta criada e com o **CPF ou CNPJ conferido** (sem isso o Melhor Envio não deixa comprar etiqueta).
- Endereço de coleta igual ao que vai na tela Envios do painel.

## 2. Gerar o token

Em **Integrações › Permissões de acesso › Tokens**, criar um token. O mais simples é **marcar todas
as permissões**, como foi feito no token de teste (com ele, cotação, carrinho, compra, Pix de
crédito, impressão, cancelamento e rastreio funcionaram). Se preferir marcar só o necessário: todas
as `cart-*` e `shipping-*`, mais `orders-read`, `purchases-read`, `transactions-read`,
`companies-read` e `users-read`, e qualquer uma que fale de saldo ou carteira (o Pix de crédito
precisa). Depois de trocar, conferir na tela Envios se o saldo aparece: se não aparecer, faltou
permissão.

**Anote a data de validade do token.** Quando ele vence, o frete do site volta para a tabela da loja e
o painel para de gerar etiqueta, sem aviso nenhum. Registre a data no `supabase/LEIA-ME.md` e
ponha um lembrete uma semana antes.

## 3. Aviso automático (webhook), opcional

O Melhor Envio só avisa sozinho as etiquetas criadas por um **aplicativo** dele. Com o token do
passo 2 (token pessoal), quem acompanha o rastreio é a rodada automática do servidor, a cada
30 minutos. Isso já basta: o cliente recebe o e-mail de "enviado" e o pedido vira "entregue" sozinho.

Se quiser o aviso na hora: em **Integrações › Área Dev**, criar um aplicativo, cadastrar o webhook
`https://zzdwukfjpnrppuzfxafu.supabase.co/functions/v1/me-webhook` e guardar o **segredo** do
aplicativo (vira o `ME_APP_SECRET` do passo 4). Aí o token tem de ser gerado por esse aplicativo.

## 4. Trocar os segredos no servidor

No terminal, dentro da pasta do projeto (o Supabase do Benni já está ligado nela):

```bash
supabase secrets set ME_AMBIENTE=producao ME_TOKEN=<token do passo 2> ME_CONTATO=<e-mail do Gerson>
# só se fez o passo 3:
supabase secrets set ME_APP_SECRET=<segredo do aplicativo>
```

O token nunca vai para o site nem para o git: fica só no Supabase.

## 5. Preencher a tela Envios do painel

Entrar no painel com a conta do dono e abrir **Envios**:

1. **Quem envia:** nome, CPF ou CNPJ, telefone, e-mail e o endereço de onde o café sai. O CEP daqui
   é o ponto de partida do frete e da etiqueta.
2. **Na loja:** quais transportadoras o cliente pode escolher e se oferece aviso de recebimento e
   mão própria.
3. **Medidas dos pacotes:** pesar e medir um pacote de cada tamanho **já pronto para enviar**
   (com a embalagem). Enquanto forem estimativas, o frete pode sair diferente do custo da etiqueta.
4. **Carteira:** conferir o saldo. Não precisa colocar dinheiro antes: sem saldo, o painel gera um
   Pix com o que falta na hora de pagar a etiqueta.

## 6. Pedido de verdade, do começo ao fim

Fazer uma compra barata no site, com o endereço de alguém da equipe:

1. A loja cota o frete com as transportadoras reais.
2. No painel, em **Pedidos**: Gerar etiqueta → Pagar → Imprimir.
3. Postar o pacote. Em até 30 minutos o pedido vira "Enviado" sozinho e o cliente recebe o e-mail
   com o rastreio.
4. Na **Minha conta** do cliente aparecem as etapas e o botão "Acompanhar entrega".
5. Quando a transportadora entregar, o pedido vira "Entregue" sozinho.

Se algo travar, a tela mostra o motivo que o Melhor Envio deu (CPF do cliente, telefone, saldo...).

## Depois de ligar

- Apagar o `ME_CEP_ORIGEM` do servidor não é preciso: ele só vale enquanto a tela Envios estiver vazia.
- As etiquetas de teste do sandbox não passam para a conta do Gerson. Pedidos de teste do site
  (#1001 a #1004) só se apagam com o ok do Edu.
