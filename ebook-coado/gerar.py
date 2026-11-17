# Gera coado.html (A5) — e-book "Coado em casa", guia da Benni. O PDF sai pelo Chrome headless.
# Texto original da Benni (16/11/2026). Inspirado no TEMA de um e-book de terceiros que o Wexley
# mandou, mas sem copiar estrutura, frases, receitas ou histórias de lá: só fatos gerais de café.
import os
D = os.path.dirname(os.path.abspath(__file__))
LOGO = open(os.path.join(D, 'logo.svg')).read()
LINHAS = [('Clássicos', '#FFFFFF', '1·2·3'), ('Frutados', '#E07B2C', '4·5·6'), ('Fermentados', '#6E9E2F', '7·8·9')]
SITE = 'https://benneh-prototipo.vercel.app'

# ---------- desenhos (traço fino, mesma linguagem da marca) ----------
def svg(corpo, vb='0 0 120 120', cls='des'):
    return f'<svg class="{cls}" viewBox="{vb}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{corpo}</svg>'

XIC = '<path d="M38 92h44l-4 18H42z"/><path d="M82 96c8 0 8 9 0 9"/><path d="M30 112h60"/>'
GOTAS = lambda xs, y=84: ''.join(f'<path d="M{x} {y}c-1.6 2.4-1.6 4 0 4s1.6-1.6 0-4z" fill="currentColor"/>' for x in xs)
DES = {
 'v60': svg('<path d="M20 26h80"/><path d="M24 26l30 50h12l30-50"/><path d="M38 34c6 10 12 22 16 34M50 32c4 12 7 24 9 36M70 32c-4 12-7 24-9 36M82 34c-6 10-12 22-16 34"/><path d="M96 34c12-2 16 4 13 12s-9 10-19 8"/><path d="M50 76h20v5H50z"/>' + GOTAS([60]) + XIC),
 'melitta': svg('<path d="M20 26h80"/><path d="M24 26l22 50h28l22-50"/><path d="M42 34l10 36M60 32v38M78 34l-10 36"/><path d="M96 32c12-1 15 6 12 13s-9 9-18 7"/><path d="M46 76h28v5H46z"/>' + GOTAS([60]) + XIC),
 'plano': svg('<path d="M22 30h76"/><path d="M26 30l12 44h44l12-44"/><path d="M30 38l5-4 5 4 5-4 5 4 5-4 5 4 5-4 5 4 5-4 5 4 5-4 5 4"/><path d="M38 74h44v6H38z"/>' + GOTAS([50, 60, 70]) + XIC),
 'chemex': svg('<path d="M36 10h48L66 54H54z"/><path d="M54 54c-22 10-26 34-22 52h56c4-18 0-42-22-52"/><path d="M50 46h20l-3 12H53z" fill="currentColor" fill-opacity=".18"/><path d="M60 52l-6 12M60 52l6 12"/><path d="M34 106h52"/><path d="M38 92c8 3 36 3 44 0"/>', '0 0 120 120'),
 'clever': svg('<path d="M24 22h72"/><path d="M28 22l16 50h32l16-50"/><path d="M22 18h76"/><path d="M34 32h52M37 42h46" stroke-dasharray="2 3"/><path d="M92 30c12 0 14 8 10 14s-9 7-16 5"/><path d="M48 72h24v8H48z"/><path d="M60 80v6"/>' + XIC),
 'drip': svg('<path d="M36 20h48v46H36z"/><path d="M36 30h48" stroke-dasharray="3 3"/><path d="M34 42l-8 18M86 42l8 18"/><path d="M30 64h60"/><path d="M34 64l6 44h40l6-44"/><path d="M86 74c10 0 10 14 0 14"/><path d="M44 50h32" /><text x="60" y="48" font-size="9" text-anchor="middle" fill="currentColor" stroke="none" font-family="IBM Plex Mono">DRIP</text>'),
 'balanca': svg('<path d="M14 70h92v18H14z"/><path d="M22 70V62h76v8"/><path d="M28 76h30v7H28z"/><text x="43" y="82.5" font-size="6.5" text-anchor="middle" fill="currentColor" stroke="none" font-family="IBM Plex Mono">20.0</text><circle cx="90" cy="79.5" r="3"/><circle cx="76" cy="79.5" r="3"/>'),
 'chaleira': svg('<path d="M30 56c0-10 8-16 22-16s22 6 22 16v38H30z"/><path d="M42 40c0-4 4-7 10-7s10 3 10 7"/><path d="M74 60c14-2 14 18 0 18"/><path d="M30 64c-10-2-14-14-12-26 1-6 4-12 0-18" /><path d="M18 20l-6 2"/><path d="M26 94h52"/>'),
 'moedor': svg('<path d="M40 44h40v56H40z"/><path d="M44 44V36h32v8"/><path d="M60 36V24"/><path d="M60 24h28"/><circle cx="90" cy="24" r="4"/><path d="M40 60h40M40 84h40" stroke-dasharray="2 3"/><path d="M36 100h48"/>'),
 'termo': svg('<path d="M56 18a6 6 0 0 1 12 0v58a12 12 0 1 1-12 0z"/><circle cx="62" cy="86" r="6" fill="currentColor"/><path d="M62 82V40"/><path d="M70 30h6M70 42h6M70 54h6M70 66h6"/>'),
 'grao': svg('<ellipse cx="60" cy="60" rx="24" ry="34" transform="rotate(24 60 60)"/><path d="M48 30c18 12 2 30 22 58"/>'),
 'filtro': svg('<path d="M30 30h60l-26 56h-8z"/><path d="M40 30l18 56M80 30L62 86" stroke-dasharray="2 3"/>'),
 'gota': svg('<path d="M60 22c-14 22-22 34-22 46a22 22 0 0 0 44 0c0-12-8-24-22-46z"/><path d="M50 70a10 10 0 0 0 10 10"/>'),
 'relogio': svg('<circle cx="60" cy="64" r="32"/><path d="M60 64V44M60 64l14 8"/><path d="M52 24h16M60 24v8"/>'),
}

