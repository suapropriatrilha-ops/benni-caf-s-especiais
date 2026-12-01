-- =====================================================================
-- Benni Cafés · 07 · Harmonização começa em branco
--
-- A migration 06 trouxe sugestões de "Combina com" e "Dicas para apreciar"
-- escritas pelo Claude. O Edu pediu (01/12) para não usar rascunho: o campo
-- fica no painel, vazio, e o dono preenche. Com as listas vazias, a página
-- do café não mostra o bloco "Para apreciar".
-- Ninguém editou esses campos ainda (o painel no ar segue em modo apresentação).
-- =====================================================================
update public.cafes set harmonizacao = '{"combina": [], "dicas": []}'::jsonb;
