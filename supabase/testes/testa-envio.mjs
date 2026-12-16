// Testa as regras do Melhor Envio (supabase/functions/_shared/envio.mjs) no Node,
// com o Melhor Envio simulado. Uso: cd supabase/testes && npm test
import crypto from 'node:crypto';
import { assinaturaMEValida, corpoCarrinho, cpfValido, erroME, lerEnvioME, meBase, meCab, meChamar, montarProdutos, volumesDoServico, STATUS_ME } from '../functions/_shared/envio.mjs';

let ok = 0, falhas = 0;
const confere = (n, c, info) => { if (c) { ok++; console.log('  ✓', n); } else { falhas++; console.log('  ✗', n, info !== undefined ? '→ ' + JSON.stringify(info).slice(0, 400) : ''); } };

console.log('Regras do Melhor Envio:');
confere('sandbox por padrão, produção só com "producao"', meBase() === 'https://sandbox.melhorenvio.com.br' && meBase('producao') === 'https://melhorenvio.com.br');
const cab = meCab({ meToken: 'tk', contato: 'loja@x.com' });
confere('cabeçalhos: token, JSON e User-Agent com contato', cab.Authorization === 'Bearer tk' && cab.Accept === 'application/json' && cab['Content-Type'] === 'application/json' && cab['User-Agent'] === 'Benni Cafes (loja@x.com)', cab);
confere('montarProdutos continua disponível aqui', montarProdutos([{ cafe_id: 'n4', qtd: 1, peso: 250, preco_unit: 10 }])[0].weight === 0.3);
{ const EMB = { 250: { peso: 0.3, altura: 7, largura: 13, comprimento: 20 }, 300: { peso: 0.35, altura: 7, largura: 13, comprimento: 22 }, 600: { peso: 0.7, altura: 9, largura: 15, comprimento: 25 } };
  confere('tamanho personalizado: 259 g vai na embalagem de 300 g', montarProdutos([{ cafe_id: 'n4', qtd: 1, peso: 259, preco_unit: 10 }], EMB)[0].weight === 0.35);
  confere('tamanho personalizado: 300 g exato usa a de 300 g', montarProdutos([{ cafe_id: 'n4', qtd: 1, peso: 300, preco_unit: 10 }], EMB)[0].weight === 0.35);
  confere('tamanho personalizado: 580 g vai na de 600 g', montarProdutos([{ cafe_id: 'n4', qtd: 1, peso: 580, preco_unit: 10 }], EMB)[0].weight === 0.7); }

const REM = { nome: 'Gerson Benni', documento: '12345678909', telefone: '11900000000', email: 'g@benni.com', rua: 'Rua A', numero: '10', complemento: '', bairro: 'Centro', cidade: 'São Carlos', uf: 'SP', cep: '13560000' };
const PED = { id: 1007, cliente: { nome: 'Bia Souza', cpf: '98765432100', email: 'bia@x.com', telefone: '(11) 98888-7777' },
  entrega: { rua: 'Av. Paulista', numero: '1000', complemento: 'ap 5', bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'SP', cep: '01310-100' } };
