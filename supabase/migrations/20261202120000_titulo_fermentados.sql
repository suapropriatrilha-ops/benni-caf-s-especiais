-- 02/12: o título da linha Fermentados na inicial passa de "Intenso e licoroso"
-- para "Fermentados", como já é nos Clássicos Brasileiros e nos Frutados.
-- Só troca se ainda estiver o texto de fábrica (não sobrescreve o que o dono escreveu).
update public.conteudo_site
   set dados = jsonb_set(dados, '{frasesLinha,fermentados,0}', to_jsonb('Fermentados'::text))
 where id = 1
   and dados #>> '{frasesLinha,fermentados,0}' = 'Intenso e licoroso';