# ---------- peças ----------
def topo(t='Coado em casa'):
    return f'<header class="topo"><span>Benni · {t}</span><span class="tr">' + ''.join(f'<i style="background:{c}"></i>' for _, c, _ in LINHAS) + '</span></header>'

N = [0]
def rod():
    N[0] += 1
    return f'<footer class="rod"><span>Benni Café Especial</span><span class="num">{N[0]:02d}</span></footer>'

def dica(t, rot='Dica Benni'):
    return f'<aside class="dica"><span class="rot">{rot}</span><p>{t}</p></aside>'

def pagina(num, titulo, abre, corpo, des=None, cls=''):
    d = f'<div class="cab-des">{DES[des]}</div>' if des else ''
    return f'''<section class="pg {cls}">{topo()}
  <div class="cab"><div><b class="cn">{num}</b><h2>{titulo}</h2>{f'<p class="abre">{abre}</p>' if abre else ''}</div>{d}</div>
  <div class="corpo">{corpo}</div>{rod()}</section>'''

def itens(l):
    return '<dl class="itens">' + ''.join(f'<div><dt>{a}</dt><dd>{b}</dd></div>' for a, b in l) + '</dl>'

def receita(nome, tipo, des, dados, passos, atencao, pra):
    dl = ''.join(f'<div><dt>{a}</dt><dd>{b}</dd></div>' for a, b in dados)
    ps = ''.join(f'<li><span class="t num">{t}</span><span>{x}</span></li>' for t, x in passos)
    return f'''<section class="pg rec">{topo('Receitas')}
  <div class="rec-cab"><div><span class="rot">{tipo}</span><h2>{nome}</h2><p class="abre">{pra}</p></div><div class="rec-des">{DES[des]}</div></div>
  <dl class="rec-dados">{dl}</dl>
  <ol class="passos">{ps}</ol>
  {dica(atencao, 'Fique de olho')}{rod()}</section>'''

P = []
# ---------- capa ----------
P.append(f'''<section class="pg capa">
  <div class="capa-logo">{LOGO}</div>
  <div class="capa-txt"><span class="rot">Guia Benni · edição 1</span>
    <h1>Coado<br><em>em casa</em></h1>
    <p>Do grão à xícara, um jeito simples de tirar o melhor de cada café.</p></div>
  <div class="capa-des">{DES['v60']}</div>
  <div class="capa-linhas">{"".join(f'<div style="--c:{c}"><i></i><b>{nm}</b><small>{nu}</small></div>' for nm, c, nu in LINHAS)}</div>
</section>''')

# ---------- sumário ----------
SUM = [('01', 'Por que coar'), ('02', 'A xícara que a gente procura'), ('03', 'Perguntas que sempre chegam'), ('04', 'O grão: frescor e cuidado'),
       ('05', 'Torra e moagem'), ('06', 'A água'), ('07', 'Proporção'), ('08', 'Cada linha Benni pede um ajuste'), ('09', 'O que você precisa ter'),
       ('10', 'Dois jeitos de extrair'), ('11', 'A pré-infusão'), ('12', 'Antes de qualquer receita'), ('R', 'Receitas: Melitta, V60, fundo plano, Chemex, Clever e drip'),
       ('13', 'As cinco alavancas'), ('14', 'O que a xícara está dizendo'), ('15', 'Seu caderno de preparo'), ('16', 'Palavras do café')]
