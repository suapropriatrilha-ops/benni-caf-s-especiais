/* Dados reais da loja (banco, 07/12/2026), copiados para as propostas de página inicial.
   Só leitura: nada aqui conversa com o banco. Nº 6, 8 e 9 estão em desenvolvimento. */
const LOJA = 'https://bennicafe.com.br/';
const LINHAS = {
  classicos:   { nome: 'Clássicos Brasileiros', curto: 'Clássicos',   frase: 'Robusta, blend ou arábica, de todo dia', numeros: [1, 2, 3], cor: '#F6F3EC', tinta: '#1D1A16' },
  frutados:    { nome: 'Frutados',              curto: 'Frutados',    frase: 'Vivo, fresco, que acorda',               numeros: [4, 5, 6], cor: '#F5862A', tinta: '#2A1708' },
  fermentados: { nome: 'Fermentados',           curto: 'Fermentados', frase: 'Complexo, para tomar com calma',         numeros: [7, 8, 9], cor: '#8FD05F', tinta: '#15240C' },
};
const PRECOS = {
  a: { 50: 12.22, 100: 22.22, 200: 37.78, 250: 46.67, 300: 55.56, 400: 74.44, 500: 93.33, 600: 112.22 },
  b: { 50: 11.11, 100: 21.11, 200: 35.56, 250: 43.33, 300: 52.22, 400: 68.89, 500: 86.67, 600: 104.44 },
  f: { 50: 13.33, 100: 24.44, 200: 43.33, 250: 53.33, 300: 63.33, 400: 82.22, 500: 100, 600: 117.78 },
  m: { 50: 15.56, 100: 26.67, 200: 47.78, 250: 58.89, 300: 70, 400: 91.11, 500: 110, 600: 130 },
};
const CAFES = [
  { id: 'n1', n: 1, linha: 'classicos', nome: 'Robusta Amazônico', sub: 'Intenso e encorpado', notas: ['Amadeirado', 'Intenso', 'Encorpado'],
    origem: 'Amazônia', variedade: 'Robusta', precos: PRECOS.a, perfil: null, foto: 'benni-01.jpg' },
  { id: 'n2', n: 2, linha: 'classicos', nome: 'Blend', sub: 'Equilibrado e encorpado', notas: ['Cacau', 'Amêndoas', 'Especiarias', 'Amadeirado'],
    origem: 'MG e ES', variedade: '75% arábica, 25% robusta', processo: 'Natural', precos: PRECOS.b, perfil: { corpo: 57, acidez: 11, docura: 60, intensidade: 66 }, foto: 'benni-02.jpg' },
  { id: 'n3', n: 3, linha: 'classicos', nome: 'Arábica', sub: 'Suave e delicado', notas: ['Caramelo', 'Melão', 'Avelã', 'Baunilha'],
    origem: 'São Sebastião do Paraíso, MG', variedade: 'Catuaí Vermelho', processo: 'Natural', precos: PRECOS.a, perfil: { corpo: 35, acidez: 28, docura: 70, intensidade: 29 }, foto: 'benni-03.jpg' },
  { id: 'n4', n: 4, linha: 'frutados', nome: 'Frutas Amarelas', sub: 'Acidez cítrica brilhante', notas: ['Toranja', 'Pêssego', 'Rapadura'], sca: 86,
    origem: 'Piatã, Chapada Diamantina, BA', altitude: '1.300 m', variedade: 'Catuaí Vermelho', processo: 'Cereja descascado', precos: PRECOS.f, perfil: { corpo: 47, acidez: 39, docura: 79, intensidade: 46 }, foto: 'benni-04-fv.jpg' },
  { id: 'n5', n: 5, linha: 'frutados', nome: 'Frutas Vermelhas', sub: 'Acidez cítrica brilhante', notas: ['Morango', 'Cereja', 'Cacau', 'Castanhas'], sca: 85,
    origem: 'Piatã, Chapada Diamantina, BA', altitude: '1.300 m', variedade: 'Catuaí Vermelho', processo: 'Natural', precos: PRECOS.f, perfil: { corpo: 60, acidez: 34, docura: 79, intensidade: 44 }, foto: 'benni-05-fv.jpg' },
  { id: 'n7', n: 7, linha: 'fermentados', nome: 'Fermentação Anaeróbica', sub: 'Intenso e licoroso', notas: ['Cacau', 'Frutas brancas'], sca: 88,
    origem: 'Santana da Vargem, MG', altitude: '950 m', variedade: 'Rubi e Catuaí Vermelho', processo: 'Natural com fermentação anaeróbica', precos: PRECOS.m, perfil: { corpo: 69, acidez: 40, docura: 68, intensidade: 81 }, foto: 'benni-07-fv.jpg' },
];
const EM_BREVE = [6, 8, 9];
const KIT = { id: 'kit-drip', nome: 'Kit degustação', preco: 55, texto: '9 sachês de drip coffee, 3 de cada linha. Para provar as três e descobrir a sua.' };
const DRIP = { id: 'drip', preco: 6.11 };
const CONTATO = { whatsapp: '(11) 96194-2708', wa: 'https://wa.me/5511961942708', email: 'contato@bennicafe.com.br', instagram: '@bennicafe', cnpj: '70.124.797/0001-14' };
const FRETE_GRATIS = 200;
const IMG = '../prototipo/img/';
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const linkCafe = (id) => `${LOJA}#/cafe/${id}`;
