# Benneh — site, loja, clube de assinatura e admin

**Data:** 16/10/2026 · **Responsável:** Wexley (cliente dele) · **Status:** aguardando revisão

## 1. Objetivo

Criar do zero a marca e a loja online do **Benneh**, uma torrefação de curadoria
que escolhe grãos de pequenos produtores e torra. O catálogo tem **4 ou 5 cafés**.
O site precisa:

- vender **avulso** (o cliente paga no site e recebe em casa);
- vender **assinatura mensal** (receita recorrente, que é o carro-chefe do negócio);
- dar ao dono um **admin completo** para tocar a operação sem programador.

**Sucesso na v1:** uma pessoa de qualquer lugar do Brasil descobre o café, compra
ou assina pelo celular, paga com Pix ou cartão e recebe o pacote. O dono vê o
pedido, torra, despacha e informa o rastreio, tudo pelo painel.

### O que foi dito × o que é suposição

| Decidido pelo Wexley | Suposição nossa (confirmar) |
|---|---|
| Nome Benneh, curadoria de pequenos produtores | Pacote padrão de 250 g |
| Loja avulsa + assinatura mensal | Opção grão ou moído (e tipo de moagem) |
| Planos "Surpresa do mês" e "Meu café de sempre", 1 ou 2 pacotes | Pix não pago expira em 30 min |
| Identidade criada por nós, estilo **B · Terroso e acolhedor** | Compra avulsa sem conta obrigatória |
| Entrega Brasil todo, frete por CEP, **grátis acima de R$ 150** | Melhor Envio para calcular o frete |
| Pagamento pelo Mercado Pago | |
| Contato: (11) 12345-6789 (**provisório**) | |

**Pendências do cliente:** CNPJ (necessário para a conta do Mercado Pago e a nota
fiscal), telefone definitivo, domínio, nomes e dados reais dos cafés e produtores, e preços.

## 2. Ferramentas

Mesmo jeito da Movimente-se, com **contas novas e separadas** (nada do Ranketes
nem da Movimente-se):

- **Next.js** (App Router, TypeScript, Tailwind): o site e o admin num projeto só.
- **Supabase**: banco de dados, login (cliente e admin) e armazenamento das fotos.
  RLS ligado em todas as tabelas.
- **Vercel**: hospedagem.
- **Mercado Pago**: Checkout (Pix e cartão) para o avulso e Assinaturas
  (preapproval, cartão) para o clube. O aviso de pagamento chega por webhook.
- **Melhor Envio**: cotação de frete por CEP.
- **E-mail transacional**: um provedor de e-mail (Resend ou equivalente, decidido no plano).

Pasta: `Projetos/benneh-cafe`, com git próprio.

## 3. Site público

1. **Início**: foto principal com a frase "do produtor para a sua xícara", cafés em
   destaque, "Como funciona o clube", faixa "Conheça quem planta", depoimentos e
   botão do WhatsApp fixo.
2. **Nossos cafés**: grade com filtro por perfil de sabor (frutado · doce · intenso).
3. **Página do café**: fotos, notas de sabor, produtor e fazenda, região, altitude,
   torra, grão ou moído (com a moagem), botões **Comprar** e **Assinar este café**.
   Esgotado: some o comprar e aparece "Avise-me quando voltar".
4. **Quiz "Qual café é a sua cara?"**: 4 ou 5 perguntas que indicam um café e
   oferecem a assinatura. As regras do quiz ficam no código na v1.
5. **Clube Benneh**: os dois planos, 1 ou 2 pacotes, frete, como pausar e cancelar.
6. **Nossa história**: a curadoria e os produtores.
7. **Carrinho e checkout**: frete por CEP, barra "faltam R$ X para o frete grátis",
   cupom, Pix ou cartão. **Compra avulsa sem conta** (nome, e-mail, CPF, endereço).
8. **Minha conta**: pedidos com rastreio; assinatura com trocar café, trocar a
   quantidade, pausar o próximo mês, cancelar e atualizar o cartão. A conta é
   obrigatória só para assinar.
9. **Páginas legais**: trocas e devoluções, privacidade (LGPD) e contato.

## 4. Admin (`/admin`)

Login separado, só para usuários marcados como admin. Na v1 há um papel só (dono).

1. **Início**: vendas do mês, assinantes ativos, pedidos aguardando, alertas
   (estoque baixo, cobranças nos próximos 3 dias, cartões recusados).
2. **Pedidos**: lista por situação **Pago → Torrando → Enviado → Entregue**
   (e Cancelado). Ao informar o rastreio e marcar "Enviado", o cliente recebe e-mail.
   **Lista de torra do dia**: soma de pacotes por café × grão ou moído.