P.append(f'''<section class="pg">{topo()}
  <div class="intro"><span class="rot">Antes de começar</span>
  <p class="grande">Este guia é para quem quer um café melhor em casa, sem equipamento caro e sem fórmula mágica.</p>
  <p>A gente escreveu do jeito que conversa no balcão: o que importa, por que importa e o que mudar quando a xícara não sai como você queria. Leia de uma vez ou abra direto na receita do seu filtro.</p></div>
  <ol class="sumario">{"".join(f'<li><span class="num">{a}</span>{b}</li>' for a, b in SUM)}</ol>{rod()}</section>''')

# ---------- 01 ----------
P.append(pagina('01', 'Por que coar', 'Coar é o jeito mais honesto de conhecer um café. A água passa, leva o que o grão tem de bom e deixa o resto no filtro.',
    '<p>No Brasil, o café coado é memória de casa: o coador de pano na cozinha, a garrafa térmica na mesa, o cheiro que acorda todo mundo. O filtro de papel veio depois e deixou a bebida mais limpa. Hoje existem dezenas de suportes, cada um com um jeito de conduzir a água.</p>'
    '<p>O que não mudou é a ideia: <b>água quente atravessando café moído</b>. Quando você entende o que acontece nesse caminho, consegue fazer o mesmo grão ficar mais doce, mais leve, mais encorpado ou mais vibrante, só mexendo em detalhes.</p>'
    '<h3>O Brasil na sua xícara</h3><p>Poucos países têm tanta variedade de café num só território. Mudam a altitude, o clima, a variedade e o jeito de secar o grão, e com isso o sabor vai do chocolate às frutas. Os cafés Benni vêm de lugares diferentes justamente por isso.</p>'
    + dica('Você não precisa de tudo o que existe. Um bom grão, água boa e um pouco de atenção já mudam o seu café de patamar.'), 'melitta'))

# ---------- 02 ----------
ATR = [('Doçura', 'A sensação agradável que lembra caramelo, mel ou fruta madura. É o sinal de um café bem colhido e bem extraído.'),
       ('Acidez', 'O frescor que dá vida à bebida, como numa fruta. Acidez boa é brilhante, nunca azeda.'),
       ('Corpo', 'O peso na boca. Pode ser leve como um chá ou denso e aveludado.'),
       ('Finalização', 'O que fica depois de engolir. Quanto mais longa e agradável, melhor.')]
P.append(pagina('02', 'A xícara que a gente procura', 'Café bom é café em equilíbrio: nenhum sabor grita mais alto que os outros.',
    '<div class="quatro">' + ''.join(f'<div><b>{a}</b><p>{b}</p></div>' for a, b in ATR) + '</div>'
    '<h3>E o seu gosto manda</h3><p>Tem gente que ama café redondo, de chocolate. Tem gente que quer acidez e fruta. Os dois estão certos. O coado perfeito é o que você tem vontade de repetir.</p>'
    '<p>É por isso que a Benni organiza os cafés em linhas de sabor. Comece pela que combina com você e use as barras de <b>corpo, acidez, doçura e intensidade</b> da etiqueta para comparar um número com outro.</p>'
    '<div class="linhas3">' + ''.join(f'<div style="--c:{c}"><i></i><b>{nm}</b><small class="num">{nu}</small><span>{d}</span></div>' for (nm, c, nu), d in zip(LINHAS, ['Tradicionais e equilibrados', 'Vibrantes, com acidez presente', 'Intensos, complexos e licorosos'])) + '</div>'))

# ---------- 03 ----------
FAQ = [('“Café clarinho é café fraco?”', 'Não. A cor vem da torra, não da força. Cafés especiais costumam ter torra mais clara para mostrar o sabor do grão. Força quem decide é a quantidade de café para a água.'),
       ('“Água fervendo queima o café?”', 'Não queima. O grão foi torrado a mais de 200 °C. O que água quente demais faz é acelerar a extração e puxar amargor. Por isso a gente espera um pouquinho depois que ferve.'),
       ('“O papel rouba o sabor?”', 'O papel segura óleo e partículas finas e deixa a xícara mais limpa. O gosto de papel some quando você escalda o filtro antes de usar.'),
       ('“Quanto mais forte, melhor?”', 'Forte demais esconde as notas e cansa a boca. A gente busca equilíbrio, não um soco.'),
       ('“Colher medidora resolve?”', 'Ajuda, mas engana: uma colher de café claro pesa diferente de uma de café escuro. A balança é o jeito de repetir o café que deu certo.')]
P.append(pagina('03', 'Perguntas que sempre chegam', 'As dúvidas que mais ouvimos de quem está começando a coar em casa.',
    '<div class="faq">' + ''.join(f'<div><b>{q}</b><p>{r}</p></div>' for q, r in FAQ) + '</div>'))

