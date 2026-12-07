# Próximos passos para abrir a loja (anotado em 03/12/2026)

O site e o painel estão prontos. Domínio no ar: https://bennicafe.com.br.
O que falta depende de contas reais. Retomar quando o Edu tiver o material.

## 1. Mercado Pago (bloqueia vender de verdade)
Modo de teste FECHADO em 07/12: webhook configurado (aba Modo de teste, evento
"Order (Mercado Pago)", URL `https://zzdwukfjpnrppuzfxafu.supabase.co/functions/v1/mp-webhook`),
"Simular notificação" ok e avisos chegando em `pagamentos_mp` em todo pedido. Pix de
teste com a tela fechada (#1007) virou pago 6 s depois de criado.
Lembrete: no teste, Pix só aprova com o nome do comprador começando por APRO; outro
nome fica aguardando até cancelar (35 min).
Painel: https://www.mercadopago.com.br/developers/panel/app › aplicação › Webhooks.

1. ~~Webhook no modo de teste~~ (feito 07/12).
2. ~~Pix de teste pago sem a tela aberta~~ (feito 07/12).
3. ~~Produção~~ (ligada 07/12): token de produção em `MP_ACCESS_TOKEN`, webhook na
   aba Produção com a assinatura dela em `MP_WEBHOOK_SECRET`, Public Key de produção
   em `MP_PUBLICA` (`prototipo/dados.js`). **A loja cobra de verdade a partir daqui.**
   Falta a prova: uma compra real pequena por Pix com a tela fechada, conferir se
   vira pago pelo webhook, depois estornar pelo painel do MP.
4. Financeiro: lançar a taxa do Mercado Pago de cada venda como saída automática
   (hoje só a etiqueta entra; sem a taxa o lucro fica um pouco inflado).

## 2. Melhor Envio na conta real
Hoje roda no sandbox com o token de teste do Edu. Roteiro completo:
`docs/melhor-envio-ligar-producao.md`. Precisa do Gerson:
- conta Melhor Envio criada e token de produção;
- CEP real de onde sai o café;
- peso e medidas reais das embalagens (tela Envios do painel).

## 3. Limpeza antes de abrir (só com ok do Edu)
- Apagar os pedidos de teste #1001 a #1004 e voltar o estoque.
- Tirar a barra "PROTÓTIPO · dados de exemplo".
- Passar ao Gerson a senha do painel para ele trocar.

## Opcional
- Resend (e-mails ao cliente): sem a chave `RESEND_API_KEY` os e-mails ficam na
  fila e nada sai. O Edu disse que não é prioridade.
- Supabase Pro: o plano grátis pausa o banco após 7 dias sem uso.