const ITENS = [{ nome: 'Nº 4', qtd: 2, peso: 250, moagem: 'Moído', preco_unit: 53.33 }, { nome: 'Drip Bag', qtd: 5, peso: null, moagem: '', preco_unit: 6.11 }];
const VOL = [{ height: 7, width: 13, length: 20, weight: 0.9 }];
const corpo = corpoCarrinho({ pedido: PED, itens: ITENS, remetente: REM, servicoId: 1, opcoes: { aviso: true, mao_propria: false }, volumes: VOL });
confere('envio não comercial (declaração de conteúdo), sem nota fiscal', corpo.options.non_commercial === true && !('invoice' in corpo.options), corpo.options);
confere('seguro = soma dos produtos (2 × 53,33 + 5 × 6,11 = 137,21)', corpo.options.insurance_value === 137.21, corpo.options.insurance_value);
confere('opcionais vão para receipt e own_hand', corpo.options.receipt === true && corpo.options.own_hand === false);
confere('produtos da declaração com nome, peso e moagem', corpo.products[0].name.includes('Nº 4 · 250 g · Moído') && corpo.products[0].quantity === 2 && corpo.products[0].unitary_value === 53.33 && corpo.products[1].name === 'Drip Bag', corpo.products);
confere('serviço e volumes', corpo.service === 1 && corpo.volumes.length === 1 && corpo.volumes[0].weight === 0.9);
confere('destinatário com CPF, CEP só números e endereço completo', corpo.to.document === '98765432100' && corpo.to.postal_code === '01310100' && corpo.to.number === '1000' && corpo.to.district === 'Bela Vista' && corpo.to.state_abbr === 'SP' && corpo.to.complement === 'ap 5' && corpo.to.phone === '11988887777', corpo.to);
confere('remetente com CPF vai em document', corpo.from.document === '12345678909' && !corpo.from.company_document && corpo.from.postal_code === '13560000', corpo.from);
const cnpj = corpoCarrinho({ pedido: PED, itens: ITENS, remetente: { ...REM, documento: '12345678000199' }, servicoId: 1, opcoes: {}, volumes: VOL });
confere('remetente com CNPJ vai em company_document', cnpj.from.company_document === '12345678000199' && !cnpj.from.document, cnpj.from);
confere('etiqueta marcada com o número do pedido', corpo.options.tags[0].tag === 'Pedido #1007' && corpo.options.platform === 'Benni Cafés', corpo.options);
confere('sem opcionais, os dois ficam desligados', cnpj.options.receipt === false && cnpj.options.own_hand === false);
const semFone = corpoCarrinho({ pedido: { ...PED, cliente: { ...PED.cliente, telefone: '' } }, itens: ITENS, remetente: REM, servicoId: 3, opcoes: {}, volumes: VOL });
confere('cliente sem celular: vai o telefone da loja (Jadlog exige, visto no sandbox 03/12)', semFone.to.phone === '11900000000', semFone.to);
confere('CPF válido passa, dígito errado não (o Melhor Envio confere)', cpfValido('529.982.247-25') && !cpfValido('529.982.247-26') && !cpfValido('111.111.111-11') && !cpfValido('123'));

const COT = [
  { id: 1, name: 'PAC', price: '20.90', packages: [{ dimensions: { height: '7', width: '13', length: '20' }, weight: '0.90' }] },
  { id: 2, name: 'SEDEX', error: 'Indisponível' },
];
const vol = volumesDoServico(COT, 1);
confere('volumesDoServico pega os pacotes do serviço escolhido', vol && vol.length === 1 && vol[0].height === 7 && vol[0].width === 13 && vol[0].length === 20 && vol[0].weight === 0.9, vol);
confere('serviço que sumiu ou deu erro devolve null', volumesDoServico(COT, 2) === null && volumesDoServico(COT, 99) === null && volumesDoServico(null, 1) === null);

confere('STATUS_ME cobre os nomes do Melhor Envio', STATUS_ME.released === 'paga' && STATUS_ME.posted === 'postada' && STATUS_ME.undelivered === 'nao_entregue');
confere('"cancelled" e "canceled" viram cancelada', lerEnvioME({ id: 'x', status: 'cancelled' }).status === 'cancelada' && lerEnvioME({ id: 'x', status: 'canceled' }).status === 'cancelada');
const lido = lerEnvioME({ id: 'abc', status: 'posted', tracking: 'qb1br', tracking_url: 'https://r/qb1br', protocol: 'ORD-1' });
confere('lerEnvioME lê o aviso do webhook', lido.meId === 'abc' && lido.status === 'postada' && lido.rastreio === 'qb1br' && lido.rastreioUrl === 'https://r/qb1br' && lido.protocolo === 'ORD-1', lido);
confere('status desconhecido fica null', lerEnvioME({ id: 'x', status: 'voando' }).status === null);