# ---------- 04 ----------
P.append(pagina('04', 'O grão: frescor e cuidado', 'Café é alimento. Depois da torra, ele começa a perder aroma devagarzinho, e o ar é quem mais apressa isso.',
    itens([('Data de torra', 'Olhe sempre o “Torrado em” da etiqueta. Os primeiros dias depois da torra ainda soltam muito gás; o auge costuma vir entre a primeira e a quinta semana.'),
           ('Validade', 'A etiqueta Benni traz 6 meses. Depois de algumas semanas o café não estraga, mas vai ficando mais apagado.'),
           ('Como guardar', 'Na própria embalagem, com a válvula, bem fechada, ou num pote que vede. Longe de luz, calor, umidade e cheiros fortes.'),
           ('Geladeira, não', 'Lá dentro o café puxa umidade e cheiro dos outros alimentos. Armário fresco é o melhor lugar.')])
    + '<h3>Em grão ou moído?</h3><p>Moído, o café expõe muito mais superfície ao ar e perde aroma em minutos. Se puder, compre em grão e moa na hora. Se não tiver moedor, peça moído para o seu método (a etiqueta tem o campo “Moído em”) e use em poucas semanas.</p>', 'grao'))

# ---------- 05 ----------
MOAG = [('Clever (imersão)', 'média-grossa', 3.6), ('Chemex', 'média a média-grossa', 3.1), ('Fundo plano', 'média', 2.7), ('Melitta', 'média', 2.5), ('V60', 'média-fina', 2), ('Drip (já vem moído)', 'média-fina', 1.9)]
P.append(pagina('05', 'Torra e moagem', 'A torra desenha o sabor. A moagem decide quanto desse sabor chega até você.',
    '<p><b>Torra.</b> Mais clara mostra acidez, fruta e complexidade. Mais escura traz amargor e deixa os cafés parecidos entre si. Os cafés Benni são torrados entre média e média-alta, para manter doçura sem perder o caráter de cada grão.</p>'
    '<p><b>Moagem.</b> Quanto mais fino, mais rápido a água tira sabor e mais devagar ela escorre. Quanto mais grosso, o contrário. Fino demais amarga; grosso demais fica ralo e azedo.</p>'
    '<h3>Ponto de partida por método</h3><div class="moag">' + ''.join(f'<div><span>{m}</span><span class="barra"><i style="left:{(v-1)/3*100:.0f}%"></i></span><b>{g}</b></div>' for m, g, v in MOAG) + '<div class="esc"><span>fina</span><span>grossa</span></div></div>'
    + dica('Cada moedor tem a sua escala. Anote o número que funcionou para cada café e ajuste dali.'), 'moedor'))

# ---------- 06 ----------
P.append(pagina('06', 'A água', 'Quase tudo o que está na xícara é água. Se ela não é boa para beber, também não é boa para o café.',
    '<p>Use água filtrada ou mineral, sem gosto nem cheiro. Cloro, ferro ou excesso de minerais apagam a doçura e criam gostos estranhos. Água destilada também não serve: sem minerais, ela extrai mal.</p>'
    '<h3>Temperatura</h3><div class="tres">' + ''.join(f'<div{" class=on" if i == 1 else ""}><b class="num">{t}</b><small>{d}</small></div>' for i, (t, d) in enumerate([('abaixo de 90 °C', 'extrai pouco: ralo e azedo'), ('90 a 96 °C', 'a faixa boa para coar'), ('fervendo', 'acelera e pode puxar amargor')])) + '</div>'
    '<p><b>Sem termômetro?</b> Deixe ferver, desligue e espere de 30 segundos a 1 minuto antes de começar. Se a água só “chiou” e ainda não ferveu, está fria demais.</p>'
    + dica('Faça o mesmo café com duas águas minerais diferentes. A diferença na xícara surpreende.', 'Teste em casa'), 'chaleira'))

# ---------- 07 ----------
TAB = [10, 15, 20, 25, 30]
P.append(pagina('07', 'Proporção', 'É a receita-base do seu café: quanto pó para quanta água. É ela que decide se a xícara fica intensa ou leve.',
    '<div class="big"><b class="num">1 : 15</b><span>1 grama de café para 15 gramas de água.<br>Exemplo: <b>20 g de café para 300 g de água</b>.</span></div>'
    '<table class="tab"><thead><tr><th>Café</th><th>1:14 · mais intenso</th><th class="on">1:15 · equilibrado</th><th>1:16 · mais leve</th></tr></thead><tbody>'
    + ''.join(f'<tr><td class="num">{c} g</td><td class="num">{c*14} g</td><td class="num on">{c*15} g</td><td class="num">{c*16} g</td></tr>' for c in TAB) + '</tbody></table>'
    '<p class="nota">Na balança, 1 g de água = 1 ml. Por isso dá para pesar a água direto no suporte.</p>'
    + dica('Prepare o mesmo café em 1:14, 1:15 e 1:16 e prove lado a lado. Você vai entender proporção em cinco minutos.', 'Teste em casa'), 'balanca'))

