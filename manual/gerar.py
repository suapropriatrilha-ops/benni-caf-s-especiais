# Gera manual.html (A4) com a identidade nova da Benni; o PDF sai pelo Chrome headless.
# Conteúdo: "Manual simplificado de extração" do cliente (BENNI_Manual_Interativo_Versao_2.pdf).
import os
D = os.path.dirname(os.path.abspath(__file__))
LOGO = open(os.path.join(D, 'logo.svg')).read()
LINHAS = [('Clássicos', '#FFFFFF', '1·2·3'), ('Frutados', '#E07B2C', '4·5·6'), ('Fermentados', '#6E9E2F', '7·8·9'), ('Florais', '#4F8FC9', '10·11·12')]
TOTAL = 12
TOPO = '<header class="topo"><span>Benni · Manual de extração</span><span class="tr">' + ''.join('<i style="background:%s"></i>' % c for _, c, _ in LINHAS) + '</span></header>'

def topo(n):
    return TOPO

def rodape(n):
    return f'<footer class="rod"><span>Benni Café Especial · Aprender, preparar, experimentar.</span><span class="num">{n:02d} / {TOTAL-2:02d}</span></footer>'

def dica(t):
    return f'<aside class="dica"><span class="rot">Dica Benni</span><p>{t}</p></aside>'

def itens(l):
    return '<dl class="itens">' + ''.join(f'<div><dt>{a}</dt><dd>{b}</dd></div>' for a, b in l) + '</dl>'

def video(k):
    t, a, u = VID[k]
    return f'<a class="video" href="{u}"><span class="qr" data-u="{u}"></span><div><span class="rot">Vídeo</span><b>{t}</b><small>{a}</small></div></a>'

VID = {
    'extracao': ('Como acontece a extração', 'Starbucks / Thinkingbox', 'https://vimeo.com/192824131'),
    'moagem': ('Moagem e partículas finas', 'Sage / Coffee Grinders', 'https://www.sageappliances.com/uk/en/coffee-journey/tutorials/espresso-tutorials/coffee-grinders.html'),
    'v60': ('V60', 'Johan & Nyström', 'https://www.youtube.com/watch?v=sgoRqWX-4-Q'),
    'origami': ('Origami Wave', 'Brew Coffee Home', 'https://www.youtube.com/watch?v=D-enUtC_i9Q'),
    'switch': ('V60 Switch', 'Hario USA · demonstrações', 'https://www.hario-usa.com/blogs/brewing-demos-and-recipes'),
    'prensa': ('Prensa francesa', 'James Hoffmann', 'https://www.youtube.com/watch?v=st571DYYTR8'),
}

def pagina(n, num, titulo, abre, corpo):
    return f'''<section class="pg">{topo(n)}
  <div class="cab"><b class="cn">{num}</b><div><h2>{titulo}</h2><p class="abre">{abre}</p></div></div>
  <div class="corpo">{corpo}</div>{rodape(n)}</section>'''

P = []
# capa
P.append(f'''<section class="pg capa">
  <div class="capa-logo">{LOGO}</div>
  <div class="capa-txt"><span class="rot">Edição educativa</span>
    <h1>Manual simplificado<br><em>de extração</em></h1>
    <p>Da moagem à xícara: descubra o sabor do café.</p></div>
  <div class="capa-linhas">{"".join(f'<div style="--c:{c}"><i></i><b>{nm}</b><small>{nu}</small></div>' for nm,c,nu in LINHAS)}</div>
  <p class="capa-pe">Do clássico ao complexo, um café para cada momento.</p>
</section>''')

P.append(pagina(1, '01', 'Como acontece a extração', 'A água dissolve e transporta os compostos responsáveis por aromas, sabores e sensações. O segredo é buscar equilíbrio.',
    itens([('Granulometria', 'Moagem fina oferece mais superfície de contato e tende a acelerar a extração. Moagem grossa costuma extrair mais lentamente. Nos filtros, moagem fina demais também pode dificultar o fluxo.'),
           ('Temperatura', 'Água mais quente geralmente acelera a extração. Para filtrados, 90–96 °C é uma boa faixa para iniciar os testes.'),
           ('Tempo de contato', 'Pouco contato pode gerar bebida subextraída; contato excessivo pode destacar amargor e adstringência. O tempo ideal varia conforme o método.')])
    + '<h3>O que percebemos na xícara?</h3><p>Acidez e aromas, doçura, corpo e amargor não surgem em etapas isoladas: vários compostos são extraídos ao mesmo tempo. O equilíbrio depende do grão e da receita.</p>'
    + dica('Altere uma variável por vez e compare. A observação é tão importante quanto a receita.') + video('extracao')))

