// Extrai os dados reais de dadosPadrao()/novosPadrao() do protótipo e imprime JSON.
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const ini = html.indexOf("const MOAGENS=");
const fimDados = html.indexOf("/* frete fictício");
const trecho = html.slice(ini, fimDados);
// LINHAS: o texto do Gerson, que dá a descrição da inicial a quem não tem texto próprio (01/12)
const iniL = html.indexOf("const LINHAS=[");
const linhas = html.slice(iniL, html.indexOf("\n];", iniL) + 3);
const sandbox = `
  const dia = d => new Date(Date.now() + d*864e5).toISOString();
  const montarPedido = (D,p) => p;
  ${linhas}
  ${trecho}
  return dadosPadrao();
`;
const D = new Function(sandbox)();
// posts do Instagram (vêm de novosPadrao)
const iniIg = html.indexOf("posts:[", html.indexOf("if(!DD.instagram)"));
const fimIg = html.indexOf("]};", iniIg);
const dia = d => new Date(Date.now() + d*864e5).toISOString();
const posts = new Function('dia', 'return [' + html.slice(iniIg + 7, fimIg) + ']')(dia);
console.log(JSON.stringify({ site: D.site, planos: D.planos, produtores: D.produtores, cafes: D.cafes, cupons: D.cupons, cafeDoMes: D.cafeDoMes, posts }, null, 1));