# ---------- 08 ----------
LP = [('Clássicos', '#FFFFFF', '1·2·3', '1:14 a 1:15', 'Um pouco mais de café realça o corpo e as notas de chocolate e castanha.', 'Se ficar pesado, vá para 1:15.'),
      ('Frutados', '#E07B2C', '4·5·6', '1:15 a 1:16', 'Mais água abre a acidez e deixa a fruta aparecer com clareza.', 'Se a acidez ficar aguda, volte para 1:15 ou moa um tico mais fino.'),
      ('Fermentados', '#6E9E2F', '7·8·9', '1:15 a 1:16', 'São cafés intensos e licorosos. Um pouco mais de água deixa a xícara longa sem cansar.', 'Prove morno: as notas mudam bastante conforme esfria.')]
P.append(pagina('08', 'Cada linha Benni pede um ajuste', 'Sugestões da nossa bancada para começar. Depois, quem manda é o seu paladar.',
    '<div class="lp">' + ''.join(f'<div style="--c:{c}"><div class="lp-c"><i></i><b>{nm}</b><small class="num">{nu}</small></div><div><span class="rot">Comece em</span><b class="num lp-r">{r}</b><p>{a}</p><p class="sub">{b}</p></div></div>' for nm, c, nu, r, a, b in LP) + '</div>'
    + dica('Tem o kit degustação? Prepare um sachê de cada linha no mesmo dia e compare. É o jeito mais rápido de descobrir a sua.')))

# ---------- 09 ----------
KIT = [('filtro', 'Suporte e filtro', 'Essencial', 'Qualquer um serve para começar. Melitta é ótimo e fácil de achar.'),
       ('balanca', 'Balança', 'Faz muita diferença', 'De cozinha, com 1 g de precisão. Com ela você repete o café que deu certo.'),
       ('moedor', 'Moedor', 'Faz muita diferença', 'Prefira o de mós (manual ou elétrico). O de lâminas quebra o grão de forma irregular.'),
       ('chaleira', 'Chaleira de bico fino', 'Ajuda', 'Dá controle no despejo. Sem ela, despeje devagar de uma jarra com bico.'),
       ('termo', 'Termômetro', 'Opcional', 'O truque de esperar depois de ferver resolve na maioria dos dias.'),
       ('relogio', 'Cronômetro', 'Ajuda', 'O do celular serve. Tempo é a forma de saber se a moagem está certa.')]
P.append(pagina('09', 'O que você precisa ter', 'Café bom não depende de equipamento caro. Mas algumas coisas deixam tudo mais fácil de repetir.',
    '<div class="kit">' + ''.join(f'<div><div class="kit-d">{DES[d]}</div><span class="rot">{n}</span><b>{t}</b><p>{x}</p></div>' for d, t, n, x in KIT) + '</div>'))

# ---------- 10 ----------
P.append(pagina('10', 'Dois jeitos de extrair', 'Todo café filtrado nasce de um destes caminhos, ou de uma mistura dos dois.',
    '<div class="dois"><div><div class="dois-d">' + DES['v60'] + '</div><b>Percolação</b><p>A água atravessa o pó e escorre pelo filtro. Como uma chuva fina na terra, ela vai levando o sabor no caminho. O formato do suporte, os furos e a velocidade do despejo mudam o resultado.</p><span class="rot">Melitta · V60 · fundo plano · Chemex</span><p class="sub">Tende a dar xícaras limpas e aromáticas.</p></div>'
    '<div><div class="dois-d">' + DES['clever'] + '</div><b>Imersão</b><p>O pó fica mergulhado na água por um tempo e só depois é separado. Menos técnica de despejo, mais controle pelo relógio.</p><span class="rot">Clever · prensa francesa</span><p class="sub">Tende a dar corpo e é fácil de repetir.</p></div></div>'
    + dica('O Clever junta os dois mundos: fica em imersão e no fim passa por filtro de papel, como um coado.')))

# ---------- 11 ----------
P.append(pagina('11', 'A pré-infusão', 'O primeiro gole de água que o café toma. Parece detalhe, mas é onde a extração começa bem ou começa torta.',
    '<p>Café recém-torrado guarda gás carbônico. Quando a água chega, ele borbulha e o pó “cresce”. Esse gás atrapalha a água de entrar em todos os grãos por igual. A pré-infusão serve para <b>molhar todo o pó de uma vez</b>, para que tudo comece a extrair junto.</p>'
    '<div class="tres"><div><b class="num">2×</b><small>o peso do café em água: o clássico</small></div><div class="on"><b class="num">2 a 3×</b><small>nosso ponto de partida</small></div><div><b class="num">30–45 s</b><small>de espera antes de seguir</small></div></div>'
    '<p>Para 20 g de café, comece com 40 a 60 g de água. Se ficarem pontos secos, dê um giro leve no suporte ou mexa com uma colher. O mais importante não é a regra, é não sobrar pó seco.</p>'
    + dica('Café muito fresco borbulha mais. Café com poucas semanas borbulha menos, e tudo bem.'), 'gota'))