confere('422: campo do cliente vira português', /Falta ou está errado: .*número do endereço/.test(erroME(422, { message: 'The given data was invalid.', errors: { 'to.number': ['O campo é obrigatório.'] } })));
confere('422: vários campos, inclusive da loja', (() => { const t = erroME(422, { errors: { 'to.document': ['x'], 'from.postal_code': ['y'] } }); return t.includes('CPF do cliente') && t.includes('endereço da loja (painel › Envios)'); })());
confere('422: campo sem tradução sai como veio', erroME(422, { errors: { 'options.xyz': ['z'] } }).includes('options.xyz'));
confere('401: token vencido', /token do Melhor Envio/.test(erroME(401, { message: 'Unauthenticated.' })));
confere('saldo insuficiente é reconhecido', /Saldo insuficiente/.test(erroME(422, { error: 'Saldo insuficiente para realizar a compra' })));
confere('erro sem tradução mostra o texto do Melhor Envio', erroME(400, { error: 'Etiqueta já foi paga' }) === 'Melhor Envio: Etiqueta já foi paga');
confere('erro vazio diz o código', /erro 500/.test(erroME(500, {})));
const eprt = erroME(422, { message: 'E-PRT-0011: O envio precisa estar gerado para que a impressão seja processada.', suggestion: 'Gere o envio e aguarde a geração ser concluida.' });
confere('erro com código E-XXX: tira o código e junta a sugestão', eprt === 'Melhor Envio: O envio precisa estar gerado para que a impressão seja processada. Gere o envio e aguarde a geração ser concluida.', eprt);
confere('422 real do sandbox: telefone e CPF da loja viram português', (() => { const t = erroME(422, { message: 'O campo from.phone é obrigatório (e mais 2 erros)', errors: { 'from.phone': ['x'], 'from.document': ['O campo from.document deve ter um CPF válido'], 'to.phone': ['y'] } }); return t.includes('endereço da loja (painel › Envios)') && t.includes('telefone do cliente'); })());

let chamada = null;
const fakeOk = async (url, o) => { chamada = { url, o }; return new Response(JSON.stringify({ id: 'u1' }), { status: 201 }); };
let r = await meChamar({ meToken: 'tk', contato: 'c@x' }, 'POST', '/api/v2/me/cart', { a: 1 }, fakeOk);
confere('meChamar monta URL, método, corpo e devolve os dados', r.ok && r.status === 201 && r.dados.id === 'u1' && chamada.url === 'https://sandbox.melhorenvio.com.br/api/v2/me/cart' && chamada.o.method === 'POST' && JSON.parse(chamada.o.body).a === 1, { r, chamada: chamada.url });
r = await meChamar({ meToken: 'tk' }, 'GET', '/api/v2/me/balance', null, async (url, o) => { chamada = { url, o }; return new Response('{}', { status: 200 }); });
confere('GET sem corpo', r.ok && chamada.o.body === undefined && chamada.o.method === 'GET');
r = await meChamar({ meToken: 'tk' }, 'POST', '/x', {}, async () => new Response(JSON.stringify({ errors: { 'to.number': ['x'] } }), { status: 422 }));
confere('erro 422 vira mensagem em português, sem lançar', !r.ok && r.status === 422 && r.erro.includes('número do endereço'), r);
r = await meChamar({ meToken: 'tk' }, 'POST', '/x', {}, async () => { throw new Error('rede'); });
confere('falha de rede não lança e explica', !r.ok && r.status === 0 && /Melhor Envio/.test(r.erro), r);
r = await meChamar({ meToken: '' }, 'POST', '/x', {}, fakeOk);
confere('sem token nem chama', !r.ok && /token do Melhor Envio/.test(r.erro));

const SEG = 'segredo-app';
const CORPO = JSON.stringify({ event: 'order.posted', data: { id: 'abc', status: 'posted' } });
const b64 = crypto.createHmac('sha256', SEG).update(CORPO).digest('base64');
const hex = crypto.createHmac('sha256', SEG).update(CORPO).digest('hex');
confere('assinatura certa (base64) passa', await assinaturaMEValida(SEG, CORPO, b64));
confere('assinatura certa (hex) passa', await assinaturaMEValida(SEG, CORPO, hex));
confere('um byte trocado no corpo reprova', !(await assinaturaMEValida(SEG, CORPO.replace('posted', 'postex'), b64)));
confere('cabeçalho vazio ou sem segredo reprova', !(await assinaturaMEValida(SEG, CORPO, '')) && !(await assinaturaMEValida('', CORPO, b64)));

console.log(`\n${ok} ok · ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
