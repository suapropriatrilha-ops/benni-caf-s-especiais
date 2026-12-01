-- =====================================================================
-- Benni Cafés · 05 · Dados iniciais
-- Gerado a partir do protótipo (dadosPadrao em prototipo/index.html, 01/12/2026).
-- Entram só os dados REAIS do negócio: cafés, preços, produtor, textos e
-- contatos do site, planos, cupons em uso e posts do Instagram.
-- NÃO entram os clientes, pedidos, assinantes e lançamentos de exemplo.
--
-- ⚠️ Estoque começa em ZERO em todos os cafés (o do protótipo era inventado).
--    No primeiro dia o dono lança a torra em Estoque › Entrada; até lá o
--    site mostra os cafés como esgotados.
-- Os cupons entram com 0 usos e sem data para vencer.
-- =====================================================================

with d as (select $dados${
 "site": {
  "heroTitulo": "Como entender os sabores dos cafés <em>Benni</em>",
  "heroSub": "Nossos cafés são organizados em linhas sensoriais, identificadas por números.",
  "heroNota": "Cada numeração trabalha variações de intensidade e/ou de notas dentro do mesmo perfil de café.",
  "heroFoto": "/img/benni-kraft.jpg",
  "aviso": {
   "on": true,
   "texto": "Frete grátis acima de R$ 200 · Torra fresca toda segunda-feira"
  },
  "whatsapp": "(11) 96194-2708",
  "email": "contato@bennicafe.com.br",
  "instagram": "@bennicafe",
  "cnpj": "70.124.797/0001-14",
  "cidade": "",
  "depoimentos": [
   {
    "texto": "Nunca imaginei que café pudesse ter gosto de fruta. O Nº 4 virou o meu preferido.",
    "nome": "Camila R., São Paulo"
   },
   {
    "texto": "Comprei o kit degustação para provar as três linhas e descobri que o meu é o dos Frutados.",
    "nome": "Eduardo M., Belo Horizonte"
   },
   {
    "texto": "Chega rápido, cheiroso, e o pacote ainda conta a história de quem plantou. Dá vontade de presentear.",
    "nome": "Patrícia L., Curitiba"
   }
  ],
  "instagram_mostrar_no_site": true
 },
 "produtores": [
  {
   "id": "p1",
   "nome": "Família Servilieri",
   "fazenda": "Fazenda Servilieri",
   "cidade": "Serra do Itapeti · SP",
   "historia": "Café cultivado em sistema agroflorestal, à sombra da mata, a 750 m de altitude. Colheita no ponto certo e secagem natural, sem pressa.",
   "foto": null,
   "ordem": 1
  }
 ],
 "cafes": [
  {
   "id": "n1",
   "nome": "Nº 1 · Robusta Amazônico",
   "perfil": "classicos",
   "regiao": "Amazônia",
   "altitude": "",
   "variedade": "Robusta",
   "processo": "",
   "torra": "",
   "sca": null,
   "notas": [
    "Amadeirado",
    "Intenso",
    "Encorpado"
   ],
   "descricao": "100% robusta amazônico: intenso e encorpado, de sabor marcante, notas amadeiradas e finalização persistente. O tradicional cafezão brasileiro.",
   "unidade": null,
   "preco": 46.67,
   "precos": {
    "50": 12.22,
    "100": 22.22,
    "200": 37.78,
    "250": 46.67,
    "300": 55.56,
    "400": 74.44,
    "500": 93.33,
    "600": 112.22
   },
   "ficha": {
    "tipo": "Café 100% robusta",
    "subtitulo": "Intenso · Encorpado",
    "origens": [
     {
      "pct": "100% Robusta",
      "variedade": "Robusta Amazônico",
      "processo": "",
      "regiao": "Amazônia"
     }
    ]
   },
   "foto": "/img/produtos/benni-01.jpg",
   "cor": "#FFFFFF",
   "ativo": true,
   "destaque": true,
   "ordem": 1
  },
  {
   "id": "n2",
   "nome": "Nº 2 · Blend",
   "perfil": "classicos",
   "regiao": "MG e ES",
   "altitude": "",
   "variedade": "Catuaí Vermelho e Robusta",
   "processo": "Natural",
   "torra": "Média-alta",
   "sca": null,
   "notas": [
    "Cacau",
    "Amêndoas",
    "Especiarias",
    "Amadeirado"
   ],
   "descricao": "Blend de cafés especiais, equilibrado e encorpado: 75% arábica e 25% robusta, com notas de cacau, amêndoas, especiarias e um fundo amadeirado.",
   "unidade": null,
   "preco": 43.33,
   "precos": {
    "50": 11.11,
    "100": 21.11,
    "200": 35.56,
    "250": 43.33,
    "300": 52.22,
    "400": 68.89,
    "500": 86.67,
    "600": 104.44
   },
   "ficha": {
    "tipo": "Blend de cafés especiais",
    "subtitulo": "Equilibrado · Encorpado",
    "origens": [
     {
      "pct": "75% Arábica",
      "variedade": "Catuaí Vermelho",
      "processo": "Natural",
      "regiao": "São Sebastião do Paraíso · MG"
     },
     {
      "pct": "25% Robusta",
      "variedade": "Robusta",
      "processo": "Natural",
      "regiao": "São Domingos do Norte · ES"
     }
    ],
    "perfil": {
     "corpo": 57,
     "acidez": 11,
     "docura": 60,
     "intensidade": 66
    }
   },
   "foto": "/img/produtos/benni-02.jpg",
   "cor": "#FFFFFF",
   "ativo": true,
   "destaque": false,
   "ordem": 2
  },
  {
   "id": "n3",
   "nome": "Nº 3 · Arábica",
   "perfil": "classicos",
   "regiao": "São Sebastião do Paraíso · MG",
   "altitude": "",
   "variedade": "Catuaí Vermelho",
   "processo": "Natural",
   "torra": "Média",
   "sca": null,
   "notas": [
    "Caramelo",
    "Melão",
    "Avelã",
    "Baunilha"
   ],
   "descricao": "Suave e delicado: 100% arábica Catuaí Vermelho, processo natural, de São Sebastião do Paraíso (MG), com notas de caramelo, melão, avelã e baunilha.",
   "unidade": null,
   "preco": 46.67,
   "precos": {
    "50": 12.22,
    "100": 22.22,
    "200": 37.78,
    "250": 46.67,
    "300": 55.56,
    "400": 74.44,
    "500": 93.33,
    "600": 112.22
   },
   "ficha": {
    "tipo": "Café especial · 100% arábica",
    "subtitulo": "Suave e delicado",
    "origens": [
     {
      "pct": "100% Arábica",
      "variedade": "Catuaí Vermelho",
      "processo": "Natural",
      "regiao": "São Sebastião do Paraíso · MG"
     }
    ],
    "perfil": {
     "corpo": 35,
     "acidez": 28,
     "docura": 70,
     "intensidade": 29
    }
   },
   "foto": "/img/produtos/benni-03.jpg",
   "cor": "#FFFFFF",
   "ativo": true,
   "destaque": false,
   "ordem": 3
  },
  {
   "id": "n4",
   "nome": "Nº 4 · Frutas Amarelas",
   "perfil": "frutados",
   "regiao": "Piatã · Chapada Diamantina · BA",
   "altitude": "1.300 m",
   "variedade": "Catuaí Vermelho",
   "processo": "Cereja descascado",
   "torra": "Média",
   "sca": 86,
   "notas": [
    "Toranja",
    "Pêssego",
    "Rapadura"
   ],
   "descricao": "Acidez cítrica brilhante: 100% arábica Catuaí Vermelho, cereja descascado, de Piatã, na Chapada Diamantina (BA), a 1.300 m, com notas de toranja, pêssego e rapadura. 86 pontos.",
   "unidade": null,
   "preco": 53.33,
   "precos": {
    "50": 13.33,
    "100": 24.44,
    "200": 43.33,
    "250": 53.33,
    "300": 63.33,
    "400": 82.22,
    "500": 100,
    "600": 117.78
   },
   "ficha": {
    "tipo": "Café especial · 86 pontos",
    "subtitulo": "Acidez cítrica brilhante",
    "origens": [
     {
      "pct": "100% Arábica",
      "variedade": "Catuaí Vermelho",
      "processo": "Cereja descascado (CD)",
      "regiao": "Piatã · Chapada Diamantina · BA · 1.300 m"
     }
    ],
    "perfil": {
     "corpo": 47,
     "acidez": 39,
     "docura": 79,
     "intensidade": 46
    }
   },
   "foto": "/img/produtos/benni-04-fv.jpg",
   "cor": "#E07B2C",
   "ativo": true,
   "destaque": true,
   "ordem": 4
  },
  {
   "id": "n5",
   "nome": "Nº 5 · Frutas Vermelhas",
   "perfil": "frutados",
   "regiao": "Piatã · Chapada Diamantina · BA",
   "altitude": "1.300 m",
   "variedade": "Catuaí Vermelho",
   "processo": "Natural",
   "torra": "Média",
   "sca": 85,
   "notas": [
    "Morango",
    "Cereja",
    "Cacau",
    "Castanhas"
   ],
   "descricao": "Acidez cítrica brilhante: 100% arábica Catuaí Vermelho, processo natural, de Piatã, na Chapada Diamantina (BA), a 1.300 m, com notas de morango, cereja, cacau e castanhas. 85 pontos.",
   "unidade": null,
   "preco": 53.33,
   "precos": {
    "50": 13.33,
    "100": 24.44,
    "200": 43.33,
    "250": 53.33,
    "300": 63.33,
    "400": 82.22,
    "500": 100,
    "600": 117.78
   },
   "ficha": {
    "tipo": "Café especial · 85 pontos",
    "subtitulo": "Acidez cítrica brilhante",
    "origens": [
     {
      "pct": "100% Arábica",
      "variedade": "Catuaí Vermelho",
      "processo": "Natural",
      "regiao": "Piatã · Chapada Diamantina · BA · 1.300 m"
     }
    ],
    "perfil": {
     "corpo": 60,
     "acidez": 34,
     "docura": 79,
     "intensidade": 44
    }
   },
   "foto": "/img/produtos/benni-05-fv.jpg",
   "cor": "#E07B2C",
   "ativo": true,
   "destaque": false,
   "ordem": 5
  },
  {
   "id": "n6",
   "nome": "Nº 6 · Perfil em desenvolvimento",
   "perfil": "frutados",
   "regiao": "",
   "altitude": "",
   "variedade": "",
   "processo": "",
   "torra": "",
   "sca": null,
   "notas": [
    "Em desenvolvimento"
   ],
   "descricao": "Estamos em busca de um novo perfil sensorial para completar a linha Frutados. Deixe seu e-mail e avisamos quando ele chegar.",
   "unidade": null,
   "preco": 53.33,
   "precos": {
    "50": 13.33,
    "100": 24.44,
    "200": 43.33,
    "250": 53.33,
    "300": 63.33,
    "400": 82.22,
    "500": 100,
    "600": 117.78
   },
   "ficha": null,
   "foto": "/img/produtos/benni-06.jpg",
   "cor": "#E07B2C",
   "ativo": true,
   "destaque": false,
   "ordem": 6
  },
  {
   "id": "n7",
   "nome": "Nº 7 · Fermentação Anaeróbica",
   "perfil": "fermentados",
   "regiao": "Santana da Vargem · MG",
   "altitude": "950 m",
   "variedade": "Rubi e Catuaí Vermelho",
   "processo": "Natural com fermentação anaeróbica",
   "torra": "Média",
   "sca": 88,
   "notas": [
    "Cacau",
    "Frutas brancas"
   ],
   "descricao": "Intenso e licoroso: 100% arábica das variedades Rubi e Catuaí Vermelho, natural com fermentação anaeróbica, com notas de cacau e frutas brancas. 88 pontos.",
   "unidade": null,
   "preco": 58.89,
   "precos": {
    "50": 15.56,
    "100": 26.67,
    "200": 47.78,
    "250": 58.89,
    "300": 70,
    "400": 91.11,
    "500": 110,
    "600": 130
   },
   "ficha": {
    "tipo": "Café especial · 88 pontos",
    "subtitulo": "Intenso e licoroso",
    "origens": [
     {
      "pct": "100% Arábica",
      "variedade": "Rubi e Catuaí Vermelho",
      "processo": "Natural com fermentação anaeróbica",
      "regiao": "Santana da Vargem · MG · 950 m"
     }
    ],
    "perfil": {
     "corpo": 69,
     "acidez": 40,
     "docura": 68,
     "intensidade": 81
    }
   },
   "foto": "/img/produtos/benni-07-fv.jpg",
   "cor": "#6E9E2F",
   "ativo": true,
   "destaque": true,
   "ordem": 7
  },
  {
   "id": "n8",
   "nome": "Nº 8 · Perfil em desenvolvimento",
   "perfil": "fermentados",
   "regiao": "",
   "altitude": "",
   "variedade": "",
   "processo": "",
   "torra": "",
   "sca": null,
   "notas": [
    "Em desenvolvimento"
   ],
   "descricao": "Estamos em busca de um novo perfil sensorial para completar a linha Fermentados. Deixe seu e-mail e avisamos quando ele chegar.",
   "unidade": null,
   "preco": 58.89,
   "precos": {
    "50": 15.56,
    "100": 26.67,
    "200": 47.78,
    "250": 58.89,
    "300": 70,
    "400": 91.11,
    "500": 110,
    "600": 130
   },
   "ficha": null,
   "foto": "/img/produtos/benni-08.jpg",
   "cor": "#6E9E2F",
   "ativo": true,
   "destaque": false,
   "ordem": 8
  },
  {
   "id": "n9",
   "nome": "Nº 9 · Perfil em desenvolvimento",
   "perfil": "fermentados",
   "regiao": "",
   "altitude": "",
   "variedade": "",
   "processo": "",
   "torra": "",
   "sca": null,
   "notas": [
    "Em desenvolvimento"
   ],
   "descricao": "Estamos em busca de um novo perfil sensorial para completar a linha Fermentados. Deixe seu e-mail e avisamos quando ele chegar.",
   "unidade": null,
   "preco": 58.89,
   "precos": {
    "50": 15.56,
    "100": 26.67,
    "200": 47.78,
    "250": 58.89,
    "300": 70,
    "400": 91.11,
    "500": 110,
    "600": 130
   },
   "ficha": null,
   "foto": "/img/produtos/benni-09.jpg",
   "cor": "#6E9E2F",
   "ativo": true,
   "destaque": false,
   "ordem": 9
  },
  {
   "id": "kit-drip",
   "nome": "Kit degustação · Drip Coffee",
   "perfil": "kit",
   "regiao": "",
   "altitude": "",
   "variedade": "",
   "processo": "",
   "torra": "",
   "sca": null,
   "notas": [
    "9 sachês",
    "3 de cada linha",
    "3 linhas"
   ],
   "descricao": "3 sachês de cada linha: Clássicos, Frutados e Fermentados, 9 sachês de 10 g no total. Os cafés de cada linha variam conforme a torra da semana. Para provar as três linhas e descobrir a sua preferida. É só abrir o sachê, apoiar na xícara e despejar a água. Imagem ilustrativa.",
   "unidade": "9 sachês de drip coffee",
   "preco": 55,
   "precos": null,
   "ficha": null,
   "foto": "/img/produtos/benni-kit-drip-fv.jpg",
   "cor": "#C9A46A",
   "ativo": true,
   "destaque": true,
   "ordem": 10
  },
  {
   "id": "drip",
   "nome": "Drip Coffee Benni",
   "perfil": "drip",
   "regiao": "",
   "altitude": "",
   "variedade": "",
   "processo": "",
   "torra": "",
   "sca": null,
   "notas": [
    "Dose individual",
    "Qualquer sabor",
    "10 g"
   ],
   "descricao": "Seu café especial em dose individual. Prático, intenso e com todo o caráter de cada perfil sensorial. Escolha o sabor: qualquer café da linha, o mesmo preço. É só abrir o sachê, apoiar na xícara e despejar a água.",
   "unidade": "sachê de 10 g",
   "preco": 6.11,
   "precos": null,
   "ficha": null,
   "foto": "/img/benni-drips.jpg",
   "cor": "#C9A46A",
   "ativo": true,
   "destaque": false,
   "ordem": 11
  }
 ],
 "planos": [
  {
   "id": "surpresa",
   "nome": "Surpresa do mês",
   "descricao": "Todo mês um café diferente, escolhido pela nossa curadoria. Para quem gosta de descobrir.",
   "precos": {
    "1": 69.9,
    "2": 129.9
   }
  },
  {
   "id": "sempre",
   "nome": "Meu café de sempre",
   "descricao": "Você escolhe o seu café preferido e ele chega todo mês, sem precisar lembrar de pedir.",
   "precos": {
    "1": 74.9,
    "2": 139.9
   }
  }
 ],
 "posts": [
  {
   "img": "/img/benni-kraft.jpg",
   "legenda": "A linha completa, pronta para sair. Qual é o seu número?",
   "cafe_id": null,
   "no_site": true,
   "ordem": 1,
   "dias": 2
  },
  {
   "img": "/img/benni-drips.jpg",
   "legenda": "Os pacotes e os drip coffee, lado a lado.",
   "cafe_id": null,
   "no_site": true,
   "ordem": 2,
   "dias": 6
  },
  {
   "img": "/img/historia-n7.jpg",
   "legenda": "Nº 7 · Fermentados. Intenso e licoroso.",
   "cafe_id": "n7",
   "no_site": true,
   "ordem": 3,
   "dias": 11
  },
  {
   "img": "/img/produtos/benni-kit-drip-fv.jpg",
   "legenda": "Kit degustação: 3 sachês de cada linha, 9 no total.",
   "cafe_id": "kit-drip",
   "no_site": true,
   "ordem": 4,
   "dias": 17
  }
 ],
 "cupons": [
  {
   "codigo": "BEMVINDO10",
   "tipo": "%",
   "valor": 10,
   "limite": 200,
   "primeira": true,
   "embalagem": false
  },
  {
   "codigo": "AMIGO5",
   "tipo": "%",
   "valor": 5,
   "limite": 300,
   "primeira": false,
   "embalagem": true
  }
 ],
 "cafe_do_mes": "n4"
}$dados$::jsonb as j)
, s as (
  insert into public.conteudo_site (id, dados, frete_gratis)
  select 1, j->'site', 200 from d
  on conflict (id) do nothing
  returning 1
)
, p as (
  insert into public.produtores (id, nome, fazenda, cidade, historia, foto, ordem)
  select x->>'id', x->>'nome', coalesce(x->>'fazenda', ''), coalesce(x->>'cidade', ''),
         coalesce(x->>'historia', ''), x->>'foto', (x->>'ordem')::int
    from d, jsonb_array_elements(j->'produtores') x
  on conflict (id) do nothing
  returning 1
)
, pl as (
  insert into public.planos (id, nome, descricao, precos)
  select x->>'id', x->>'nome', coalesce(x->>'descricao', ''), x->'precos'
    from d, jsonb_array_elements(j->'planos') x
  on conflict (id) do nothing
  returning 1
)
, cu as (
  insert into public.cupons (codigo, tipo, valor, limite, primeira, embalagem)
  select x->>'codigo', x->>'tipo', (x->>'valor')::numeric, (x->>'limite')::int,
         (x->>'primeira')::boolean, (x->>'embalagem')::boolean
    from d, jsonb_array_elements(j->'cupons') x
  on conflict (codigo) do nothing
  returning 1
)
insert into public.cafes (id, nome, perfil, regiao, altitude, variedade, processo, torra, sca,
                          notas, descricao, unidade, preco, precos, ficha, foto, cor, ativo, destaque, ordem)