3. **Assinantes**: plano, quantidade, café, próxima cobrança e envio, situação
   (ativa · pausada · pagamento pendente · cancelada). Ações de pausar e cancelar.
4. **Café surpresa do mês**: escolhe o café do mês. As cobranças do plano surpresa
   daquele mês geram pedidos com esse café.
5. **Cafés**: cadastrar, editar, pausar (sem apagar), fotos, preço, estoque e todos
   os campos da página do café.
6. **Clientes**: lista, histórico e total gasto.
7. **Cupons**: porcentagem ou valor fixo, validade, limite de uso e uso por cliente.
8. **Site**: foto e frase do início, depoimentos, produtores e faixa de aviso.

## 5. Dados (visão geral)

`cafes` · `produtores` · `clientes` (perfil ligado ao login) · `enderecos` ·
`pedidos` + `pedido_itens` · `assinaturas` · `assinatura_cobrancas` ·
`cafe_do_mes` · `cupons` + `cupom_usos` · `conteudo_site` · `avise_me` ·
`admins`. Os campos detalhados ficam no plano de implementação.

Regras:
- **Preço e frete são sempre recalculados no servidor.** O valor enviado pelo
  navegador nunca é confiado.
- **O estoque baixa quando o pagamento é confirmado** (webhook) e não ao entrar no carrinho.
- O webhook do Mercado Pago é **idempotente**: o mesmo aviso repetido não duplica
  o pedido nem baixa o estoque duas vezes. A assinatura do webhook é verificada.
- Chaves secretas (service role do Supabase, token do Mercado Pago e do Melhor Envio)
  ficam só no servidor (variáveis da Vercel), nunca no navegador.

## 6. Fluxos

**Avulso:** carrinho → CEP → cotação do Melhor Envio (grátis se o subtotal for maior ou igual a R$ 150
após o cupom) → pedido "aguardando pagamento" → Mercado Pago → webhook aprovado → "Pago",
estoque baixa e e-mail. Pix não pago em 30 min → "Cancelado".

**Assinatura:** conta → plano + quantidade (+ café no "de sempre") + endereço →
cartão no Mercado Pago (preapproval mensal) → cada cobrança aprovada gera um pedido
"Pago" no admin. A cobrança recusada fica com as novas tentativas do Mercado Pago:
a assinatura vai para "pagamento pendente" e o cliente recebe e-mail para trocar o
cartão. O frete da assinatura entra no valor do plano (o valor final é definido com
o cliente; a regra dos R$ 150 vale para o avulso).

**Erros visíveis:** toda falha mostra o motivo em português (cartão recusado pelo
banco, CEP inválido, cupom vencido…), nunca só "tente de novo". Se o Melhor Envio
estiver fora do ar, entra uma tabela fixa de segurança por região.

**E-mails:** pedido confirmado · pedido enviado com rastreio · cobrança do clube
feita · cartão recusado · boas-vindas ao clube.

## 7. Identidade visual (criação)

Estilo **Terroso e acolhedor**: marrom café, kraft, verde-oliva e um dourado de
destaque. Uma serifada com personalidade para títulos e uma sem serifa legível para textos.
Entregas: logo (horizontal, compacto, ícone), paleta, tipografia, modelo de rótulo
do pacote, fotos de produto e de clima geradas com IA (trocáveis por fotos reais) e
um mini manual da marca.

## 8. Marketing embutido

SEO por página (títulos, descrições, dados estruturados de Produto), sitemap,
imagem de compartilhamento por café, pixel da Meta (eventos de visualização, carrinho
e compra), botão do WhatsApp e kit de lançamento (posts, stories e o cupom de
primeira compra).

## 9. Ordem de entrega

1. **Identidade + protótipo navegável** com dados de exemplo, para aprovar com o cliente.
2. **Loja avulsa**: catálogo, carrinho, frete, Pix e cartão, com o admin de cafés e pedidos.
3. **Clube de assinatura**: planos, cobrança mensal, café do mês e Minha conta.
4. **Admin completo**: início com números, clientes, cupons e edição do site.
5. **Lançamento**: domínio, compras reais de teste, kit de redes e publicação.

## 10. Testes

- Testes automáticos das regras de dinheiro: preço, frete grátis, cupom, estoque e
  idempotência do webhook.
- Antes de cada entrega, compras no **modo de teste do Mercado Pago**: Pix, cartão
  aprovado, cartão recusado, assinatura, frete grátis e cupom.
- Conferência no celular (é onde a maioria vai comprar).

## 11. Fora da v1 (fase 2)

Nota fiscal automática · etiqueta de envio pelo painel · e-mail marketing (carrinho
abandonado, aniversário, reativação) · blog e guias de preparo · múltiplos
usuários no admin com permissões · Pix recorrente na assinatura.
