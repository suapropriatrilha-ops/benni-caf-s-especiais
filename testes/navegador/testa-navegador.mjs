// Testa o protótipo no Chrome nos dois modos: demonstração e banco (com Supabase falso).
// Uso: cd testes/navegador && npm install && npm test   (Chrome em outro lugar: CHROME=<caminho>)
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = process.argv[2];                 // pasta prototipo
const DADOS = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const MOCK = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');

// sementes no formato das linhas do banco (igual à migration de dados iniciais)
const mes = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; })();
const SEED = {
  conteudo_site: [{ id: 1, dados: { ...DADOS.site, instagram_mostrar_no_site: true }, frete_gratis: 200 }],
  planos: Object.entries(DADOS.planos).map(([id, p]) => ({ id, nome: p.nome, descricao: p.desc, precos: p.precos, ativo: true })),
  produtores: DADOS.produtores.map((p, i) => ({ ...p, ordem: i + 1 })),
  cafes: DADOS.cafes.map((c, i) => ({ id: c.id, nome: c.nome, perfil: c.perfil, produtor_id: null, regiao: c.regiao, altitude: c.altitude, variedade: c.variedade, processo: c.processo, torra: c.torra, sca: c.sca, notas: c.notas, descricao: c.descricao, unidade: c.unidade || null, preco: String(c.preco), precos: c.precos || null, ficha: c.ficha || null, foto: c.foto, cor: c.cor, apresentacao: c.apresentacao || null, harmonizacao: c.harmoniza || null, etiqueta: c.etiqueta || null, estoque: 0, ativo: c.ativo, destaque: c.destaque, ordem: i + 1, criado_em: '2026-12-01' })),
  cafe_do_mes: [{ mes, cafe_id: 'n4' }],
  instagram_posts: DADOS.posts.map((p, i) => ({ id: 'post-' + i, img: p.img, legenda: p.legenda, cafe_id: p.cafeId || null, no_site: true, data: '2026-11-28', ordem: i + 1 })),
  cupons: [{ codigo: 'BEMVINDO10', tipo: '%', valor: '10', validade: null, limite: 200, usos: 0, ativo: true, primeira: true, embalagem: false, criado_em: '2026-12-01' }],
  clientes: [], assinaturas: [], pedidos: [], pedido_itens: [], avise_me: [], lancamentos: [], estoque_movimentos: [],
  pagamentos_mp: [{ id: 1, pedido_id: 1042, mp_id: 'mp-x', status: 'approved', problema: 'Segundo pagamento aprovado para um pedido que já estava pago.', recebido_em: '2026-12-01T12:00:00Z' }],
};

const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(RAIZ, p);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  const tipo = { '.html': 'text/html', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': tipo + '; charset=utf-8' }); fs.createReadStream(f).pipe(res);
}).listen(0);
const BASE = `http://127.0.0.1:${srv.address().port}`;

let ok = 0, falhas = 0;
const printEl = async (pg, nome, sel) => { if (process.env.PRINTS) await pg.locator(sel).first().screenshot({ path: path.join(process.env.PRINTS, nome + '.png') }); };
const print = async (pg, nome, sel) => { if (!process.env.PRINTS) return; const alvo = path.join(process.env.PRINTS, nome + '.png'); if (sel) { await pg.evaluate(() => scrollTo(0, 0)); const b = await pg.locator(sel).first().boundingBox(); await pg.screenshot({ path: alvo, clip: { x: b.x - 8, y: b.y - 8, width: b.width + 16, height: b.height + 16 } }); } else await pg.screenshot({ path: alvo, fullPage: true }); };
const confere = (nome, cond, info) => { if (cond) { ok++; console.log('  ✓', nome); } else { falhas++; console.log('  ✗', nome, info !== undefined ? '→ ' + JSON.stringify(info).slice(0, 300) : ''); } };

const nav = await chromium.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });

async function novaPagina(banco) {
  const ctx = await nav.newContext();
  const pg = await ctx.newPage();
  const erros = [];
  pg.on('pageerror', e => erros.push(e.message));
  pg.on('console', m => { if (m.type() === 'error' && !/gravação recusada|ação recusada|função checkout recusou|função conta-codigo recusou|função envios recusou|função frete recusou: 400 .erro: Não encontramos o cupom|rpc salvar_envio_config|rpc salvar_embalagens|Failed to load resource/.test(m.text())) erros.push('console: ' + m.text()); });
  await pg.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  /* 02/12: o dados.js do site já vem ligado no banco real. O teste troca a linha inteira
     (vazia no modo demonstração, Supabase falso no modo banco) e nunca toca o banco de verdade. */
  await pg.route('**/dados.js', async r => {
    const cfg = banco ? "{ url: 'https://fake.supabase.co', chave: 'sb_publishable_fake' }" : "{ url: '', chave: '' }";
    const txt = fs.readFileSync(path.join(RAIZ, 'dados.js'), 'utf8').replace(/const BANCO_CFG = \{[^}]*\};/, `const BANCO_CFG = ${cfg};`).replace(/const MP_PUBLICA = '[^']*';/, "const MP_PUBLICA = '';");
    r.fulfill({ contentType: 'text/javascript', body: txt });
  });
  if (banco) {
    await pg.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({ contentType: 'text/javascript', body: `window.__SEED=${JSON.stringify(SEED)};\n${MOCK}` }));
  }
  return { pg, erros, ctx };
}
const espera = ms => new Promise(r => setTimeout(r, ms));
const toastTxt = pg => pg.$eval('#toast', e => e.textContent);