# ---------- 12 ----------
P.append(pagina('12', 'Antes de qualquer receita', 'Cinco hábitos que valem para todos os métodos e evitam a maioria dos problemas.',
    '<ol class="hab">' + ''.join(f'<li><b>{a}</b><span>{b}</span></li>' for a, b in [
        ('Aqueça a água', 'Um pouco a mais do que a receita pede: parte vai para escaldar.'),
        ('Escalde o filtro', 'Molhe o papel com água quente e descarte essa água. Tira o gosto de papel e aquece o suporte e a xícara.'),
        ('Pese e moa', 'Pese o café em grão e moa na hora, na moagem do seu método.'),
        ('Zere a balança', 'Coloque tudo sobre a balança, pó dentro do filtro, e zere. A partir daqui você pesa só a água.'),
        ('Ligue o cronômetro', 'No primeiro despejo. Tempo é a sua régua para ajustar a moagem depois.')]) + '</ol>'
    '<p class="nota">Todas as receitas a seguir partem de 20 g de café para 300 g de água (1:15), cerca de duas xícaras. Para uma só, use a metade de tudo e encurte o tempo em uns 30 segundos.</p>'))

# ---------- receitas ----------
P.append(receita('Melitta', 'Percolação · o clássico brasileiro', 'melitta',
    [('Café', '20 g'), ('Água', '300 g'), ('Moagem', 'média'), ('Temperatura', '93–96 °C'), ('Tempo total', '3:00–3:45')],
    [('0:00', 'Pré-infusão: 50 g de água, molhando todo o pó.'), ('0:40', 'Despeje em círculos até 180 g.'), ('1:20', 'Complete até 300 g, devagar, sem bater na parede do filtro.'), ('~3:30', 'Quando a água escoar, retire o suporte e sirva.')],
    'O Melitta tem poucos furos e escorre devagar. Se passar de 4 minutos e o café amargar, engrosse a moagem.',
    'O suporte que está em quase toda casa brasileira. Simples, generoso e ótimo para os Clássicos.'))
P.append(receita('V60', 'Percolação · cone aberto', 'v60',
    [('Café', '20 g'), ('Água', '300 g'), ('Moagem', 'média-fina'), ('Temperatura', '92–96 °C'), ('Tempo total', '2:45–3:30')],
    [('0:00', 'Pré-infusão: 50 g. Gire o suporte de leve para molhar tudo.'), ('0:40', 'Despeje em círculos até 150 g.'), ('1:15', 'Despeje até 225 g.'), ('1:45', 'Despeje até 300 g e dê um giro leve para nivelar o pó.'), ('~3:00', 'Escoou? Sirva.')],
    'O furo grande deixa a água escorrer rápido. Se o café sair ralo e azedo, moa mais fino ou despeje mais devagar.',
    'Cone com ranhuras em espiral e um furo grande: você controla a velocidade com o despejo. Valoriza aroma e acidez, ótimo para os Frutados.'))
P.append(receita('Fundo plano', 'Percolação · Kalita Wave, April e similares', 'plano',
    [('Café', '20 g'), ('Água', '300 g'), ('Moagem', 'média'), ('Temperatura', '93–96 °C'), ('Tempo total', '3:00–3:30')],
    [('0:00', 'Pré-infusão: 50 g.'), ('0:40', 'Despeje no centro até 120 g.'), ('1:10', 'Até 190 g.'), ('1:40', 'Até 260 g.'), ('2:10', 'Até 300 g. Deixe escoar.')],
    'Despejos curtos e no centro mantêm o leito de café reto. Jogar água na borda do filtro cria atalhos e a xícara perde doçura.',
    'O fundo reto com furos pequenos deixa o leito de café uniforme. Resultado doce e constante, bom para todas as linhas.'))
P.append(receita('Chemex', 'Percolação · filtro grosso', 'chemex',
    [('Café', '25 g'), ('Água', '400 g'), ('Moagem', 'média a média-grossa'), ('Temperatura', '94–96 °C'), ('Tempo total', '4:00–4:30')],
    [('0:00', 'Pré-infusão: 75 g. Lado de três dobras do filtro virado para o bico.'), ('0:45', 'Despeje até 200 g.'), ('1:30', 'Até 300 g.'), ('2:15', 'Até 400 g.'), ('~4:15', 'Retire o filtro e gire a jarra antes de servir.')],
    'O papel grosso pode travar. Se passar muito de 5 minutos, engrosse a moagem; se escorrer rápido demais, afine.',
    'Jarra de vidro com filtro bem mais grosso que o comum. A xícara sai muito limpa e delicada. Linda para os Fermentados.'))