P.append(pagina(2, '02', 'A proporção entre café e água', 'A proporção define a quantidade de água usada para cada grama de café e influencia principalmente a concentração da bebida.',
    '<h3>O que significa 1:15?</h3><p>Para cada 1 g de café, usamos 15 g de água. Exemplo: 20 g de café + 300 g de água.</p>'
    + '<div class="tres">' + ''.join(f'<div{" class=on" if r==15 else ""}><b class="num">1:{r}</b><span>20 g + {20*r} g</span><small>{d}</small></div>' for r, d in [(14, 'mais concentrado'), (15, 'intermediário'), (16, 'menos concentrado')]) + '</div>'
    + '<h3>Concentração não é extração</h3><p>A proporção também pode alterar a extração, mas uma bebida mais forte não é necessariamente mais bem extraída.</p>'
    + dica('Prepare o mesmo café em 1:14, 1:15 e 1:16. Observe intensidade, doçura, acidez e corpo.')))

P.append(pagina(3, '03', 'Os métodos de extração', 'A principal diferença entre os métodos está na maneira como a água interage com o pó e como a bebida é separada dele.',
    '<div class="metodos">' + ''.join(f'<div><b>{t}</b><p>{a}</p><span class="rot">{e}</span><p class="sub">{r}</p></div>' for t, a, e, r in [
        ('Percolação', 'A água atravessa o café e o filtro.', 'V60 · Origami · Melitta', 'Pode favorecer clareza e definição sensorial.'),
        ('Imersão', 'O pó fica mergulhado na água por determinado tempo.', 'Prensa francesa · Cupping', 'Pode favorecer corpo e preparo consistente.'),
        ('Híbridos', 'Combinam fases de imersão e percolação.', 'V60 Switch', 'Permitem experimentar diferentes perfis.')]) + '</div>'
    + '<h3>Compare na prática</h3><p>Prepare o mesmo grão por percolação e por imersão. Perceba como variam a textura, a acidez e os aromas.</p>'
    + dica('O método não muda o grão, mas pode mudar bastante a forma como percebemos suas características.')))

MOAG = [('Espresso', 'Fina', 1), ('Moka', 'Média-fina', 2), ('V60, Origami e Melitta', 'Média-fina a média', 2.5), ('V60 Switch', 'Média-fina a média-grossa', 3), ('Prensa francesa', 'Média-grossa a grossa', 4.5)]
P.append(pagina(4, '04', 'A importância da moagem', 'Quer mais aroma, sabor e clareza sensorial? Moer o café na hora do preparo é fundamental para preservar seu frescor.',
    '<h3>Por que moer na hora?</h3><p>A moagem amplia a superfície exposta ao ar, liberando aromas e acelerando perdas por volatilização e oxidação.</p>'
    + '<h3>Pontos de partida por método</h3><div class="moag">' + ''.join(f'<div><span>{m}</span><span class="barra"><i style="left:{(v-1)/4*100:.0f}%"></i></span><b>{g}</b></div>' for m, g, v in MOAG) + '<div class="esc"><span>fina</span><span>grossa</span></div></div>'
    + '<h3>Uniformidade e fines</h3><p>Moedores produzem partículas de tamanhos variados. Os <em>fines</em> são partículas muito pequenas que podem dificultar o fluxo e influenciar a extração nos filtros.</p>'
    + dica('Café ácido e pouco doce? Teste moagem mais fina. Café seco ou amargo demais? Teste moagem mais grossa. Os cliques variam entre moedores.') + video('moagem')))

