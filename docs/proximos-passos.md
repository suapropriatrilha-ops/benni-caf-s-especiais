# Próximos passos para abrir a loja (anotado em 03/12/2026)

O site e o painel estão prontos. Domínio no ar: https://bennicafe.com.br.
O que falta depende de contas reais. Retomar quando o Edu tiver o material.

## 1. Mercado Pago (bloqueia vender de verdade)
Congelado em 03/12: falta acesso ao painel do Mercado Pago do Gerson.
1. No painel MP › Webhooks › aba Modo de teste: URL
   `https://zzdwukfjpnrppuzfxafu.supabase.co/functions/v1/mp-webhook`, evento
   "Order (Mercado Pago)", copiar a assinatura para o secret `MP_WEBHOOK_SECRET`
   do Supabase e rodar "Simular notificação" (401 = assinatura errada).
2. Pix de teste fechando a tela: conferir se o pedido vira pago sozinho pelo webhook.
3. Produção: token de produção em `MP_ACCESS_TOKEN`, webhook na aba produção com
   a assinatura dela, Public Key de produção em `MP_PUBLICA` (`prototipo/dados.js`).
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
