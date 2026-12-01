-- =====================================================================
-- Benni Cafés · 06 · Moagem no lugar de torra, e o produto inteiro editável
--
-- 1) O café já sai da torra pronto (a torra é regular, não por pedido).
--    No pedido ele é moído (ou só separado, se for em grão). A situação
--    "torrando" vira "moendo" (pedido do Edu, 01/12).
-- 2) Cada café ganha o que o site mostra e antes estava escrito no código:
--    apresentacao (coluna de perfil do card da inicial), harmonizacao
--    ("Combina com" e "Dicas para apreciar") e etiqueta (conteúdo, validade
--    e a última data de torra usada). As barras de perfil já estavam em ficha.
-- 3) Os títulos da inicial e as frases dos botões das linhas passam para
--    conteudo_site.dados, editáveis no painel (Site).
-- =====================================================================

-- 1) situação do pedido ------------------------------------------------
alter table public.pedidos drop constraint if exists pedidos_status_check;
update public.pedidos set status = 'moendo' where status = 'torrando';
alter table public.pedidos add constraint pedidos_status_check
  check (status in ('aguardando', 'pago', 'moendo', 'enviado', 'entregue', 'cancelado'));

create or replace function public.mudar_status_pedido(p_id bigint, p_status text, p_rastreio text default null)
returns public.pedidos
language plpgsql
set search_path = ''
as $$
declare
  v_ped  public.pedidos;
  v_ras  text;
begin
  perform privado.exige_admin();

  if p_status not in ('aguardando', 'pago', 'moendo', 'enviado', 'entregue', 'cancelado') then
    raise exception 'Situação desconhecida: %.', p_status using errcode = 'P0001';
  end if;

  select * into v_ped from public.pedidos where id = p_id for update;
  if not found then
    raise exception 'Não encontramos o pedido #%.', p_id using errcode = 'P0002';
  end if;

  v_ras := upper(trim(coalesce(nullif(trim(p_rastreio), ''), v_ped.rastreio)));
  if p_status = 'enviado' and v_ras = '' then
    raise exception 'Informe o código de rastreio antes de marcar como enviado.' using errcode = 'P0001';
  end if;

  if p_status = 'cancelado' then
    insert into public.estoque_movimentos (cafe_id, qtd, motivo, ref, pedido_id)
    select m.cafe_id, -sum(m.qtd)::int, 'Pedido cancelado', '#' || p_id, p_id
      from public.estoque_movimentos m
     where m.pedido_id = p_id
     group by m.cafe_id
    having sum(m.qtd) < 0;

  elsif p_status in ('pago', 'moendo', 'enviado', 'entregue') and v_ped.origem <> 'embalagem' then
    insert into public.estoque_movimentos (cafe_id, qtd, motivo, ref, pedido_id)
    select i.cafe_id,
           -(i.qtd + coalesce(m.saldo, 0))::int,
           case when v_ped.origem = 'clube' then 'Clube' else 'Venda no site' end,
           '#' || p_id, p_id
      from (select cafe_id, sum(qtd) as qtd from public.pedido_itens where pedido_id = p_id group by cafe_id) i
      left join (select cafe_id, sum(qtd) as saldo from public.estoque_movimentos where pedido_id = p_id group by cafe_id) m
        on m.cafe_id = i.cafe_id
     where i.qtd + coalesce(m.saldo, 0) > 0;
  end if;

  update public.pedidos
     set status   = p_status,
         rastreio = v_ras,
         pago_em  = case when p_status in ('pago', 'moendo', 'enviado', 'entregue') then coalesce(pago_em, now()) else pago_em end
   where id = p_id
  returning * into v_ped;

  return v_ped;
end;
$$;
-- create or replace mantém as permissões, mas reafirma (revogar de PUBLIC, não só de anon)
revoke execute on function public.mudar_status_pedido(bigint, text, text) from public, anon;
grant  execute on function public.mudar_status_pedido(bigint, text, text) to authenticated;

-- 2) conteúdo do produto -------------------------------------------------
alter table public.cafes
  add column apresentacao jsonb,
  add column harmonizacao jsonb,
  add column etiqueta     jsonb;
alter table public.cafes
  add constraint cafes_apresentacao_objeto check (apresentacao is null or jsonb_typeof(apresentacao) = 'object'),
  add constraint cafes_harmonizacao_objeto check (harmonizacao is null or jsonb_typeof(harmonizacao) = 'object'),
  add constraint cafes_etiqueta_objeto     check (etiqueta     is null or jsonb_typeof(etiqueta)     = 'object');