P.append(pagina(5, '05', 'A água no preparo do café', 'A água representa a maior parte de uma xícara de café filtrado. Sua qualidade e temperatura fazem diferença.',
    '<div class="tres">' + ''.join(f'<div{" class=on" if i==1 else ""}><b class="num">{t}</b><small>{d}</small></div>' for i, (t, d) in enumerate([('88–92 °C', 'extração geralmente mais lenta'), ('92–96 °C', 'boa faixa inicial para filtrados'), ('96–100 °C', 'pode acelerar a extração')])) + '</div>'
    + itens([('Torra e temperatura', 'Torras claras frequentemente se beneficiam de temperaturas mais altas. Torras escuras, mais solúveis, podem funcionar bem com temperaturas menores.'),
             ('Qualidade da água', 'Prefira água potável, filtrada, sem odores ou sabores indesejados. Cloro perceptível pode prejudicar a experiência.'),
             ('Minerais', 'Cálcio, magnésio e outros minerais influenciam a extração e a percepção sensorial. Mais minerais não significa necessariamente melhor resultado.')])
    + dica('Faça o mesmo preparo a 90 °C e a 96 °C. Compare acidez, doçura, corpo e amargor.')))

P.append(pagina(6, '06', 'Técnicas de preparo', 'A maneira de despejar e movimentar a água pode modificar a extração, mesmo usando o mesmo café e a mesma moagem.',
    itens([('Pré-infusão', 'Umedeça o pó antes de continuar o preparo. Isso favorece a hidratação e a saída de CO₂. Para 20 g de café, experimente 40–60 g de água por 30–45 segundos.'),
           ('Agitação', 'Movimentar levemente a mistura ajuda a hidratar todo o pó. Excesso de agitação pode deslocar fines e retardar o fluxo.'),
           ('Despejos', 'Podem ser contínuos ou divididos em etapas. Despejos controlados ajudam a distribuir a água e a manter consistência.'),
           ('Leito de café', 'Um leito uniforme pode sugerir boa distribuição, mas sua aparência sozinha não garante uma extração correta.')])
    + dica('Compare duas receitas iguais, agitando levemente apenas uma delas. Prove e registre as diferenças.')))

REC = [('V60', 'Percolação', 'Média-fina', '92–96 °C', '2min45s–3min45s', ['Pré-infusão com 50 g de água por 40 s.', 'Despeje até 150 g.', 'Complete até 300 g.']),
       ('Origami Wave', 'Fundo plano', 'Média', '92–96 °C', '2min30s–3min30s', ['Pré-infusão com 50 g por 40 s.', 'Complete em etapas: 150 g, 225 g e 300 g.']),
       ('V60 Switch', 'Híbrido', 'Média', '92–96 °C', '3–4 min', ['Válvula fechada: 60 g por 40 s.', 'Complete até 150 g.', 'Abra em 1min30s e termine até 300 g com a válvula aberta.']),
       ('Prensa francesa', 'Quebra da crosta', 'Média-grossa', '92–96 °C', '6–7 min', ['Coloque 300 g de água e depois 20 g de café.', 'Mexa suavemente e aguarde 3–4 min.', 'Quebre a crosta e remova a espuma.', 'Espere mais 3 min.', 'Abaixe o êmbolo devagar e sirva sem agitar a borra.'])]
P.append(pagina(7, '07', 'Receitas práticas', 'Ponto de partida comum: 20 g de café e 300 g de água (1:15). Ajuste moagem e temperatura ao seu equipamento.',
    '<div class="recs">' + ''.join(f'<div class="rec"><div class="rc"><b>{n}</b><span class="rot">{t}</span></div><dl><div><dt>Moagem</dt><dd>{m}</dd></div><div><dt>Água</dt><dd>{a}</dd></div><div><dt>Tempo</dt><dd>{tp}</dd></div></dl><ol>{"".join(f"<li>{x}</li>" for x in ps)}</ol></div>' for n, t, m, a, tp, ps in REC) + '</div>'
    + dica('Compare o mesmo café em dois métodos. O objetivo é conhecer o grão, não escolher um vencedor universal.')
    + '<p class="nota">Vídeos das quatro receitas na próxima página.</p>'))

P.append(pagina(8, '08', 'Assista e aprenda', 'Aponte a câmera para o código ou clique no nome do vídeo.',
    '<div class="videos">' + ''.join(video(k) for k in VID) + '</div>'
    + '<p class="nota">Vídeos de terceiros, com créditos aos autores. As receitas Benni podem diferir das demonstrações.</p>'))