P.append(receita('Clever', 'Imersão com filtro de papel', 'clever',
    [('Café', '20 g'), ('Água', '300 g'), ('Moagem', 'média-grossa'), ('Temperatura', '92–95 °C'), ('Tempo total', '3:00–3:30')],
    [('0:00', 'Com o Clever sobre a mesa (válvula fechada), coloque toda a água e depois o café.'), ('0:15', 'Mexa até não sobrar pó seco e tampe.'), ('2:00', 'Mexa de leve, só para afundar a crosta.'), ('2:30', 'Coloque o Clever sobre a xícara: a válvula abre e o café escorre.'), ('~3:15', 'Escoou? Pronto.')],
    'Água primeiro, café depois: assim o pó não gruda no fundo e não entope o filtro na hora de escoar.',
    'Ótimo para começar: quase não depende da técnica de despejo e repete bem. Corpo e doçura para qualquer linha.'))
P.append(receita('Drip coffee', 'O sachê do kit degustação', 'drip',
    [('Café', '1 sachê'), ('Água', '150–180 g'), ('Moagem', 'já vem pronta'), ('Temperatura', '90–94 °C'), ('Tempo total', '~2:00')],
    [('0:00', 'Abra o sachê na linha pontilhada e apoie as abas na borda da xícara.'), ('0:00', 'Pré-infusão: água só até cobrir o pó. Espere 20 a 30 segundos.'), ('0:30', 'Despeje aos poucos, em três ou quatro vezes, sem deixar transbordar.'), ('~2:00', 'Retire o sachê. Não esprema: isso amarga.')],
    'Xícara funda deixa o sachê mergulhar no café e a bebida pesa. Prefira uma mais baixa ou levante o sachê no fim.',
    'O jeito mais simples de provar um café Benni: no trabalho, na viagem, ou para comparar as três linhas no mesmo dia.'))

# ---------- 13 ----------
ALV = [('Moagem', 'A mais poderosa. Mais fino extrai mais; mais grosso extrai menos.'), ('Proporção', 'Muda a intensidade. Mais café deixa forte; mais água deixa leve.'),
       ('Temperatura', 'Mais quente extrai mais rápido. Use para ajuste fino.'), ('Tempo', 'Na percolação, é consequência da moagem e do despejo. Na imersão, você escolhe.'),
       ('Despejo', 'Fluxo forte e muita agitação mexem no pó e aceleram a extração. Fluxo calmo deixa a xícara mais limpa.')]
P.append(pagina('13', 'As cinco alavancas', 'Receita é ponto de partida. Mudou o moedor, a água ou o café, a xícara muda junto. Saber o que cada alavanca faz vale mais que decorar números.',
    '<ol class="alv">' + ''.join(f'<li><b>{a}</b><span>{b}</span></li>' for a, b in ALV) + '</ol>'
    + dica('Mexa numa alavanca por vez. Se mudar duas de uma vez, você não sabe qual delas resolveu.', 'A regra de ouro')))

# ---------- 14 ----------
DIAG = [('Azedo, ralo, some rápido', 'Extraiu pouco.', 'Moa mais fino, use água mais quente ou capriche na pré-infusão.'),
        ('Amargo, seca a boca', 'Extraiu demais.', 'Moa mais grosso, agite menos ou baixe um pouco a temperatura.'),
        ('Aguado, sem graça', 'Pouco café para a água.', 'Vá de 1:16 para 1:15 ou 1:14.'),
        ('Pesado, cansa', 'Café demais para a água.', 'Vá de 1:14 para 1:15 ou 1:16.'),
        ('Escorreu rápido demais', 'Moagem grossa ou despejo forte.', 'Afine a moagem e despeje mais devagar.'),
        ('Demorou demais', 'Moagem fina ou filtro entupido de pó fino.', 'Engrosse a moagem e mexa menos.')]
P.append(pagina('14', 'O que a xícara está dizendo', 'Prove com atenção: o sabor conta o que aconteceu no filtro. Use como pista, não como lei.',
    '<div class="diag">' + ''.join(f'<div><span class="rot">Ficou…</span><b>{a}</b><p>{b}</p><p class="faz">→ {c}</p></div>' for a, b, c in DIAG) + '</div>'
    + '<p class="nota">Prove de novo quando o café amornar. Muita coisa que passa despercebida bem quente aparece a 50–60 °C.</p>'))

# ---------- 15 ----------
COL = ['Data', 'Café Nº', 'Método', 'Café / água', 'Moagem', 'Tempo', 'Como ficou']
P.append(f'''<section class="pg">{topo()}
  <div class="cab"><div><b class="cn">15</b><h2>Seu caderno de preparo</h2><p class="abre">Anote. Em duas semanas você vai saber exatamente como gosta de cada café.</p></div></div>
  <table class="cad"><thead><tr>{"".join(f"<th>{c}</th>" for c in COL)}</tr></thead><tbody>{"".join("<tr>" + "<td></td>"*len(COL) + "</tr>" for _ in range(12))}</tbody></table>
  <p class="nota">Imprima esta página quantas vezes quiser.</p>{rod()}</section>''')