comment on column public.cafes.apresentacao is 'Coluna de perfil do card da página inicial: faixa, comp, tag, desc, itens[], frase.';
comment on column public.cafes.harmonizacao is 'Página do café: combina[] (o que combina) e dicas[] (dicas para apreciar).';
comment on column public.cafes.etiqueta     is 'Etiqueta impressa: conteudo (vazio = automático), validade, torradoEm, peso.';

-- dados de partida (tirados do protótipo; harmonização são sugestões para o dono revisar)
update public.cafes set apresentacao = $j${"faixa":"Robusta Amazônico","comp":"100% Robusta Amazônico","tag":"Mais intenso","desc":"Um café de personalidade marcante, com até o dobro de cafeína em relação ao arábica.","itens":["Corpo muito intenso e encorpado.","Notas de especiarias, frutas bem maduras e ameixa seca.","Toques amadeirados.","Baixa acidez."]}$j$::jsonb, harmonizacao = $j${"combina":["Pão na chapa com manteiga","Bolo de fubá","Queijo minas curado","Chocolate meio amargo"],"dicas":["Vai muito bem no espresso, na moka ou num coado mais forte.","Com leite, vira um café com leite encorpado que não some na xícara.","Use água a 90 ou 92 °C para não amargar."]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'n1';
update public.cafes set apresentacao = $j${"faixa":"Blend Especial","comp":"25% Robusta Amazônico + 75% Arábica Catuaí Vermelho","tag":"Intenso e equilibrado","desc":"Um blend encorpado e naturalmente doce, que combina a intensidade do Robusta Amazônico com a delicadeza e a complexidade do arábica.","itens":["Corpo encorpado e textura agradável.","Doçura presente.","Acidez um pouco mais perceptível.","Notas de chocolate, amêndoas e especiarias."]}$j$::jsonb, harmonizacao = $j${"combina":["Pão de queijo","Bolo de chocolate","Cookies com castanhas","Doce de leite"],"dicas":["Versátil: vai bem no coado, no espresso e na prensa francesa.","Para começar no coado: 10 g de café para 150 ml de água.","Prove puro antes de adoçar: o blend já tem doçura natural."]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'n2';
update public.cafes set apresentacao = $j${"faixa":"Catuaí Amarelo","comp":"100% Arábica · Catuaí Amarelo","tag":"Mais doce e suave","desc":"Um café de doçura marcante, com perfil acolhedor e agradável, ideal para quem aprecia sabores mais suaves.","itens":["Doçura muito pronunciada.","Notas de caramelo e chocolate.","Corpo agradável e equilibrado.","Finalização doce e persistente."]}$j$::jsonb, harmonizacao = $j${"combina":["Pudim de leite","Bolo de laranja","Biscoito amanteigado","Melão e pera"],"dicas":["Brilha no coado de filtro de papel ou de pano.","Água a 92 °C, sem ferver, para preservar a doçura.","Experimente sem açúcar: as notas de caramelo aparecem sozinhas."]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'n3';
update public.cafes set apresentacao = $j${"faixa":"Frutas Amarelas","desc":"Um café vibrante, com notas de frutas amarelas, acidez agradável e doçura equilibrada.","itens":["Notas de pêssego, toranja e manga.","Acidez mais presente e refrescante.","Doçura natural.","Corpo leve a médio."]}$j$::jsonb, harmonizacao = $j${"combina":["Torta de limão","Frutas amarelas frescas","Iogurte com granola","Bolo de milho"],"dicas":["Prefira métodos de filtro (V60, Chemex, Kalita) para destacar a acidez.","Deixe esfriar um pouco: as frutas ficam mais claras perto dos 60 °C.","Fica excelente gelado, coado direto sobre o gelo."]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'n4';
update public.cafes set apresentacao = $j${"faixa":"Frutas Vermelhas","desc":"Um café expressivo, com notas de frutas vermelhas, acidez viva e doçura marcante.","itens":["Notas de frutas vermelhas (cereja, morango, framboesa).","Acidez presente e suculenta.","Doçura natural e equilibrada.","Corpo médio e textura agradável."]}$j$::jsonb, harmonizacao = $j${"combina":["Cheesecake de frutas vermelhas","Brownie","Chocolate ao leite","Morangos frescos"],"dicas":["Coado em V60 ou Hario realça as frutas vermelhas.","Moagem média-fina e cerca de 3 minutos de extração são um bom começo.","Na prensa francesa, o corpo fica mais redondo."]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'n5';
update public.cafes set apresentacao = $j${"faixa":"Frutado em estudo","desc":"Um novo perfil frutado da BENNI, em fase de seleção e testes, buscando notas diferenciadas e uma experiência única.","itens":["Perfil em estudo.","Notas frutadas a serem definidas.","Acidez e doçura em avaliação.","Em breve, mais informações."]}$j$::jsonb, harmonizacao = $j${"combina":[],"dicas":[]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'n6';
update public.cafes set apresentacao = $j${"faixa":"Fermentação anaeróbica","comp":"100% Arábica Rubi e Catuaí Vermelho","tag":"Intenso e licoroso","desc":"Notas de cacau e frutas brancas, com sabor intenso, corpo licoroso e grande complexidade sensorial.","itens":[],"frase":"Intensidade e complexidade a cada gole."}$j$::jsonb, harmonizacao = $j${"combina":["Chocolate 70%","Queijos curados","Frutas secas e castanhas","Sobremesas com especiarias"],"dicas":["Tome puro, em xícara pequena e aos poucos: é um café de degustação.","Métodos de filtro mostram melhor as notas licorosas.","Bom para fechar um jantar, no lugar da sobremesa."]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'n7';
update public.cafes set apresentacao = $j${"faixa":"Em desenvolvimento","comp":"","tag":"Uma nova descoberta","desc":"Estamos estudando novos processos de fermentação para criar uma nova experiência sensorial nesta linha.","itens":[],"frase":"Novos sabores estão por vir."}$j$::jsonb, harmonizacao = $j${"combina":[],"dicas":[]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'n8';
update public.cafes set apresentacao = $j${"faixa":"Em desenvolvimento","comp":"","tag":"Uma nova descoberta","desc":"Estamos estudando novos cafés e processos de fermentação em busca de uma nova experiência sensorial para esta linha.","itens":[],"frase":"Novos sabores estão por vir."}$j$::jsonb, harmonizacao = $j${"combina":[],"dicas":[]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'n9';
update public.cafes set apresentacao = null, harmonizacao = $j${"combina":[],"dicas":["Abra o sachê, prenda as abas na borda da xícara e despeje a água aos poucos, em 3 vezes.","Use de 150 a 180 ml de água a cerca de 92 °C (sem ferver).","Prove um de cada linha em dias diferentes para descobrir o seu preferido."]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'kit-drip';
update public.cafes set apresentacao = null, harmonizacao = $j${"combina":[],"dicas":["Abra o sachê, prenda as abas na borda da xícara e despeje a água aos poucos, em 3 vezes.","Use de 150 a 180 ml de água a cerca de 92 °C (sem ferver)."]}$j$::jsonb, etiqueta = $j${"conteudo":"","validade":"6 meses após a data de torra"}$j$::jsonb where id = 'drip';

-- 3) títulos da inicial, frases das linhas e faixa de aviso -------------
update public.conteudo_site
   set dados = dados || jsonb_build_object('titulos', $j$["Um sabor para cada momento. Um tamanho para cada xícara.","Muitos sabores para provar. Do sachê ao pacote grande.","Um sabor para cada momento, um tamanho para cada rotina.","Muitos sabores, muitos tamanhos. O café do seu jeito.","Escolha o sabor, ajuste o tamanho. Um café do seu jeito.","Peça pouco para provar ou muito para não faltar.","Muitos sabores, e o tamanho do pedido quem decide é você.","Escolha o sabor. O tamanho do pedido fica por sua conta."]$j$::jsonb, 'frasesLinha', $j${"classicos":["Clássicos Brasileiros","Robusta, blend ou arábica, de todo dia"],"frutados":["Frutados","Vivo, fresco, que acorda"],"fermentados":["Intenso e licoroso","Complexo, para tomar com calma"]}$j$::jsonb)
 where id = 1;
-- a torra não é toda segunda: só troca o texto se ainda for o de fábrica
update public.conteudo_site
   set dados = jsonb_set(dados, '{aviso,texto}', to_jsonb('Frete grátis acima de R$ 200 · Torra fresca toda semana'::text))
 where id = 1 and dados #>> '{aviso,texto}' = 'Frete grátis acima de R$ 200 · Torra fresca toda segunda-feira';