// ===================== DEMONSTRAÇÃO =====================
console.log('Modo demonstração:');
{
  const { pg, erros, ctx } = await novaPagina(false);
  await pg.goto(BASE + '/');
  await pg.waitForSelector('#app *');
  confere('início abre com os cafés', (await pg.textContent('#app')).includes('Nº 4'));
  confere('Banco desligado', await pg.evaluate(() => !Banco.ligado()));
  await pg.goto(BASE + '/#/admin'); await pg.click('.entrar button');
  confere('painel abre com a faixa de demonstração', !!(await pg.$('.adm .demo')));
  const n0 = await pg.evaluate(() => D.lancamentos.length);
  await pg.goto(BASE + '/#/admin/financeiro/saida');
  await pg.fill('input[name=descricao]', 'Teste demo'); await pg.fill('input[name=valor]', '12.5');
  await pg.click('.adm main form button.btn-cafe');
  confere('saída gravada no aparelho', await pg.evaluate(n0 => D.lancamentos.length === n0 + 1 && JSON.parse(localStorage.getItem(LS)).lancamentos.length === n0 + 1, n0));
  await pg.goto(BASE + '/#/admin/cupons');
  confere('cupons mostram validade e limite', (await pg.textContent('#app')).includes('BEMVINDO10'));

  // "Como conheceu" no Criar conta (modo apresentação)
  await pg.evaluate(() => { D.sessao = null; salvar(); }); await pg.goto(BASE + '/#/conta'); await pg.waitForSelector('select[name=origem]');
  const fc = 'form:has(select[name=origem])';
  await pg.fill(fc + ' input[name=nome]', 'Lia Nova'); await pg.fill(fc + ' input[name=email]', 'lia@nova.com');
  await pg.selectOption(fc + ' select[name=origem]', 'indicacao'); await pg.fill(fc + ' input[name=origem_detalhe]', 'Minha prima');
  await pg.click(fc + ' button');
  confere('Criar conta guarda de onde veio e quem indicou', await pg.evaluate(() => { const c = D.clientes.find(x => x.email === 'lia@nova.com'); return c && c.origem === 'indicacao' && c.origemDetalhe === 'Minha prima'; }));
  await pg.goto(BASE + '/#/admin/clientes');
  if (await pg.$('.entrar button')) { await pg.click('.entrar button'); await pg.goto(BASE + '/#/admin/clientes'); }
  confere('painel filtra por Google, QR da embalagem e Outro', (await pg.textContent('.filtros')).includes('Google') && (await pg.textContent('.filtros')).includes('QR da embalagem') && (await pg.textContent('.filtros')).includes('Outro'));

  // 01/12: menu, moagem, produto, etiqueta, inicial
  confere('Assinantes e Café do mês no bloco separado do menu', await pg.evaluate(() => !!document.querySelector('.menu-depois a[href="#/admin/assinantes"]') && !!document.querySelector('.menu-depois a[href="#/admin/cafe-do-mes"]') && ![...document.querySelectorAll('.adm aside > a')].some(a => /assinantes|cafe-do-mes/.test(a.getAttribute('href')))));
  await pg.goto(BASE + '/#/admin/pedidos');
  const tped = await pg.textContent('#app');
  confere('Pedidos: fila de moer, sem "torrar"', tped.includes('Fila de moer') && !/torrar|Torrando/.test(tped), tped.match(/.{30}torr.{30}/i));
  confere('pedido pago: botão "Moer e embalar" ou "Separar e embalar"', /Moer e embalar|Separar e embalar/.test(tped));
  confere('fila separa o que é em grão', await pg.evaluate(() => filaMoer(D.pedidos).length > 0 && filaMoer(D.pedidos).every(x => typeof x.grao === 'boolean')));
  await pg.goto(BASE + '/');
  const tini = await pg.textContent('#app');
  confere('inicial: sem "Torra toda segunda"', !tini.includes('Torra toda segunda') && tini.includes('Moído na hora'));
  confere('inicial: título vem da lista do Site', await pg.evaluate(() => D.site.titulos.includes(document.querySelector('.m3-pergunta').textContent)));
  await pg.goto(BASE + '/#/admin/cafe/n4');
  if (await pg.$('.entrar button')) { await pg.click('.entrar button'); await pg.goto(BASE + '/#/admin/cafe/n4'); }
  await pg.waitForSelector('form.ed-cafe');
  confere('editor: estoque não é campo editável', !(await pg.$('form.ed-cafe input[name=estoque]')));
  confere('editor: etiqueta desenhada com linha e notas', await pg.evaluate(() => { const s = document.querySelector('#etq-prev svg'); return !!s && s.textContent.includes('Frutados') && s.textContent.includes('Toranja'); }));
  await pg.$eval('input[name=b_corpo]', e => { e.value = 90; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await pg.fill('textarea[name=h_combina]', 'Torta de limão\nPão de mel');
  await pg.fill('input[name=a_tag]', 'Frase nova do card');
  await pg.fill('input[name=e_val]', '4 meses');
  await espera(300);
  confere('editor: a prévia da etiqueta acompanha o que se digita', await pg.evaluate(() => document.querySelector('#etq-prev svg').innerHTML.includes('4 meses')));
  confere('etiqueta: data do "Moído em" só aparece ao escolher moído', await pg.isHidden('.campo-moido'));
  await pg.selectOption('select[name=e_moagem]', 'moido');
  await pg.fill('input[name=e_moido]', '2026-12-01'); await espera(300);
  confere('etiqueta: "Moído em" sai com a data escolhida', await pg.isVisible('.campo-moido') && await pg.evaluate(() => document.querySelector('#etq-prev svg').textContent.includes('Moído em: 01 / 12 / 26')), await pg.evaluate(() => document.querySelector('#etq-prev svg').textContent.slice(-80)));
  await printEl(pg, 'etiqueta-moido', '.ed-etq');
  await pg.fill('input[name=e_qtd]', '3');
  const impressa = await pg.evaluate(() => { let html = ''; const w0 = window.open; window.open = () => ({ document: { write: (h) => { html += h; }, close() { } } }); imprimeEtq('n4', document.querySelector('form.ed-cafe')); window.open = w0; return html; });
  confere('impressão térmica: página de 10 × 10 cm sem margem, 3 etiquetas, sem moldura cinza', impressa.includes('size:100mm 100mm;margin:0') && (impressa.match(/aria-label="Etiqueta do/g) || []).length === 3 && !impressa.includes('stroke-dasharray="14 10"'), impressa.slice(0, 300));
  confere('prévia da tela mantém a moldura de corte', await pg.evaluate(() => document.querySelector('#etq-prev svg').innerHTML.includes('stroke-dasharray="14 10"')));
  await pg.click('form.ed-cafe .ed-salvar button.btn-cafe');
  await espera(200);
  const n4d = await pg.evaluate(() => cafeP('n4'));
  confere('editor: grava barras, card, harmonização e etiqueta', n4d.ficha.perfil.corpo === 90 && n4d.apresentacao.tag === 'Frase nova do card' && n4d.harmoniza.combina.join('|') === 'Torta de limão|Pão de mel' && n4d.etiqueta.validade === '4 meses', n4d);
  await pg.goto(BASE + '/#/cafe/n4');
  const tcafe = await pg.textContent('#app');
  confere('página do café mostra "Combina com" do cadastro (e esconde as dicas vazias)', tcafe.includes('Combina com') && tcafe.includes('Pão de mel') && !tcafe.includes('Dicas para apreciar'));
  await pg.goto(BASE + '/#/cafe/n5');
  confere('harmonização começa em branco: sem bloco "Para apreciar"', !(await pg.textContent('#app')).includes('Combina com') && await pg.evaluate(() => D.cafes.every(c => !c.harmoniza.combina.length || c.id === 'n4')));
  await pg.goto(BASE + '/');
  await pg.evaluate(() => { M3.linha = 'frutados'; m3Num('n4'); });
  confere('card da inicial usa a frase nova', await pg.evaluate(() => [...document.querySelectorAll('.m3-cena:not(.m3-oculta) .m3-perfil')].some(e => e.textContent.includes('Frase nova do card'))));
  confere('café sem ficha não pega a ficha emprestada', await pg.evaluate(() => fichaDe(cafeP('n6')) === null));
  confere('etiqueta: SVG de 100 × 100 mm', await pg.evaluate(() => /width="100mm" height="100mm"/.test(etiquetaSvg(cafeP('n4'), etqOpcoes(null, cafeP('n4'))))));
  confere('sem erro de JavaScript', erros.length === 0, erros);
  await ctx.close();
}

// ===================== BANCO =====================
console.log('Modo banco (Supabase falso):');
{
  const { pg, erros, ctx } = await novaPagina(true);
  await pg.goto(BASE + '/');
  await pg.waitForFunction(() => document.querySelector('#app') && document.querySelector('#app').textContent.includes('Nº'));
  confere('Banco ligado', await pg.evaluate(() => Banco.ligado()));
  confere('cafés vêm do banco (11, estoque 0)', await pg.evaluate(() => D.cafes.length === 11 && D.cafes.every(c => c.estoque === 0)));
  confere('sem pedidos de exemplo para o visitante', await pg.evaluate(() => D.pedidos.length === 0 && D.clientes.length === 0));
  confere('café do mês e frete grátis do banco', await pg.evaluate(() => D.cafeDoMes === 'n4' && FRETE_GRATIS === 200));

  // visitante: avise-me grava; compra fica para a fase 2
  await pg.evaluate(() => aviseMe('n9', 'leitor@teste.com')); await espera(300);
  confere('avise-me do visitante vai para o banco', await pg.evaluate(() => __tabelas.avise_me.some(a => a.email === 'leitor@teste.com')));
  await pg.evaluate(() => aviseMe('n9', 'leitor@teste.com')); await espera(300);
  confere('avise-me repetido não vira erro', !(await toastTxt(pg)).includes('Não deu para gravar'), await toastTxt(pg));
  // compra de verdade: frete e pagamento pelas funções do servidor (simuladas aqui)
  const chamadas = [];
  let modoCheckout = 'desligado';
  let ofereceAviso = false;   // painel › Envios: o que a loja oferece ao cliente
  await pg.route('**/functions/v1/frete', async r => { const b = JSON.parse(r.request().postData()); chamadas.push({ f: 'frete', b });
    const cup = b.cupom ? String(b.cupom).toUpperCase() : null;
    if (cup && cup !== 'BEMVINDO10') return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ erro: `Não encontramos o cupom ${cup}. Confira se digitou certinho.` }) });
    const desc = cup ? 10.67 : 0;
    if (!b.cep) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ subtotal: 106.66, desconto: desc, base: 106.66 - desc, cupom: cup, gratis: false }) });
    const ar = b.opcoes && b.opcoes.aviso && ofereceAviso ? 6.5 : 0; r.fulfill({ contentType: 'application/json', body: JSON.stringify({ opcoes: [{ id: '1', nome: 'PAC', empresa: 'Correios', valor: 21.4 + ar, prazo: 6 }, { id: '2', nome: 'SEDEX', empresa: 'Correios', valor: 35.9 + ar, prazo: 2 }], estimativa: false, subtotal: 106.66, desconto: desc, base: 106.66 - desc, cupom: cup, gratis: false, opcionais: { aviso: ofereceAviso, mao_propria: false } }) }); });
  await pg.route('**/functions/v1/checkout', async r => {
    const b = JSON.parse(r.request().postData()); chamadas.push({ f: 'checkout', b });
    if (modoCheckout === 'desligado') return r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ codigo: 'mp_desligado', erro: 'O pagamento pelo site ainda não foi ligado. Fale com a gente pelo WhatsApp para fechar seu pedido.' }) });
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ pedido: { id: 1001, chave: 'ch-1', total: 142.56 }, status: 'pending', pix: { copia_cola: '00020126PIXDETESTE', qr_base64: 'iVBORw0KGgo=', expira: new Date(Date.now() + 18e5).toISOString() } }) });
  });
  await pg.route('**/functions/v1/pix-conferir', async r => { chamadas.push({ f: 'pix-conferir', b: JSON.parse(r.request().postData()) }); r.fulfill({ contentType: 'application/json', body: '{"status":"aguardando","conferido":true}' }); });
  await pg.route('**/viacep.com.br/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ logradouro: 'Avenida Paulista', bairro: 'Bela Vista', localidade: 'São Paulo', uf: 'SP' }) }));
  await pg.evaluate(() => { D.carrinho = [{ cafeId: 'n4', qtd: 2, peso: 250, moagem: 'Moído' }]; });
  await pg.goto(BASE + '/#/carrinho'); await pg.waitForSelector('.resumo input[name=cep]');
  // cupom na loja real: conferido pelo servidor (o visitante não lê a tabela de cupons)
  await pg.evaluate(() => { D.cupons = []; });
  await pg.fill('.resumo input[name=cupom]', 'xyz'); await pg.click('.resumo form.linha-form:has(input[name=cupom]) button'); await espera(300);
  confere('cupom errado: o motivo do servidor aparece no carrinho', (await pg.textContent('.resumo')).includes('Não encontramos o cupom XYZ'), await pg.textContent('.resumo'));
  await pg.fill('.resumo input[name=cupom]', 'bemvindo10'); await pg.click('.resumo form.linha-form:has(input[name=cupom]) button'); await espera(300);
  confere('cupom certo sem CEP: desconto vem do servidor mesmo sem a lista de cupons', chamadas.some(c => c.f === 'frete' && !c.b.cep && c.b.cupom === 'BEMVINDO10') && await pg.evaluate(() => Math.abs(contas().desc - 10.67) < 0.01) && (await pg.textContent('.resumo')).includes('Cupom BEMVINDO10'), await pg.textContent('.resumo'));
  await pg.fill('.resumo input[name=cupom]', ''); await pg.click('.resumo form.linha-form:has(input[name=cupom]) button'); await espera(200);
  confere('apagar o cupom tira o desconto', await pg.evaluate(() => contas().desc === 0 && CHK.cupom === ''));
  await pg.fill('.resumo input[name=cep]', '01310-100'); await pg.click('.resumo form.linha-form button');
  await pg.waitForSelector('.frete-op');
  const fr = chamadas.find(c => c.f === 'frete' && c.b.cep);
  confere('frete vai ao servidor só com o que comprar (sem preço)', fr && fr.b.cep === '01310100' && fr.b.itens[0].cafe_id === 'n4' && fr.b.itens[0].peso === 250 && !('preco' in fr.b.itens[0]), fr);
  confere('mostra PAC e SEDEX e já escolhe o mais barato', (await pg.$$('.frete-op')).length === 2 && await pg.evaluate(() => CHK.frete.id === '1'));
  await pg.click('.frete-op:nth-child(2) input'); await espera(100);
  confere('trocar para SEDEX muda o total', await pg.evaluate(() => CHK.frete.id === '2' && Math.abs(contas().total - (106.66 + 35.9)) < 0.01));
  confere('loja sem opcionais ligados: nenhuma caixa extra', !(await pg.$('.frete-extra')));
  const fretes = () => chamadas.filter(c => c.f === 'frete');
  const esperaCota = async (n) => { for (let i = 0; i < 40 && (fretes().length <= n || await pg.evaluate(() => !!CHK.cotando)); i++) await espera(100); };
  ofereceAviso = true;
  let nFr = fretes().length;
  await pg.click('.resumo form.linha-form button'); await esperaCota(nFr); await pg.waitForSelector('.frete-extra input[name=aviso]');
  confere('loja oferece aviso: aparece a caixa explicada, mão própria não', (await pg.textContent('.frete-extra')).includes('comprovante assinado') && !(await pg.$('.frete-extra input[name=mao_propria]')));
  nFr = fretes().length;
  await pg.click('.frete-extra input[name=aviso]'); await esperaCota(nFr);
  confere('marcar o aviso cota de novo com o opcional e o total muda', fretes().pop().b.opcoes.aviso === true && await pg.evaluate(() => CHK.frete.id === '2' && Math.abs(contas().total - (106.66 + 42.4)) < 0.01 && document.querySelector('.frete-extra input[name=aviso]').checked), fretes().pop().b);
  nFr = fretes().length;
  await pg.click('.frete-extra input[name=aviso]'); await esperaCota(nFr);
  confere('desmarcar volta ao valor sem o opcional', fretes().pop().b.opcoes.aviso === false && await pg.evaluate(() => Math.abs(contas().total - (106.66 + 35.9)) < 0.01));
  await pg.goto(BASE + '/#/checkout'); await pg.waitForSelector('#form-loja'); await espera(300);
  confere('checkout sem dados de exemplo e com o endereço do CEP', await pg.$eval('#form-loja input[name=nome]', e => e.value === '') && await pg.$eval('#form-loja input[name=rua]', e => e.value === 'Avenida Paulista') && await pg.$eval('#form-loja select[name=uf]', e => e.value === 'SP'));
  confere('sem chave pública do Mercado Pago: só Pix', !(await pg.$('#form-loja input[value=cartao]')));
  await pg.fill('#form-loja input[name=nome]', 'Bia Souza'); await pg.fill('#form-loja input[name=email]', 'bia@teste.com'); await pg.fill('#form-loja input[name=cpf]', '123.456.789-09'); await pg.fill('#form-loja input[name=numero]', '1000');
  confere('"Como conheceu": opcional e o detalhe só aparece no Outro', await pg.$eval('#form-loja select[name=origem]', e => !e.required && e.value === '') && await pg.$eval('#form-loja input[name=origem_detalhe]', e => e.closest('label').hidden));
  await pg.selectOption('#form-loja select[name=origem]', 'outro'); await pg.fill('#form-loja input[name=origem_detalhe]', 'Vi na cafeteria');
  await pg.fill('#form-loja input[name=cpf]', '123.456.789-00');
  const nCk = chamadas.filter(c => c.f === 'checkout').length;
  await pg.click('#form-loja button.btn-cafe'); await pg.waitForSelector('#form-loja .erro');
  confere('CPF com dígito errado: avisa na hora e nem chama o servidor', (await pg.textContent('#form-loja .erro')).includes('CPF') && chamadas.filter(c => c.f === 'checkout').length === nCk, await pg.textContent('#form-loja .erro'));
  await pg.fill('#form-loja input[name=cpf]', '123.456.789-09');
  await pg.click('#form-loja button.btn-cafe'); await pg.waitForSelector('#form-loja .erro');
  confere('pagamento ainda não ligado: motivo e WhatsApp na tela', (await pg.textContent('#form-loja .erro')).includes('ainda não foi ligado') && (await pg.textContent('#form-loja .erro')).includes('WhatsApp'));
  modoCheckout = 'pix';
  await pg.click('#form-loja button.btn-cafe'); await pg.waitForSelector('.pix img');
  const ck = chamadas.filter(c => c.f === 'checkout').pop();
  confere('checkout manda dados, entrega, frete escolhido e o total visto', ck.b.cliente.origem === 'outro' && ck.b.cliente.origem_detalhe === 'Vi na cafeteria' && ck.b.cliente.nome === 'Bia Souza' && ck.b.entrega.cep === '01310-100' && ck.b.entrega.numero === '1000' && ck.b.servico_id === '2' && Math.abs(ck.b.total_visto - 142.56) < 0.01 && ck.b.pagamento === 'pix' && ck.b.opcoes && ck.b.opcoes.aviso === false, ck.b);
  confere('Pix de verdade: QR e copia e cola na tela', (await pg.textContent('#app')).includes('00020126PIXDETESTE') && (await pg.textContent('#app')).includes('Pedido #1001'));
  for (let i = 0; i < 25 && !chamadas.some(c => c.f === 'pix-conferir'); i++) await espera(500);
  const pc = chamadas.find(c => c.f === 'pix-conferir');
  confere('rede de segurança: a tela do QR pede para conferir o Pix no Mercado Pago', !!pc && pc.b.pedido === 1001 && pc.b.chave === 'ch-1', pc);
  await pg.evaluate(() => { window.__statusPedido = { '1001|ch-1': { id: 1001, status: 'pago', nome: 'Bia', email: 'bia@teste.com', subtotal: 106.66, desconto: 0, frete: 35.9, total: 142.56, itens: [{ nome: 'Nº 4 · Frutas Amarelas', qtd: 2, peso: 250, moagem: 'Moído', preco_unit: 53.33 }] } }; });
  await pg.waitForFunction(() => location.hash === '#/pago/1001', null, { timeout: 9000 });
  await pg.waitForFunction(() => document.querySelector('#app').textContent.includes('Obrigado'));
  confere('compra concluída: número do pedido em destaque', ((await pg.textContent('.num-ped').catch(() => '')) || '').includes('#1001'));
  confere('pagou: a página muda sozinha para o obrigado, com o resumo', (await pg.textContent('#app')).includes('Pagamento confirmado') && (await pg.textContent('#app')).includes('142,56'));
  confere('carrinho esvaziou depois do pagamento', await pg.evaluate(() => D.carrinho.length === 0));
  // segunda compra no mesmo aparelho: dados prontos e sem a pergunta de origem
  await pg.evaluate(() => { D.carrinho = [{ cafeId: 'n4', qtd: 1, peso: 250, moagem: 'Moído' }]; CHK.cep = '01310-100'; CHK.frete = { id: '1', valor: 21.4, prazo: 6 }; });
  await pg.goto(BASE + '/#/checkout'); await pg.waitForSelector('#form-loja');
  confere('segunda compra: nome, CPF e endereço já preenchidos', await pg.$eval('#form-loja input[name=nome]', e => e.value === 'Bia Souza') && await pg.$eval('#form-loja input[name=cpf]', e => e.value === '123.456.789-09') && await pg.$eval('#form-loja input[name=numero]', e => e.value === '1000'));
  confere('segunda compra: não pergunta de novo como conheceu', !(await pg.$('#form-loja select[name=origem]')) && (await pg.textContent('#form-loja')).includes('última compra neste aparelho'));
  await pg.click('#form-loja button.btn-txt');
  confere('"Não é você?" apaga os dados e volta a pergunta', await pg.$eval('#form-loja input[name=nome]', e => e.value === '') && !!(await pg.$('#form-loja select[name=origem]')) && await pg.evaluate(() => !localStorage.getItem('benni_cliente')));
  await pg.evaluate(() => { D.carrinho = []; });
  // Minha conta: e-mail + código de 6 números
  let pedidosCodigo = [];
  let modoCodigo = 'desligado';
  await pg.route('**/functions/v1/conta-codigo', async r => { pedidosCodigo.push(JSON.parse(r.request().postData())); if (modoCodigo === 'desligado') return r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ codigo: 'email_desligado', erro: 'O acesso à Minha conta ainda não foi ligado. Fale com a gente pelo WhatsApp para saber do seu pedido.' }) }); r.fulfill({ contentType: 'application/json', body: '{"ok":true}' }); });
  await pg.goto(BASE + '/#/conta'); await pg.waitForSelector('#form-email');
  confere('Minha conta pede só o e-mail (sem senha)', !(await pg.$('#form-email input[type=password]')) && (await pg.textContent('#app')).includes('código de 6 números'));
  await pg.fill('#form-email input[name=email]', 'Bia@Teste.com '); await pg.click('#form-email button'); await pg.waitForSelector('.conta .erro');
  confere('envio de e-mail desligado: motivo e WhatsApp', (await pg.textContent('.conta .erro')).includes('ainda não foi ligado') && (await pg.textContent('.conta .erro')).includes('WhatsApp'));
  modoCodigo = 'ok';
  await pg.click('#form-email button'); await pg.waitForSelector('#form-codigo');
  confere('pede o código e mostra para qual e-mail foi', pedidosCodigo.pop().email === 'bia@teste.com' && (await pg.textContent('#form-codigo')).includes('bia@teste.com'));
  await pg.fill('#form-codigo input[name=codigo]', '999999'); await pg.click('#form-codigo button.btn-cafe'); await pg.waitForSelector('.conta .erro');
  confere('código errado: avisa e continua na tela do código', (await pg.textContent('.conta .erro')).includes('Código errado') && !!(await pg.$('#form-codigo')));
  await pg.fill('#form-codigo input[name=codigo]', '123 456'); await pg.click('#form-codigo button.btn-cafe');
  await pg.waitForFunction(() => document.querySelector('#app').textContent.includes('Olá, Bia'));
  confere('código certo: vê os pedidos com situação e rastreio', (await pg.textContent('#app')).includes('Pedido #1001') && (await pg.textContent('#app')).includes('BR123') && (await pg.textContent('#app')).includes('Postado'));
  await print(pg, 'conta-etapas', '.conta .ped');
  confere('pedido enviado mostra as etapas com "Postado" como a atual', await pg.evaluate(() => { const e = document.querySelector('.conta .etapas'); return !!e && e.querySelector('[aria-current="step"]')?.textContent.includes('Postado') && e.textContent.includes('Pago') && e.textContent.includes('Entregue'); }));
  confere('botão "Acompanhar entrega" abre o rastreio (Melhor Rastreio quando o Melhor Envio não manda link)', await pg.evaluate(() => { const a = [...document.querySelectorAll('.conta a')].find(x => x.textContent.includes('Acompanhar entrega')); return !!a && a.href.includes('melhorrastreio.com.br') && a.href.includes('BR123') && a.target === '_blank'; }));
  confere('a entrada fica guardada no aparelho', await pg.evaluate(() => localStorage.getItem('benni_conta') === 'tk-bia'));
  await pg.evaluate(() => { CT = { etapa: 'email', email: '', erro: '', aviso: '', enviando: false, dados: null, carregando: false }; ir('#/'); }); await espera(100); await pg.goto(BASE + '/#/conta'); await pg.waitForFunction(() => document.querySelector('#app').textContent.includes('Olá, Bia'));
  confere('voltar depois continua dentro da conta (lê de novo pelo token)', true);
  await pg.click('.conta button.btn-linha'); await pg.waitForSelector('#form-email');
  confere('sair apaga a entrada do aparelho e do servidor', await pg.evaluate(() => !localStorage.getItem('benni_conta') && window.__contaSaiu === true));
  confere('visitante não tentou gravar nada além do avise-me', await pg.evaluate(() => __log.filter(l => l.op && l.op !== 'select').every(l => l.t === 'avise_me')));

  // painel: login
  await pg.goto(BASE + '/#/admin');
  await pg.waitForSelector('.entrar input[name=email]');
  confere('tela de entrar vem vazia (sem senha de exemplo)', await pg.$eval('.entrar input[name=senha]', e => e.value === ''));
  await pg.fill('input[name=email]', 'dono@benni.com.br'); await pg.fill('input[name=senha]', 'errada'); await pg.click('.entrar button.btn-cafe');
  await pg.waitForSelector('.entrar .erro');
  confere('senha errada mostra o motivo em português', (await pg.textContent('.entrar .erro')).includes('não conferem'));
  await pg.fill('input[name=senha]', 'senha-certa'); await pg.click('.entrar button.btn-cafe');
  try { await pg.waitForSelector('.adm', { timeout: 5000 }); } catch (e) { console.log('APP:', (await pg.textContent('#app')).slice(0, 400)); console.log('ERROS:', erros); throw e; }
  confere('entra no painel', await pg.evaluate(() => ADM_LOGADO && Banco.admin));
  confere('sem a faixa "modo apresentação"', !(await pg.$('.adm .demo')));
  confere('painel carregou os dados privados (avise-me)', await pg.evaluate(() => D.aviseMe.length === 1));
  confere('Início avisa pagamento com problema (cobrança em dobro)', (await pg.textContent('#app')).includes('Pagamento do pedido #1042 precisa de atenção'));
  // marcar "enviado" no painel chama o e-mail do cliente na hora (pedido posto só durante este teste)
  let chamouEmails = 0;
  await pg.route('**/functions/v1/enviar-emails', r => { chamouEmails++; r.fulfill({ contentType: 'application/json', body: '{"pulado":"sem RESEND_API_KEY"}' }); });
  await pg.evaluate(() => {
    const cid = '11111111-1111-4111-8111-111111111111';
    window.__T.pedidos.push({ id: 1042, cliente_id: cid, status: 'moendo', rastreio: '' });
    D.clientes.push({ id: cid, nome: 'Bia Souza', email: 'bia@teste.com', cidade: 'São Paulo', uf: 'SP', origem: 'site' });
    D.pedidos.push({ id: 1042, clienteId: cid, status: 'moendo', origem: 'avulso', pagamento: 'Pix', data: '2026-12-01T10:05:00Z', subtotal: 53.33, desconto: 0, frete: 21.4, total: 74.73, rastreio: '', itens: [{ cafeId: 'n4', qtd: 1, peso: 250, moagem: 'Moído', preco: 53.33 }] });
    ir('#/admin/pedidos');
  });
  await pg.waitForSelector('#ras-1042');
  await pg.fill('#ras-1042', 'br123'); await pg.evaluate(() => pedAcao(1042, 'enviado')); await espera(500);
  confere('marcar enviado chama o e-mail do cliente na hora', chamouEmails === 1 && await pg.evaluate(() => window.__T.pedidos.find(p => p.id === 1042).status === 'enviado'), chamouEmails);
  await pg.evaluate(() => { window.__T.pedidos = window.__T.pedidos.filter(p => p.id !== 1042); D.pedidos = D.pedidos.filter(p => p.id !== 1042); D.clientes = D.clientes.filter(c => c.email !== 'bia@teste.com'); ir('#/admin'); });
  await espera(200);

  // etiqueta do Melhor Envio pelo painel (pedidos postos só durante este teste)
  const chamadasEnvios = [];
  await pg.route('**/functions/v1/envios', async (r) => {
    const corpo = JSON.parse(r.request().postData() || '{}');
    chamadasEnvios.push({ ...corpo, auth: r.request().headers()['authorization'] });
    const resp = (o) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(o) });
    if (corpo.acao === 'gerar' && corpo.pedidos[0] === 1045) return resp({ resultados: [corpo.servico_id ? { pedido: 1045, ok: true, envio: { me_id: 'u-1045', status: 'carrinho', preco: 15.28 } } : { pedido: 1045, ok: false, codigo: 'sem_servico', erro: 'Pedido #1045: escolha a transportadora.' }] });
    if (corpo.acao === 'opcoes') return resp({ ok: true, lista: [{ id: 3, nome: '.Package', empresa: 'Jadlog', preco: 15.28, prazo: 4 }, { id: 4, nome: '.Com', empresa: 'Jadlog', preco: 15.4, prazo: 1 }] });
    if (corpo.acao === 'gerar' && corpo.pedidos[0] === 1044) return resp({ resultados: [{ pedido: 1044, ok: false, erro: 'Falta ou está errado: CPF do cliente.' }] });
    if (corpo.acao === 'gerar') { await pg.evaluate(() => window.__T.envios.push({ id: 'e1', pedido_id: 1043, me_id: 'u-1043', status: 'carrinho', preco: 18.4, servico_nome: 'Jadlog .Package', rastreio: '', rastreio_url: '', credito: null, criado_em: new Date().toISOString() })); return resp({ resultados: [{ pedido: 1043, ok: true, envio: { me_id: 'u-1043', status: 'carrinho', preco: 18.4 } }] }); }
    if (corpo.acao === 'pagar') return resp({ pago: false, falta: 8.4, saldo: 10, pix: { valor: 8.4, copia_cola: 'PIXCOPIAECOLA', qr_url: '', link: '', expira: '2099-12-04T09:55:45' } });
    if (corpo.acao === 'pagar_conferir') { if (!(await pg.evaluate(() => window.__pixPago))) return resp({ pago: false }); await pg.evaluate(() => { window.__T.envios.find(e => e.me_id === 'u-1043').status = 'paga'; }); return resp({ pago: true }); }
    if (corpo.acao === 'servicos') return resp({ ok: true, lista: [{ id: 1, nome: 'PAC', empresa: 'Correios', empresa_id: 1 }, { id: 3, nome: '.Package', empresa: 'Jadlog', empresa_id: 2 }] });
    if (corpo.acao === 'atualizar') { const andou = await pg.evaluate(() => { if (!window.__andou) return false; window.__andou = false; window.__T.envios.find(e => e.me_id === 'u-1043').status = 'postada'; return true; }); return resp({ conferidos: corpo.pedidos.length, mudaram: andou ? 1 : 0, erros: [] }); }
    if (corpo.acao === 'saldo') return resp({ ok: true, saldo: 9983.01, reservado: 0 });
    return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ erro: 'ação não simulada: ' + corpo.acao }) });
  });
  await pg.evaluate(async () => {
    const cid = '22222222-2222-4222-8222-222222222222';
    window.__T.envios = window.__T.envios || [];
    window.__T.clientes.push({ id: cid, nome: 'Caio Lima', email: 'caio@teste.com', cidade: 'São Paulo', uf: 'SP', origem: 'site', criado_em: '2026-12-01T10:00:00Z' });
    for (const id of [1043, 1044, 1045]) {
      window.__T.pedidos.push({ id, cliente_id: cid, status: 'pago', origem: 'avulso', pagamento: 'Pix', criado_em: '2026-12-03T10:00:00Z', subtotal: 53.33, desconto: 0, frete: 0, total: 53.33, rastreio: '', entrega: { cep: '01310100', servico: id === 1045 ? { id: 'tabela', nome: 'Entrega padrão' } : { id: '3', nome: '.Package', empresa: 'Jadlog' } } });
      (window.__T.pedido_itens = window.__T.pedido_itens || []).push({ id: id * 10, pedido_id: id, cafe_id: 'n4', qtd: 1, peso: 250, moagem: 'Moído', preco_unit: 53.33 });
    }
    window.__semRecarregar = true; window.ETQ_CONF_MS = 150;
    await Banco.recarregar(); ir('#/admin/pedidos');
  });
  await pg.waitForSelector('#etq-1043');
  confere('pedido pago mostra "Gerar etiqueta"', (await pg.textContent('#etq-1043')).includes('Gerar etiqueta'));
  await pg.click('#etq-1043 button:has-text("Gerar etiqueta")');
  await pg.waitForFunction(() => (document.querySelector('#etq-1043')?.textContent || '').includes('Pagar etiqueta'));
  confere('gerar chama envios (acao gerar, com o token do dono) e o card passa a "Pagar etiqueta (R$ 18,40)" sem recarregar a página',
    (await pg.textContent('#etq-1043')).includes('18,40') && chamadasEnvios[0].acao === 'gerar' && chamadasEnvios[0].pedidos.join() === '1043' && chamadasEnvios[0].auth === 'Bearer tk-dono' && await pg.evaluate(() => window.__semRecarregar === true), chamadasEnvios);
  const card1043 = await pg.textContent('#ped-1043');
  confere('frete grátis e o custo real da etiqueta aparecem juntos', card1043.includes('Frete grátis') && /Etiqueta R\$\s?18,40/.test(card1043), card1043);
  await print(pg, 'etq-1-carrinho');
  await printEl(pg, 'cartao-carrinho', '#ped-1043'); await printEl(pg, 'cartao-sem', '#ped-1045');
  await pg.click('#etq-1043 button:has-text("Pagar etiqueta")');
  await pg.waitForSelector('#janela-etq.on');
  await espera(300); await printEl(pg, 'etq-2-pix', '#janela-etq .janela');
  confere('sem saldo: abre a janela do Pix com o copia e cola e o valor', (await pg.inputValue('#janela-etq textarea')) === 'PIXCOPIAECOLA' && (await pg.textContent('#janela-etq')).includes('8,40') && (await pg.textContent('#janela-etq')).includes('paga sozinha'), await pg.textContent('#janela-etq'));
  await pg.evaluate(() => { window.__pixPago = true; });
  await pg.waitForFunction(() => !document.querySelector('#janela-etq.on'), null, { timeout: 4000 });
  await pg.waitForFunction(() => (document.querySelector('#etq-1043')?.textContent || '').includes('Imprimir etiqueta'));
  confere('quando o crédito cai, a janela fecha sozinha e o card passa a "Imprimir etiqueta"', (await toastTxt(pg)).includes('paga') && chamadasEnvios.some(c => c.acao === 'pagar_conferir'), await toastTxt(pg));
  await pg.click('#etq-1044 button:has-text("Gerar etiqueta")'); await espera(400);
  confere('erro do Melhor Envio aparece no toast com o motivo', (await toastTxt(pg)).includes('CPF do cliente'), await toastTxt(pg));
  await pg.click('#etq-1045 button:has-text("Gerar etiqueta")');
  await pg.waitForSelector('#janela-etq.on input[name=etq-serv]');
  await espera(300); await printEl(pg, 'etq-escolher', '#janela-etq .janela');
  const jan = await pg.textContent('#janela-etq');
  confere('pedido cotado pela tabela: a janela lista as transportadoras que atendem o CEP, com preço e prazo', jan.includes('15,28') && jan.includes('4 dias úteis') && jan.includes('1 dia útil') && chamadasEnvios.some(c => c.acao === 'opcoes' && c.pedidos.join() === '1045'), jan);
  await pg.click('#janela-etq label:has(input[value="4"])');
  await pg.click('#janela-etq button:has-text("Gerar etiqueta")'); await espera(400);
  const ult = chamadasEnvios.filter(c => c.acao === 'gerar').pop();
  confere('"Gerar etiqueta" na janela gera com a escolhida e não reabre a janela', ult.servico_id === 4 && !(await pg.$('#janela-etq.on')) && (await toastTxt(pg)).includes('#1045'), { ult, toast: await toastTxt(pg) });
  await pg.click('#ped-1043 .acao button.btn-txt:has-text("Cancelar")'); await espera(150);
  confere('cancelar pedido com etiqueta paga avisa e oferece cancelar a etiqueta junto', (await pg.textContent('#ped-1043')).includes('não cancela a etiqueta') && !!(await pg.$('#ped-1043 button:has-text("Cancelar etiqueta também")')));
  await pg.evaluate(() => { CONF = null; ETQ_SEL.add(1043); ETQ_SEL.add(1044); atualizar(); });
  await print(pg, 'etq-3-lote');
  await printEl(pg, 'cartao-paga', '#ped-1043');
  confere('lote: dois selecionados mostram a barra Gerar · Pagar · Imprimir', /2 selecionados/.test(await pg.textContent('.lote-etq')) && (await pg.textContent('.lote-etq')).includes('Imprimir'));
  await pg.evaluate(() => { ETQ_SEL.clear(); });

  // baixa na fila de moer (Edu, 03/12)
  await pg.evaluate(() => { CONF = null; atualizar(); });
  const fila0 = await pg.textContent('.torra-fixa');
  confere('fila de moer mostra os números dos pedidos de cada linha', ['#1043', '#1044', '#1045'].every(n => fila0.includes(n)) && !fila0.includes('Moídos hoje'), fila0);
  await pg.click('.torra-fixa .fila-ped:has-text("#1045")'); await espera(300);
  const fila1 = await pg.textContent('.torra-fixa');
  confere('baixa só no pedido #1045: ele vai para "Moídos hoje" e a fila fica com 2', fila1.includes('Moídos hoje') && /Moídos hoje[\s\S]*#1045/.test(fila1) && await pg.evaluate(() => __log.some(l => l.rpc === 'marcar_moido' && l.args.p_itens.join() === '10450' && l.args.p_feito === true)) && (await toastTxt(pg)).includes('1 pacote moído'), fila1);
  confere('o cartão do pedido mostra o item como moído', (await pg.textContent('#ped-1045')).toLowerCase().includes('moído'));
  await printEl(pg, 'fila-moer', '.torra-fixa');
  await pg.click('.torra-fixa .torra .t:not(.feito) .fila-ok'); await espera(300);
  const fila2 = await pg.textContent('.torra-fixa');
  confere('"Moído" na linha dá baixa em todos os pedidos dela', fila2.includes('Nada para moer agora') && /Moídos hoje\s*3 pacotes/.test(fila2), fila2);
  await pg.click('.moidos-hoje .fila-ok'); await espera(300);
  confere('"Desfazer" devolve para a fila', !(await pg.textContent('.torra-fixa')).includes('Moídos hoje') && (await toastTxt(pg)).includes('voltaram'), await toastTxt(pg));

  // situação da etiqueta sem esperar o cron (Edu, 03/12)
  await pg.goto(BASE + '/#/admin/pedidos'); await pg.waitForSelector('#etq-1043'); await espera(300);
  confere('abrir Pedidos pergunta ao Melhor Envio pelas etiquetas em andamento', chamadasEnvios.some(c => c.acao === 'atualizar' && c.pedidos.includes(1043)));
  await pg.evaluate(() => { window.__andou = true; etqAtualizarSeVelho(true); });
  await pg.waitForFunction(() => (document.querySelector('#etq-1043 .trilha li.agora') || {}).textContent === 'Postada', null, { timeout: 4000 });
  confere('etiqueta que andou no Melhor Envio aparece como Postada sem recarregar a página', await pg.evaluate(() => window.__semRecarregar === true));

  // busca, sem o filtro do QR e página do pedido (Edu, 03/12)
  await pg.goto(BASE + '/#/admin/pedidos'); await pg.waitForSelector('#busca-ped');
  confere('filtros de Pedidos sem "QR da embalagem"', !(await pg.textContent('.filtros')).includes('QR da embalagem'));
  await pg.type('#busca-ped', '1043'); await espera(200);
  confere('busca pelo número acha o pedido (em qualquer situação)', (await pg.$$('.ped-adm')).length >= 1 && (await pg.textContent('#app')).includes('#1043') && (await pg.inputValue('#busca-ped')) === '1043');
  const nome = await pg.evaluate(() => cliP(D.pedidos.find(p => p.id === 1043).clienteId).nome);
  const todosDoCli = await pg.evaluate(() => { const c = D.pedidos.find(p => p.id === 1043).clienteId; return D.pedidos.filter(p => p.clienteId === c).length; });
  await pg.fill('#busca-ped', ''); await pg.type('#busca-ped', nome.split(' ')[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));  await espera(200);
  confere('busca pelo nome (sem acento, minúsculo) traz as compras daquele cliente', (await pg.$$('.ped-adm')).length >= todosDoCli);
  await pg.fill('#busca-ped', 'zzzninguem'); await espera(200);
  confere('busca sem resultado explica como procurar', (await pg.textContent('#app')).includes('Nenhum pedido com'));
  await pg.evaluate(() => buscaPed(''));
  await pg.evaluate(() => { window.__T.envio_eventos = [{ me_id: 'u-1043', status: 'paga', origem: 'painel', recebido_em: new Date(Date.now() - 3600e3).toISOString() }, { me_id: 'u-1043', status: 'postada', origem: 'cron', recebido_em: new Date().toISOString() }]; });
  await pg.goto(BASE + '/#/admin/pedido/1043');
  await pg.waitForFunction(() => document.querySelector('#app').textContent.includes('Postado na transportadora'), null, { timeout: 4000 }).catch(() => {});
  const det = await pg.textContent('#app');
  confere('página do pedido: data completa, quem comprou, entrega, valores e histórico da etiqueta', det.includes('Pedido #1043') && det.includes('Quem comprou') && det.includes(nome) && det.includes('Entrega') && det.includes('Total pago pelo cliente') && det.includes('Postado na transportadora') && det.includes('Etiqueta paga'));
  confere('página do pedido mantém os botões do cartão (etiqueta)', !!(await pg.$('#etq-1043')));
  if (process.env.PRINTS) await print(pg, 'pedido-detalhe');
  await pg.goto(BASE + '/#/admin/financeiro'); await pg.waitForSelector('.tab');
  confere('Financeiro: etiqueta paga entra como saída automática', (await pg.textContent('#app')).includes('Etiqueta do pedido #1043'));

  // tela Envios
  await pg.goto(BASE + '/#/admin/envios');
  await pg.waitForSelector('#form-rem');
  await print(pg, 'etq-4-envios');
  confere('Envios mostra o saldo e as transportadoras', (await pg.textContent('#app')).includes('9.983,01') && (await pg.textContent('#app')).includes('Jadlog'));
  const REMT = { nome: 'Gerson', documento: '11144477735', telefone: '11900000000', email: 'g@b.com', rua: 'Estrada do Itapeti', numero: '100', bairro: 'Itapeti', cidade: 'Mogi das Cruzes', uf: 'SP' };
  for (const [k, v] of Object.entries(REMT)) await pg.fill(`#form-rem [name=${k}]`, v);
  await pg.fill('#form-rem [name=cep]', '0877'); await pg.click('#form-rem button.btn-cafe'); await espera(300);
  confere('CEP incompleto: o motivo do servidor aparece no toast', (await toastTxt(pg)).includes('CEP da loja precisa ter 8 números'), await toastTxt(pg));
  await pg.fill('#form-rem [name=cep]', '08771-910'); await pg.click('#form-rem button.btn-cafe'); await espera(300);
  confere('dados da loja salvos pela função do banco', await pg.evaluate(() => __log.some(l => l.rpc === 'salvar_envio_config' && l.args.p.remetente && l.args.p.remetente.cidade === 'Mogi das Cruzes')) && (await toastTxt(pg)).includes('salv'), await toastTxt(pg));
  await pg.fill('#form-emb [name="250_peso"]', '0,32'); await pg.click('#form-emb button.btn-cafe'); await espera(300);
  confere('medidas da embalagem salvas', await pg.evaluate(() => __log.some(l => l.rpc === 'salvar_embalagens' && String(l.args.p['250'].peso) === '0.32')));
  await pg.evaluate(async () => {
    window.__T.pedidos = window.__T.pedidos.filter(p => p.id !== 1043 && p.id !== 1044 && p.id !== 1045); window.__T.envios = [];
    window.__T.clientes = window.__T.clientes.filter(c => c.email !== 'caio@teste.com'); await Banco.recarregar(); ir('#/admin');
  });
  await espera(200);

  // saída no financeiro
  await pg.goto(BASE + '/#/admin/financeiro/saida');
  await pg.fill('input[name=descricao]', 'Pacotes kraft'); await pg.fill('input[name=valor]', '640');
  await pg.click('.adm main form button.btn-cafe'); await espera(400);
  const lanc = await pg.evaluate(() => __tabelas.lancamentos[0]);
  confere('saída gravada no banco com id uuid e data', lanc && /^[0-9a-f-]{36}$/.test(lanc.id) && lanc.tipo === 'saida' && /^\d{4}-\d\d-\d\d$/.test(lanc.data) && lanc.valor === 640, lanc);

  // entrada de torra
  await pg.goto(BASE + '/#/admin/estoque/entrada?cafe=n4');
  await pg.waitForSelector('form select[name=cafe]');
  await pg.selectOption('select[name=cafe]', 'n4'); await pg.fill('input[name=qtd]', '12');
  await pg.click('.adm main form button.btn-cafe'); await espera(400);
  confere('torra vira movimento e o saldo sobe para 12', await pg.evaluate(() => __tabelas.cafes.find(c => c.id === 'n4').estoque === 12 && D.cafes.find(c => c.id === 'n4').estoque === 12));
  confere('nenhum update direto de estoque', await pg.evaluate(() => !__log.some(l => l.t === 'cafes' && l.op === 'update' && l.dados && 'estoque' in l.dados)));

  // editar café (descrição) e foto nova
  await pg.evaluate(() => { const c = cafeP('n4'); c.descricao = 'Descrição nova'; c.foto = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='; salvar(); }); await espera(400);
  const n4 = await pg.evaluate(() => __tabelas.cafes.find(c => c.id === 'n4'));
  confere('edição do café grava só o que mudou', n4.descricao === 'Descrição nova');
  confere('foto nova sobe para o Storage e o café guarda o link', n4.foto.startsWith('https://fake.storage/cafes/'), n4.foto);

  // venda manual
  await pg.evaluate(() => { VENDA = { itens: [{ cafeId: 'n4', qtd: 2 }], desconto: 0, clienteId: null }; });
  await pg.goto(BASE + '/#/admin/financeiro/venda');
  await pg.waitForSelector('.adm main form');
  await pg.evaluate(() => { VENDA.itens = [{ cafeId: 'n4', qtd: 2 }]; const f = document.querySelector('.adm main form'); salvaVenda(f); }); await espera(500);
  confere('venda manual: lançamento + baixa de 2 (saldo 10)', await pg.evaluate(() => __tabelas.lancamentos.some(l => l.tipo === 'entrada' && l.itens[0].cafe_id === 'n4') && __tabelas.cafes.find(c => c.id === 'n4').estoque === 10));
  confere('venda vai pela função do servidor (sem insert solto)', await pg.evaluate(() => __log.some(l => l.rpc === 'registrar_venda') && !__log.some(l => l.t === 'lancamentos' && l.op === 'insert' && l.dados.tipo === 'entrada')));
  const vid = await pg.evaluate(() => __tabelas.lancamentos.find(l => l.tipo === 'entrada').id);
  await pg.evaluate(id => apagaLanc(id), vid); await espera(400);
  confere('apagar venda pela função devolve os 2 (saldo 12)', await pg.evaluate(() => __log.some(l => l.rpc === 'apagar_lancamento') && __tabelas.cafes.find(c => c.id === 'n4').estoque === 12 && D.cafes.find(c => c.id === 'n4').estoque === 12));
  await pg.goto(BASE + '/#/admin/estoque/entrada?cafe=n4&ajuste=1');
  await pg.waitForSelector('form input[name=qtd]');
  await pg.fill('input[name=qtd]', '9'); await pg.click('.adm main form button.btn-cafe'); await espera(400);
  confere('ajuste pela função: agora são 9', await pg.evaluate(() => __log.some(l => l.rpc === 'ajustar_estoque' && l.args.p_novo === 9) && __tabelas.cafes.find(c => c.id === 'n4').estoque === 9));
  await pg.evaluate(() => { __falhas.rpc = { registrar_venda: { code: 'P0001', message: 'Nº 4 · Frutas Amarelas tem só 9 pacote(s) no estoque.' } }; VENDA = { itens: [{ cafeId: 'n4', qtd: 1 }], desconto: 0, clienteId: null }; });
  await pg.goto(BASE + '/#/admin/financeiro/venda'); await pg.waitForSelector('.adm main form');
  await pg.evaluate(() => salvaVenda(document.querySelector('.adm main form'))); await espera(400);
  confere('recusa da função aparece com o motivo do servidor', (await toastTxt(pg)).includes('tem só 9 pacote'), await toastTxt(pg));
  await pg.evaluate(() => { delete __falhas.rpc; VENDA = null; });

  // pedidos e clube: exemplo marcado, sem gravar
  await pg.goto(BASE + '/#/admin/pedidos');
  confere('Pedidos mostram exemplo com aviso', (await pg.textContent('#app')).includes('Exemplo.') && await pg.evaluate(() => D.pedidos.length === 0 && pedidosTela().length > 0));
  const nlog = await pg.evaluate(() => __log.length);
  await pg.evaluate(() => pedAcao(pedidosTela().find(p => p.status === 'pago').id, 'moendo')); await espera(200);
  confere('botão em pedido de exemplo só avisa', (await toastTxt(pg)).includes('exemplo') && await pg.evaluate(n => __log.slice(n).every(l => !l.rpc && l.op === 'select'), nlog));
  await pg.goto(BASE + '/#/admin');
  confere('Início não soma pedidos de exemplo', (await pg.textContent('.kpis')).includes('R$') && await pg.evaluate(() => D.pedidos.length === 0));
  await pg.goto(BASE + '/#/admin/assinantes');
  confere('Assinantes mostram exemplo com aviso', (await pg.textContent('#app')).includes('Exemplo.'));

  // produto no banco: campos novos nas colunas certas
  await pg.goto(BASE + '/#/admin/cafe/n5'); await pg.waitForSelector('form.ed-cafe');
  await pg.$eval('input[name=b_acidez]', e => { e.value = 15; });
  await pg.fill('textarea[name=h_dicas]', 'Dica um\nDica dois');
  await pg.click('form.ed-cafe .ed-salvar button.btn-cafe'); await espera(500);
  const n5 = await pg.evaluate(() => __tabelas.cafes.find(c => c.id === 'n5'));
  confere('produto grava ficha, harmonização e apresentação nas colunas', n5.ficha.perfil.acidez === 15 && n5.harmonizacao.dicas.length === 2 && n5.apresentacao && n5.apresentacao.faixa === 'Frutas Vermelhas', n5);
  confere('produto não manda estoque', await pg.evaluate(() => !__log.some(l => l.t === 'cafes' && l.op === 'update' && l.dados && 'estoque' in l.dados)));
  await pg.evaluate(() => { D.site.titulos = ['Título único de teste']; _M3T = null; salvar(); }); await espera(400);
  confere('títulos da inicial gravados no conteúdo do site', await pg.evaluate(() => __tabelas.conteudo_site[0].dados.titulos[0] === 'Título único de teste'));

  // cupom: criar, remover; e erro de código repetido
  await pg.goto(BASE + '/#/admin/cupons');
  await pg.fill('input[name=codigo]', 'NATAL15'); await pg.fill('input[name=valor]', '15');
  await pg.click('form.painel button.btn-cafe'); await espera(400);
  confere('cupom novo no banco', await pg.evaluate(() => __tabelas.cupons.some(c => c.codigo === 'NATAL15' && c.valor === 15)));
  confere('cupom sem validade aparece como "sem validade"', (await pg.textContent('#app')).includes('sem validade'));
  await pg.evaluate(() => { const i = D.cupons.findIndex(c => c.codigo === 'NATAL15'); D.cupons.splice(i, 1); salvar(); }); await espera(400);
  confere('cupom removido no banco', await pg.evaluate(() => !__tabelas.cupons.some(c => c.codigo === 'NATAL15')));
  await pg.evaluate(() => { __falhas.cupons = { insert: { code: '23505', message: 'duplicate key value violates unique constraint "cupons_pkey"' } }; D.cupons.unshift({ codigo: 'DUPLO', tipo: '%', valor: 5, validade: null, limite: 10, usos: 0, ativo: true }); salvar(); }); await espera(500);
  confere('recusa do banco aparece com o motivo', (await toastTxt(pg)).includes('Já existe um cupom'), await toastTxt(pg));
  confere('tela volta ao que está gravado (cupom recusado some)', await pg.evaluate(() => !D.cupons.some(c => c.codigo === 'DUPLO')));
  await pg.evaluate(() => { delete __falhas.cupons; });

  // site: texto e café do mês
  await pg.evaluate(() => { D.site.aviso.texto = 'Frete grátis acima de R$ 200'; escolheCdm('n7'); }); await espera(400);
  confere('texto do site e café do mês gravados', await pg.evaluate(() => __tabelas.conteudo_site[0].dados.aviso.texto === 'Frete grátis acima de R$ 200' && __tabelas.cafe_do_mes.some(m => m.cafe_id === 'n7')));

  // cliente novo
  await pg.evaluate(() => { D.clientes.push({ id: Banco.novoId('c'), nome: 'Maria', email: '', telefone: '(11) 90000-0000', instagram: '', origem: 'feira', cidade: '', uf: '', cep: '', endereco: '', obs: '', desde: new Date().toISOString() }); salvar(); }); await espera(400);
  const cli = await pg.evaluate(() => __tabelas.clientes[0]);
  confere('cliente novo: uuid e e-mail vazio vira nulo', cli && /^[0-9a-f-]{36}$/.test(cli.id) && cli.email === null, cli);

  // sair
  await pg.evaluate(() => Banco.sair()); await espera(400);
  confere('sair volta para a tela de entrar e esquece os dados privados', await pg.evaluate(() => !ADM_LOGADO && D.clientes.length === 0 && !!document.querySelector('.entrar')));
  confere('sem erro de JavaScript', erros.length === 0, erros);
  await ctx.close();
}

// banco fora do ar
console.log('Banco fora do ar:');
{
  const { pg, erros, ctx } = await novaPagina(true);
  await pg.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await pg.goto(BASE + '/');
  await pg.waitForSelector('#app .erro');
  confere('mostra o motivo e o botão de tentar de novo', (await pg.textContent('#app')).includes('Sem conexão') && !!(await pg.$('#app button')));
  await ctx.close();
}

await nav.close(); srv.close();
console.log(`\n${ok} ok · ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