# ---------- 16 glossário ----------
GLO = [('Acidez', 'Frescor que lembra fruta. Boa quando é brilhante; ruim quando é azeda.'), ('Arábica', 'A espécie de café mais cultivada para cafés especiais: doce, aromática e complexa.'),
       ('Blend', 'Mistura de cafés diferentes num só pacote, como o Benni Nº 1.'), ('Canéfora', 'Espécie também chamada de robusta ou conilon. Traz corpo e mais cafeína.'),
       ('Cereja descascado (CD)', 'Processo em que se tira a casca da fruta e o grão seca com parte da polpa doce.'), ('Corpo', 'Peso e textura da bebida na boca.'),
       ('Doçura', 'Sensação doce que vem dos açúcares do grão maduro, de uma boa torra e de boa extração.'), ('Extração', 'A água dissolvendo o que o café moído tem de sabor e aroma.'),
       ('Fermentação anaeróbica', 'O café fermenta em tanque fechado, sem oxigênio, antes de secar. Dá notas intensas e licorosas, como nos Nº 7, 8 e 9.'),
       ('Finalização', 'O sabor que fica depois de engolir.'), ('Finos', 'Pedacinhos muito pequenos que todo moedor solta. Em excesso, entopem o filtro.'),
       ('Imersão', 'Método em que o pó fica mergulhado na água antes de ser separado.'), ('Natural', 'Processo em que a fruta inteira seca ao sol com o grão dentro.'),
       ('Percolação', 'Método em que a água atravessa o pó e escorre pelo filtro.'), ('Pontuação', 'Nota de 0 a 100 dada por provadores. Acima de 80 é café especial; os Benni ficam entre 85 e 89.'),
       ('Pré-infusão', 'Primeira molhada no pó, para soltar o gás e começar a extração por igual.'), ('Proporção', 'Relação entre café e água, como 1:15.'),
       ('Subextração', 'Quando a água tira pouco do café: ralo e azedo.'), ('Superextração', 'Quando tira demais: amargo e seco.'),
       ('Torra', 'O cozimento do grão verde, que cria cor, aroma e sabor.'), ('Válvula', 'O furinho da embalagem que deixa o gás sair sem deixar o ar entrar.'),
       ('Variedade', 'O “tipo” de planta dentro da espécie, como Catuaí Vermelho ou Rubi.')]
meio = (len(GLO) + 1) // 2
for i, parte in enumerate([GLO[:meio], GLO[meio:]]):
    P.append(f'''<section class="pg">{topo()}
  {'<div class="cab"><div><b class="cn">16</b><h2>Palavras do café</h2><p class="abre">Para ler etiquetas, cardápios e conversar com quem entende sem ficar perdido.</p></div></div>' if i == 0 else '<div class="esp"></div>'}
  <dl class="glo">{"".join(f"<div><dt>{a}</dt><dd>{b}</dd></div>" for a, b in parte)}</dl>{rod()}</section>''')

# ---------- fim ----------
P.append(f'''<section class="pg fim">{topo()}
  <span class="rot ouro">Para terminar</span>
  <h2>O coado perfeito<br><em>é o seu</em></h2>
  <div class="msg"><p>Não tem receita que sirva para todo mundo, e ainda bem. Cada grão tem uma história, cada pessoa tem um paladar, e o caminho entre os dois é feito de xícaras: algumas incríveis, outras que ensinam alguma coisa.</p>
    <p>Prove com calma, anote, mude uma coisa por vez. Errar uma xícara é só o jeito do café dizer qual é o próximo ajuste.</p>
    <p class="assina"><em>Do clássico ao complexo, um café para cada momento.</em><br><span>Família Benni Café</span></p></div>
  <div class="fim-qr"><a href="{SITE}/#/preparo"><span class="qr" data-u="{SITE}/#/preparo"></span><span><b>Como preparar</b><small>vídeos e receitas no site</small></span></a>
    <a href="{SITE}/#/cafes"><span class="qr" data-u="{SITE}/#/cafes"></span><span><b>Nossos cafés</b><small>as três linhas e o kit</small></span></a></div>
  <div class="fim-logo">{LOGO}</div>
  <p class="fim-pe">@bennicafe · contato@bennicafe.com.br · (11) 96194-2708</p>
</section>''')

CSS = open(os.path.join(D, 'coado.css')).read()
html = f'''<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Benni · Coado em casa</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..600;1,9..144,300..600&family=Space+Grotesk:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>{CSS}</style>
<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script></head><body>
{"".join(P)}
<script>document.querySelectorAll('.qr').forEach(e=>{{const q=qrcode(0,'M');q.addData(e.dataset.u);q.make();e.innerHTML=q.createSvgTag({{cellSize:2,margin:0,scalable:true}})}});</script>
</body></html>'''
open(os.path.join(D, 'coado.html'), 'w', encoding='utf-8').write(html)
print('ok', len(P), 'páginas')