P.append(pagina(9, '09', 'Como corrigir sua extração', 'O sabor ajuda a identificar o que ajustar. Use estas sugestões como hipóteses, não como regras absolutas.',
    '<div class="corr">' + ''.join(f'<div><span class="rot">Meu café ficou…</span><b>{t}</b><p>{c}</p><p class="faz">→ {f}</p></div>' for t, c, f in [
        ('Ácido demais e pouco doce', 'Pode indicar subextração.', 'Moagem um pouco mais fina ou temperatura maior.'),
        ('Amargo, seco ou adstringente', 'Pode indicar extração excessiva ou características da torra.', 'Moagem mais grossa ou menor agitação.'),
        ('Fraco ou aguado', 'A bebida está pouco concentrada.', 'Ajuste a proporção, por exemplo de 1:16 para 1:14.'),
        ('Pouca clareza sensorial', 'Vários fatores juntos.', 'Revise moagem, agitação, água e frescor. Prove em diferentes temperaturas.')]) + '</div>'
    + '<h3>Método de aprendizado</h3><p>Mude apenas uma variável por preparo. Registre o ajuste e compare com a receita anterior.</p>'
    + dica('Intensidade não é sinônimo de qualidade. Busque equilíbrio, não apenas força ou amargor.')))

P.append(pagina(10, '10', 'Como degustar e identificar sabores', 'Degustar é aprender a perceber diferenças. Cada grão reúne características da origem, do processamento, da torra e do preparo.',
    '<h3>Os seis atributos</h3><div class="seis">' + ''.join(f'<div><b>{a}</b><p>{d}</p></div>' for a, d in [
        ('Acidez', 'Vivacidade e frescor.'), ('Doçura', 'Equilíbrio e notas como mel ou caramelo.'), ('Corpo', 'Textura e peso na boca.'),
        ('Amargor', 'Pode lembrar cacau e chocolate amargo.'), ('Aromas', 'Notas florais, frutadas e outras.'), ('Finalização', 'Sensações que permanecem após engolir.')]) + '</div>'
    + '<h3>O café muda ao esfriar</h3><p>Quente, libera muitos aromas; morno, pode facilitar a percepção de nuances; mais frio, pode revelar outras características e desequilíbrios.</p>'
    + '<h3>Exercício de degustação</h3><p>Compare dois cafés lado a lado. Identifique primeiro qual é mais ácido, doce, encorpado ou amargo. Depois tente reconhecer aromas específicos. As barras de corpo, acidez e doçura no rótulo de cada café Benni ajudam nesse começo.</p>'
    + dica('Não é necessário identificar todas as notas de imediato. Sua memória sensorial se desenvolve com a prática.')))

PRIN = ['Escolha grãos de qualidade', 'Moa na hora do preparo', 'Ajuste a granulometria', 'Pese café e água', 'Use água de boa qualidade', 'Controle a temperatura', 'Hidrate bem o pó', 'Observe o tempo de contato', 'Experimente e compare', 'Confie no seu paladar']
P.append(f'''<section class="pg fim">{TOPO}
  <span class="rot ouro">Seu guia de bolso</span>
  <h2>Os 10 princípios de um excelente café</h2>
  <ol class="prin">{"".join(f"<li>{x}</li>" for x in PRIN)}</ol>
  <div class="msg"><span class="rot ouro">Uma mensagem da Benni</span>
    <p>Cada grão carrega uma história, uma origem e características únicas. A extração é o momento de revelar tudo isso na xícara.</p>
    <p>Experimente, compare e ajuste. O café perfeito para você vem da prática, da curiosidade e da atenção aos detalhes.</p>
    <p class="assina"><em>Mais do que preparar café, queremos despertar a curiosidade de quem o aprecia.</em></p></div>
  <div class="fim-logo">{LOGO}</div>
  <p class="fim-pe">@bennicafe · contato@bennicafe.com.br · (11) 96194-2708</p>
</section>''')

CSS = open(os.path.join(D, 'manual.css')).read()
html = f'''<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Benni · Manual simplificado de extração</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..600;1,9..144,300..600&family=Space+Grotesk:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>{CSS}</style>
<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script></head><body>
{"".join(P)}
<script>document.querySelectorAll('.qr').forEach(e=>{{const q=qrcode(0,'M');q.addData(e.dataset.u);q.make();e.innerHTML=q.createSvgTag({{cellSize:2,margin:0,scalable:true}})}});</script>
</body></html>'''
open(os.path.join(D, 'manual.html'), 'w', encoding='utf-8').write(html)
print('ok', len(P), 'páginas')
