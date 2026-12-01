-- =====================================================================
-- Benni Cafés · 01 · Estrutura (tabelas, índices, carimbo de alteração)
-- Espelha o que o protótipo (prototipo/index.html) guarda no navegador.
-- Os nomes de coluna seguem os do protótipo, em snake_case, para a
-- troca do localStorage pelo banco não exigir tradução tela por tela.
-- =====================================================================

-- Funções internas ficam fora do schema exposto pela API.
create schema if not exists privado;

-- ---------------------------------------------------------------------
-- Carimbo de "atualizado_em"
-- ---------------------------------------------------------------------
create or replace function privado.carimba_atualizado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Quem entra no painel do dono
-- ---------------------------------------------------------------------
create table public.admins (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  nome      text not null,
  criado_em timestamptz not null default now()
);
comment on table public.admins is 'Contas que entram no painel do dono. Incluir à mão depois de criar o usuário no Auth.';

-- ---------------------------------------------------------------------
-- Catálogo
-- ---------------------------------------------------------------------
create table public.produtores (
  id            text primary key check (id ~ '^[a-z0-9-]+$'),
  nome          text not null,
  fazenda       text not null default '',
  cidade        text not null default '',
  historia      text not null default '',
  foto          text,
  ordem         int  not null default 0,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table public.cafes (
  -- id curto e legível (n1, n4, kit-drip): aparece no endereço da página
  -- do café e dentro do QR impresso na embalagem. Não trocar depois de impresso.
  id            text primary key check (id ~ '^[a-z0-9-]+$'),
  nome          text not null check (length(trim(nome)) > 0),
  perfil        text not null check (perfil in ('classicos', 'frutados', 'fermentados', 'kit', 'drip')),
  produtor_id   text references public.produtores (id) on delete set null,
  regiao        text not null default '',
  altitude      text not null default '',
  variedade     text not null default '',
  processo      text not null default '',
  torra         text not null default '',
  sca           smallint check (sca between 80 and 100),
  notas         text[] not null default '{}',
  descricao     text not null default '',
  unidade       text,                                  -- "sachê de 10 g" etc.; nulo = pacote
  preco         numeric(10,2) not null check (preco >= 0),  -- preço do tamanho padrão (250 g) ou da unidade
  precos        jsonb check (precos is null or jsonb_typeof(precos) = 'object'),  -- {"50": 12.22, "250": 46.67, ...}
  ficha         jsonb,                                 -- tipo, subtítulo, origens e barras de perfil
  foto          text,
  cor           text not null default '#C9A46A' check (cor ~ '^#[0-9A-Fa-f]{6}$'),
  -- Saldo de pacotes. NÃO se edita direto: é a soma de estoque_movimentos,
  -- mantida pelo gatilho do arquivo 03. Pode ficar NEGATIVO de propósito:
  -- um pagamento confirmado depois que o café acabou não é recusado, e o
  -- dono vê "faltam N pacotes" em vez de um zero que esconde a venda.
  -- A venda lançada à mão no painel continua barrando sem saldo.
  estoque       int  not null default 0,
  ativo         boolean not null default false,        -- publicado no site
  destaque      boolean not null default false,        -- aparece no início
  ordem         int  not null default 0,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index cafes_produtor_idx on public.cafes (produtor_id);

-- Planos do clube (o clube está desligado no site, mas o painel já tem a tela)
create table public.planos (
  id            text primary key check (id in ('surpresa', 'sempre')),
  nome          text not null,
  descricao     text not null default '',
  precos        jsonb not null check (jsonb_typeof(precos) = 'object'),  -- {"1": 69.9, "2": 129.9}
  ativo         boolean not null default true,
  atualizado_em timestamptz not null default now()
);

-- Textos e contatos do site: uma linha só.
create table public.conteudo_site (
  id            smallint primary key default 1 check (id = 1),
  dados         jsonb not null default '{}'::jsonb,   -- heroTitulo, aviso, depoimentos, whatsapp, instagram...
  frete_gratis  numeric(10,2) not null default 200 check (frete_gratis >= 0),  -- regra de dinheiro: fica em coluna, não no jsonb
  atualizado_em timestamptz not null default now()
);

create table public.cafe_do_mes (
  mes          date primary key check (extract(day from mes) = 1),  -- sempre o dia 1 do mês
  cafe_id      text not null references public.cafes (id) on delete restrict,
  definido_em  timestamptz not null default now()
);
create index cafe_do_mes_cafe_idx on public.cafe_do_mes (cafe_id);

create table public.instagram_posts (
  id            uuid primary key default gen_random_uuid(),
  img           text not null,
  legenda       text not null default '',
  link          text,
  cafe_id       text references public.cafes (id) on delete set null,
  no_site       boolean not null default true,
  data          date not null default current_date,
  ordem         int  not null default 0,
  criado_em     timestamptz not null default now()
);
create index instagram_posts_cafe_idx on public.instagram_posts (cafe_id);

-- ---------------------------------------------------------------------
-- Clientes
-- ---------------------------------------------------------------------
create table public.clientes (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid unique references auth.users (id) on delete set null,  -- preenchido quando a pessoa cria conta
  nome          text not null check (length(trim(nome)) > 0),
  email         text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  telefone      text,
  instagram     text,
  cpf           text check (cpf is null or cpf ~ '^[0-9]{11}$'),  -- só dígitos
  origem        text not null default 'site'
                check (origem in ('site', 'instagram', 'whatsapp', 'feira', 'loja', 'indicacao', 'embalagem')),
  cidade        text not null default '',
  uf            text not null default '' check (uf = '' or uf ~ '^[A-Z]{2}$'),
  cep           text not null default '',
  endereco      text not null default '',
  obs           text not null default '',              -- anotação do dono; o cliente nunca vê
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint clientes_um_contato check (coalesce(email, telefone, instagram) is not null)
);
create unique index clientes_email_unico on public.clientes (lower(email)) where email is not null;
create index clientes_telefone_idx on public.clientes (regexp_replace(telefone, '\D', '', 'g')) where telefone is not null;

-- ---------------------------------------------------------------------
-- Cupons
-- ---------------------------------------------------------------------
create table public.cupons (
  codigo     text primary key check (codigo ~ '^[A-Z0-9]+$'),
  tipo       text not null check (tipo in ('%', 'R$')),
  valor      numeric(10,2) not null check (valor > 0),
  validade   timestamptz,                               -- nulo = sem data para vencer
  limite     int check (limite is null or limite > 0),  -- nulo = sem limite
  usos       int not null default 0 check (usos >= 0),
  ativo      boolean not null default true,
  primeira   boolean not null default false,            -- só na 1ª compra do e-mail
  embalagem  boolean not null default false,            -- vale no pagamento pelo QR da embalagem
  criado_em  timestamptz not null default now(),
  constraint cupons_porcentagem_ate_100 check (tipo <> '%' or valor <= 100)
);

-- ---------------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------------
create table public.pedidos (
  id               bigint generated always as identity (start with 1001) primary key,
  cliente_id       uuid not null references public.clientes (id) on delete restrict,
  status           text not null default 'aguardando'
                   check (status in ('aguardando', 'pago', 'torrando', 'enviado', 'entregue', 'cancelado')),
  origem           text not null default 'avulso'
                   check (origem in ('avulso', 'clube', 'embalagem', 'embalagem-extra')),
  pagamento        text check (pagamento in ('Pix', 'Cartão')),
  subtotal         numeric(10,2) not null default 0 check (subtotal >= 0),
  desconto         numeric(10,2) not null default 0 check (desconto >= 0),
  frete            numeric(10,2) not null default 0 check (frete >= 0),
  total            numeric(10,2) not null default 0 check (total >= 0),
  cupom_codigo     text references public.cupons (codigo) on delete set null on update cascade,
  rastreio         text not null default '',
  entrega          jsonb not null default '{}'::jsonb,  -- foto do endereço no momento da compra (nome, cep, cidade, rua)
  assinatura_id    uuid,                                -- FK criada abaixo, depois de assinaturas
  mp_pagamento_id  text unique,                         -- id do pagamento no Mercado Pago (fase 2)
  pago_em          timestamptz,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);
create index pedidos_cliente_idx on public.pedidos (cliente_id);
create index pedidos_status_idx  on public.pedidos (status, criado_em desc);
create index pedidos_cupom_idx   on public.pedidos (cupom_codigo) where cupom_codigo is not null;

create table public.pedido_itens (
  id          bigint generated always as identity primary key,
  pedido_id   bigint not null references public.pedidos (id) on delete cascade,
  cafe_id     text   not null references public.cafes (id) on delete restrict,
  qtd         int    not null check (qtd > 0),
  peso        smallint check (peso is null or peso > 0),   -- gramas; nulo em kit e drip
  moagem      text not null default 'Em grão',
  sabor_id    text references public.cafes (id) on delete restrict,  -- o sabor escolhido do drip
  preco_unit  numeric(10,2) not null check (preco_unit >= 0)
);
create index pedido_itens_pedido_idx on public.pedido_itens (pedido_id);
create index pedido_itens_cafe_idx   on public.pedido_itens (cafe_id);
create index pedido_itens_sabor_idx  on public.pedido_itens (sabor_id) where sabor_id is not null;

-- ---------------------------------------------------------------------
-- Clube de assinatura (desligado no site por enquanto)
-- ---------------------------------------------------------------------
create table public.assinaturas (
  id                 uuid primary key default gen_random_uuid(),
  cliente_id         uuid not null references public.clientes (id) on delete restrict,
  plano_id           text not null references public.planos (id) on delete restrict,
  qtd                smallint not null check (qtd in (1, 2)),
  cafe_id            text references public.cafes (id) on delete restrict,  -- só no "Meu café de sempre"
  moagem             text not null default 'Em grão',
  situacao           text not null default 'ativa' check (situacao in ('ativa', 'pausada', 'pendente', 'cancelada')),
  proxima            date,
  mp_preapproval_id  text unique,                      -- assinatura no Mercado Pago (fase 3)
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  constraint assinaturas_cafe_no_sempre check (plano_id <> 'sempre' or cafe_id is not null)
);
create index assinaturas_cliente_idx on public.assinaturas (cliente_id);
create index assinaturas_cafe_idx    on public.assinaturas (cafe_id) where cafe_id is not null;
create index assinaturas_plano_idx   on public.assinaturas (plano_id);

alter table public.pedidos
  add constraint pedidos_assinatura_fk foreign key (assinatura_id) references public.assinaturas (id) on delete set null;
create index pedidos_assinatura_idx on public.pedidos (assinatura_id) where assinatura_id is not null;

-- ---------------------------------------------------------------------
-- Avise-me quando voltar
-- ---------------------------------------------------------------------
create table public.avise_me (
  id          bigint generated always as identity primary key,
  cafe_id     text not null references public.cafes (id) on delete cascade,
  email       text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  criado_em   timestamptz not null default now(),
  avisado_em  timestamptz
);
create unique index avise_me_unico on public.avise_me (cafe_id, lower(email));

-- ---------------------------------------------------------------------
-- Financeiro: vendas fora do site e despesas
-- (os pedidos do site entram no financeiro sozinhos, pela tabela pedidos)
-- ---------------------------------------------------------------------
create table public.lancamentos (
  id          uuid primary key default gen_random_uuid(),
  data        date not null default current_date,
  tipo        text not null check (tipo in ('entrada', 'saida')),
  canal       text check (canal in ('site', 'clube', 'instagram', 'whatsapp', 'feira', 'loja', 'outro')),
  categoria   text,
  cliente_id  uuid references public.clientes (id) on delete set null,
  nome        text not null default '',               -- quem comprou, quando não é cliente cadastrado
  itens       jsonb not null default '[]'::jsonb check (jsonb_typeof(itens) = 'array'),  -- [{"cafe_id":"n4","qtd":2}]
  valor       numeric(10,2) not null check (valor >= 0),
  pagamento   text check (pagamento in ('Pix', 'Dinheiro', 'Cartão')),
  descricao   text not null default '',
  resumo      boolean not null default false,          -- lançamento-resumo de um mês inteiro
  criado_em   timestamptz not null default now(),
  criado_por  uuid default auth.uid() references auth.users (id) on delete set null,
  constraint lancamentos_tipo_coerente check (
    (tipo = 'entrada' and canal is not null) or (tipo = 'saida' and categoria is not null)
  )
);
create index lancamentos_data_idx    on public.lancamentos (data desc);
create index lancamentos_cliente_idx on public.lancamentos (cliente_id) where cliente_id is not null;
create index lancamentos_autor_idx   on public.lancamentos (criado_por);

-- ---------------------------------------------------------------------
-- Estoque: toda entrada e saída de pacotes. O saldo em cafes.estoque é a soma.
-- ---------------------------------------------------------------------
create table public.estoque_movimentos (
  id             bigint generated always as identity primary key,
  cafe_id        text not null references public.cafes (id) on delete cascade,
  qtd            int  not null check (qtd <> 0),        -- positivo entra, negativo sai
  motivo         text not null check (length(trim(motivo)) > 0),  -- Torra, Ajuste, Venda no site, Pedido cancelado...
  ref            text not null default '',
  pedido_id      bigint references public.pedidos (id) on delete set null,
  lancamento_id  uuid   references public.lancamentos (id) on delete set null,
  criado_em      timestamptz not null default now(),
  criado_por     uuid default auth.uid() references auth.users (id) on delete set null
);
create index estoque_mov_cafe_idx       on public.estoque_movimentos (cafe_id, criado_em desc);
create index estoque_mov_pedido_idx     on public.estoque_movimentos (pedido_id) where pedido_id is not null;
create index estoque_mov_lancamento_idx on public.estoque_movimentos (lancamento_id) where lancamento_id is not null;
create index estoque_mov_autor_idx      on public.estoque_movimentos (criado_por);

-- ---------------------------------------------------------------------
-- Carimbos
-- ---------------------------------------------------------------------
create trigger produtores_atualizado    before update on public.produtores    for each row execute function privado.carimba_atualizado();
create trigger cafes_atualizado         before update on public.cafes         for each row execute function privado.carimba_atualizado();
create trigger planos_atualizado        before update on public.planos        for each row execute function privado.carimba_atualizado();
create trigger conteudo_site_atualizado before update on public.conteudo_site for each row execute function privado.carimba_atualizado();
create trigger clientes_atualizado      before update on public.clientes      for each row execute function privado.carimba_atualizado();
create trigger pedidos_atualizado       before update on public.pedidos       for each row execute function privado.carimba_atualizado();
create trigger assinaturas_atualizado   before update on public.assinaturas   for each row execute function privado.carimba_atualizado();