select x->>'id', x->>'nome', x->>'perfil', x->>'regiao', x->>'altitude', x->>'variedade',
       x->>'processo', x->>'torra', (x->>'sca')::smallint,
       array(select jsonb_array_elements_text(x->'notas')),
       x->>'descricao', x->>'unidade', (x->>'preco')::numeric,
       nullif(x->'precos', 'null'::jsonb), nullif(x->'ficha', 'null'::jsonb),
       x->>'foto', x->>'cor', (x->>'ativo')::boolean, (x->>'destaque')::boolean, (x->>'ordem')::int
  from d, jsonb_array_elements(j->'cafes') x
on conflict (id) do nothing;

-- Depende dos cafés já gravados (chave estrangeira), por isso fica separado.
with d as (select $dados${"posts":[{"img":"/img/benni-kraft.jpg","legenda":"A linha completa, pronta para sair. Qual é o seu número?","cafe_id":null,"no_site":true,"ordem":1,"dias":2},{"img":"/img/benni-drips.jpg","legenda":"Os pacotes e os drip coffee, lado a lado.","cafe_id":null,"no_site":true,"ordem":2,"dias":6},{"img":"/img/historia-n7.jpg","legenda":"Nº 7 · Fermentados. Intenso e licoroso.","cafe_id":"n7","no_site":true,"ordem":3,"dias":11},{"img":"/img/produtos/benni-kit-drip-fv.jpg","legenda":"Kit degustação: 3 sachês de cada linha, 9 no total.","cafe_id":"kit-drip","no_site":true,"ordem":4,"dias":17}],"cafe_do_mes":"n4"}$dados$::jsonb as j)
, m as (
  insert into public.cafe_do_mes (mes, cafe_id)
  select date_trunc('month', current_date)::date, j->>'cafe_do_mes' from d
  on conflict (mes) do nothing
  returning 1
)
insert into public.instagram_posts (img, legenda, cafe_id, no_site, data, ordem)
select x->>'img', x->>'legenda', x->>'cafe_id', (x->>'no_site')::boolean,
       current_date - (x->>'dias')::int, (x->>'ordem')::int
  from d, jsonb_array_elements(j->'posts') x;
