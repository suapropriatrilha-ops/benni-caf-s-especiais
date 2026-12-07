/* Textos do material "Conheça as linhas de cafés da BENNI" (referencia-linhas.jpeg, 07/12/2026),
   com preços e links da loja. Só leitura: nada aqui conversa com o banco.
   Nº 6, 8 e 9 não estão à venda (no cadastro estão "em desenvolvimento"). */
const LOJA = 'https://bennicafe.com.br/';
const linkCafe = (id) => `${LOJA}#/cafe/${id}`;
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const INTRO = {
  titulo: 'Conheça as linhas de cafés da Benni',
  texto: 'Cafés especiais com diferentes perfis sensoriais para cada momento. Três linhas, nove perfis e a liberdade de escolher o que mais combina com você.',
};

const LINHAS = [
  { k: 'classicos', nome: 'Clássicos', numeros: '1, 2 e 3', cor: '#F6F3EC', forte: '#3B2A1E', suave: '#EFE6D8',
    texto: 'Cafés de perfil mais tradicional, encorpados e equilibrados, com notas de chocolate, caramelo, nozes e especiarias.',
    perfis: [
      { n: 1, nome: 'Encorpado e intenso', id: 'n1', preco: 46.67, venda: true },
      { n: 2, nome: 'Equilibrado e suave', id: 'n2', preco: 43.33, venda: true },
      { n: 3, nome: 'Tradicional e versátil', id: 'n3', preco: 46.67, venda: true },
    ] },
  { k: 'frutados', nome: 'Frutados', numeros: '4, 5 e 6', cor: '#F5862A', forte: '#B4520B', suave: '#FCE2CB',
    texto: 'Cafés com maior vivacidade, acidez agradável e doçura natural, com notas de frutas amarelas, vermelhas e tropicais.',
    perfis: [
      { n: 4, nome: 'Frutas amarelas', detalhe: 'cítricas e doces', id: 'n4', preco: 53.33, venda: true },
      { n: 5, nome: 'Frutas vermelhas', detalhe: 'como ameixa e framboesa', id: 'n5', preco: 53.33, venda: true },
      { n: 6, nome: 'Frutado e exótico', venda: false },
    ] },
  { k: 'fermentados', nome: 'Fermentados', numeros: '7, 8 e 9', cor: '#8FD05F', forte: '#3D7A1E', suave: '#E2F1D6',
    texto: 'Cafés que passam por processos de fermentação controlada, que ampliam a complexidade, o corpo e as notas sensoriais.',
    perfis: [
      { n: 7, nome: 'Anaeróbica', detalhe: 'Notas de cacau e frutas brancas. Intenso e licoroso.', id: 'n7', preco: 58.89, venda: true },
      { n: 8, nome: 'Aeróbica', detalhe: 'Notas de uvas e vinho tinto. Complexo e marcante.', venda: false, breve: true },
      { n: 9, nome: 'Novo perfil', detalhe: 'Em breve, um novo perfil fermentado.', venda: false },
    ] },
];

const TAMANHOS = {
  texto: 'Escolha a quantidade ideal para o seu consumo, para experimentar ou para presentear.',
  faixas: [
    { pesos: '50 g ou 100 g', para: 'Experimente em pequenas quantidades', a: 50, b: 100 },
    { pesos: '200 g ou 300 g', para: 'Tenha seus favoritos no dia a dia', a: 200, b: 300 },
    { pesos: '400 g a 600 g', para: 'Garanta seu café preferido por mais tempo', a: 400, b: 600 },
  ],
  apartir: 11.11,   /* 50 g do Nº 2, o mais em conta */
};

const DRIP = { texto: 'Café especial em dose individual, prático e de alta qualidade, para preparar em qualquer lugar.', porcao: '10 g', preco: 6.11, id: 'drip' };
const KIT = { id: 'kit-drip', preco: 55, texto: '9 sachês de drip coffee, 3 de cada linha.' };
const FECHO = { frase: 'Mais do que um café, a liberdade de escolher o seu momento.', assinatura: 'Benni, café com afeto.' };
const CONTATO = { wa: 'https://wa.me/5511961942708', whatsapp: '(11) 96194-2708', email: 'contato@bennicafe.com.br', cnpj: '70.124.797/0001-14' };

/* Pedaços de HTML que todas as opções repetem */
const NAV = `<a href="${LOJA}#/cafes">Cafés</a><a href="${LOJA}#/cafe/kit-drip">Kit degustação</a><a href="${LOJA}#/conta">Minha conta</a><a href="${LOJA}#/carrinho">Carrinho</a>`;
const perfilLink = (p, conteudo, cls = '') => p.venda
  ? `<a class="${cls}" href="${linkCafe(p.id)}">${conteudo}</a>`
  : `<div class="${cls} fora" aria-label="Nº ${p.n}, ainda não está à venda">${conteudo}</div>`;
const statusPerfil = (p) => p.venda ? `250 g por ${brl(p.preco)}` : (p.breve ? 'Em breve' : 'Em estudo');
