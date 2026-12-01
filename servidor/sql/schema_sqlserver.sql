-- =====================================================================
-- Plataforma de passeios (SaaS) – Microsoft SQL Server 2016+
-- Banco: manager. Todas as tabelas da plataforma começam com "guiat_"
-- e o script só cria/apaga tabelas com esse prefixo (as do sistema não são tocadas).
--   sqlcmd -S localhost -U realbras -d manager -i schema_sqlserver.sql
-- ATENÇÃO: o script APAGA e recria as tabelas guiat_*. Use só na instalação.
-- =====================================================================
SET NOCOUNT ON;
GO

DROP TABLE IF EXISTS dbo.guiat_notas;
DROP TABLE IF EXISTS dbo.guiat_agenda;
DROP TABLE IF EXISTS dbo.guiat_reservas;
DROP TABLE IF EXISTS dbo.guiat_orcamento_item_extras;
DROP TABLE IF EXISTS dbo.guiat_orcamento_itens;
DROP TABLE IF EXISTS dbo.guiat_orcamentos;
DROP TABLE IF EXISTS dbo.guiat_passeio_extras;
DROP TABLE IF EXISTS dbo.guiat_passeio_opcoes;
DROP TABLE IF EXISTS dbo.guiat_passeios;
DROP TABLE IF EXISTS dbo.guiat_categorias;
DROP TABLE IF EXISTS dbo.guiat_clientes;
DROP TABLE IF EXISTS dbo.guiat_usuarios;
DROP TABLE IF EXISTS dbo.guiat_empresas;
GO

-- ---------------------------------------------------------------------
-- Empresas (cada cliente do SaaS: Severino Tour e os próximos)
-- ---------------------------------------------------------------------
CREATE TABLE dbo.guiat_empresas (
  id              INT IDENTITY(1,1) CONSTRAINT guiat_pk_empresas PRIMARY KEY,
  slug            VARCHAR(40)   NOT NULL CONSTRAINT guiat_uq_empresas_slug UNIQUE,     -- endereço: site.com.br/?e=slug
  nome            NVARCHAR(120) NOT NULL,
  whatsapp        VARCHAR(20)   NOT NULL,                                       -- recebe os orçamentos (DDI+DDD+número)
  instagram       VARCHAR(60)   NULL,
  cidade_base     NVARCHAR(80)  NULL,                                           -- de onde saem os passeios
  frase_capa      NVARCHAR(300) NULL,
  sobre           NVARCHAR(1000) NULL,
  logo            NVARCHAR(255) NULL,
  imagem_capa     NVARCHAR(255) NULL,
  codigo_prefixo  VARCHAR(4)    NOT NULL,                                       -- ex.: SEV -> códigos SEV-7K3F9
  nota_titulo          NVARCHAR(150)  NULL,      -- nome no topo da nota
  nota_titular         NVARCHAR(150)  NULL,      -- razão social / titular
  nota_documento       VARCHAR(30)    NULL,      -- CNPJ ou CPF
  nota_endereco        NVARCHAR(200)  NULL,
  nota_cidade          NVARCHAR(80)   NULL,      -- usada em "Cidade, data"
  nota_cep             VARCHAR(10)    NULL,
  nota_email           NVARCHAR(150)  NULL,
  nota_telefone        VARCHAR(20)    NULL,
  nota_facebook        NVARCHAR(80)   NULL,
  nota_responsavel     NVARCHAR(120)  NULL,      -- quem assina
  nota_meios_pagamento NVARCHAR(300)  NULL,
  nota_condicoes       NVARCHAR(1000) NULL,      -- sinal, cancelamento etc.
  nota_numero_inicial  INT            NOT NULL CONSTRAINT guiat_df_emp_nota_ini DEFAULT 1,
  ativo           BIT           NOT NULL CONSTRAINT guiat_df_emp_ativo DEFAULT 1,
  created_at      DATETIME2(0)  NOT NULL CONSTRAINT guiat_df_emp_created DEFAULT SYSDATETIME()
);

-- Quem acessa os painéis: administrador da plataforma e usuários das empresas
CREATE TABLE dbo.guiat_usuarios (
  id              INT IDENTITY(1,1) CONSTRAINT guiat_pk_usuarios PRIMARY KEY,
  empresa_id      INT NULL CONSTRAINT guiat_fk_usu_empresa REFERENCES dbo.guiat_empresas(id),
  nome            NVARCHAR(120) NOT NULL,
  login           VARCHAR(60)   NOT NULL CONSTRAINT guiat_uq_usuarios_login UNIQUE,
  senha_hash      VARCHAR(255)  NOT NULL,
  papel           VARCHAR(10)   NOT NULL CONSTRAINT guiat_ck_usu_papel CHECK (papel IN ('admin','empresa')),
  trocar_senha    BIT           NOT NULL CONSTRAINT guiat_df_usu_trocar DEFAULT 1,
  ativo           BIT           NOT NULL CONSTRAINT guiat_df_usu_ativo DEFAULT 1,
  ultimo_acesso   DATETIME2(0)  NULL,
  created_at      DATETIME2(0)  NOT NULL CONSTRAINT guiat_df_usu_created DEFAULT SYSDATETIME(),
  CONSTRAINT guiat_ck_usu_empresa CHECK (papel = 'admin' OR empresa_id IS NOT NULL)
);

-- Clientes finais (turistas). Uma conta serve para todas as empresas.
CREATE TABLE dbo.guiat_clientes (
  id              INT IDENTITY(1,1) CONSTRAINT guiat_pk_clientes PRIMARY KEY,
  nome            NVARCHAR(120) NOT NULL,
  whatsapp        VARCHAR(20)   NOT NULL CONSTRAINT guiat_uq_clientes_whatsapp UNIQUE,
  email           NVARCHAR(150) NULL,
  senha_hash      VARCHAR(255)  NOT NULL,
  ultimo_acesso   DATETIME2(0)  NULL,
  created_at      DATETIME2(0)  NOT NULL CONSTRAINT guiat_df_cli_created DEFAULT SYSDATETIME()
);
GO

-- ---------------------------------------------------------------------
-- Catálogo de cada empresa
-- ---------------------------------------------------------------------
-- Categorias de serviço de cada empresa (ex.: Passeios privativos, Passeios coletivos)
CREATE TABLE dbo.guiat_categorias (
  id          INT IDENTITY(1,1) CONSTRAINT guiat_pk_categorias PRIMARY KEY,
  empresa_id  INT NOT NULL CONSTRAINT guiat_fk_cat_empresa REFERENCES dbo.guiat_empresas(id),
  nome        NVARCHAR(80)  NOT NULL,
  descricao   NVARCHAR(300) NULL,
  ordem       SMALLINT      NOT NULL CONSTRAINT guiat_df_cat_ordem DEFAULT 0,
  ativo       BIT           NOT NULL CONSTRAINT guiat_df_cat_ativo DEFAULT 1
);
CREATE INDEX guiat_ix_cat_empresa ON dbo.guiat_categorias(empresa_id, ativo, ordem);

CREATE TABLE dbo.guiat_passeios (
  id            INT IDENTITY(1,1) CONSTRAINT guiat_pk_passeios PRIMARY KEY,
  empresa_id    INT NOT NULL CONSTRAINT guiat_fk_pas_empresa REFERENCES dbo.guiat_empresas(id),
  categoria_id  INT NULL CONSTRAINT guiat_fk_pas_categoria REFERENCES dbo.guiat_categorias(id),
  nome          NVARCHAR(120) NOT NULL,
  regiao        NVARCHAR(60)  NOT NULL,
  imagem        NVARCHAR(255) NULL,
  tipo_cobranca VARCHAR(10)   NOT NULL CONSTRAINT guiat_df_pas_tipo DEFAULT 'veiculo'
                CONSTRAINT guiat_ck_pas_tipo CHECK (tipo_cobranca IN ('veiculo','buggy','pessoa')),
                -- veiculo: preço da opção (carro) | buggy: preço x nº de veículos (capacidade) | pessoa: preço x pessoas
  inclui        NVARCHAR(MAX) NULL,      -- um item por linha
  observacoes   NVARCHAR(1000) NULL,
  ordem         SMALLINT      NOT NULL CONSTRAINT guiat_df_pas_ordem DEFAULT 0,
  ativo         BIT           NOT NULL CONSTRAINT guiat_df_pas_ativo DEFAULT 1,
  created_at    DATETIME2(0)  NOT NULL CONSTRAINT guiat_df_pas_created DEFAULT SYSDATETIME()
);
CREATE INDEX guiat_ix_pas_empresa ON dbo.guiat_passeios(empresa_id, ativo, ordem);

CREATE TABLE dbo.guiat_passeio_opcoes (
  id          INT IDENTITY(1,1) CONSTRAINT guiat_pk_passeio_opcoes PRIMARY KEY,
  passeio_id  INT NOT NULL CONSTRAINT guiat_fk_opc_passeio REFERENCES dbo.guiat_passeios(id) ON DELETE CASCADE,
  rotulo      NVARCHAR(120) NOT NULL,
  capacidade  TINYINT       NOT NULL,
  preco       DECIMAL(10,2) NOT NULL,
  ordem       SMALLINT      NOT NULL CONSTRAINT guiat_df_opc_ordem DEFAULT 0,
  ativo       BIT           NOT NULL CONSTRAINT guiat_df_opc_ativo DEFAULT 1
);

CREATE TABLE dbo.guiat_passeio_extras (
  id          INT IDENTITY(1,1) CONSTRAINT guiat_pk_passeio_extras PRIMARY KEY,
  passeio_id  INT NOT NULL CONSTRAINT guiat_fk_ext_passeio REFERENCES dbo.guiat_passeios(id) ON DELETE CASCADE,
  nome        NVARCHAR(120) NOT NULL,
  preco       DECIMAL(10,2) NOT NULL,            -- por pessoa
  ordem       SMALLINT      NOT NULL CONSTRAINT guiat_df_ext_ordem DEFAULT 0,
  ativo       BIT           NOT NULL CONSTRAINT guiat_df_ext_ativo DEFAULT 1
);
GO

-- ---------------------------------------------------------------------
-- Orçamentos (gerados quando o cliente envia pelo WhatsApp)
-- ---------------------------------------------------------------------
CREATE TABLE dbo.guiat_orcamentos (
  id               INT IDENTITY(1,1) CONSTRAINT guiat_pk_orcamentos PRIMARY KEY,
  empresa_id       INT NOT NULL CONSTRAINT guiat_fk_orc_empresa REFERENCES dbo.guiat_empresas(id),
  cliente_id       INT NULL CONSTRAINT guiat_fk_orc_cliente REFERENCES dbo.guiat_clientes(id),   -- NULL = enviado sem cadastro
  codigo           VARCHAR(12)   NOT NULL CONSTRAINT guiat_uq_orc_codigo UNIQUE,
  cliente_nome     NVARCHAR(120) NOT NULL,
  cliente_whatsapp VARCHAR(20)   NOT NULL,
  hospedagem       NVARCHAR(150) NULL,
  observacoes      NVARCHAR(1000) NULL,
  total_estimado   DECIMAL(10,2) NOT NULL CONSTRAINT guiat_df_orc_total DEFAULT 0,
  tem_sob_consulta BIT           NOT NULL CONSTRAINT guiat_df_orc_consulta DEFAULT 0,
  status           VARCHAR(12)   NOT NULL CONSTRAINT guiat_df_orc_status DEFAULT 'enviado'
                   CONSTRAINT guiat_ck_orc_status CHECK (status IN ('enviado','confirmado','cancelado')),
  created_at       DATETIME2(0)  NOT NULL CONSTRAINT guiat_df_orc_created DEFAULT SYSDATETIME(),
  updated_at       DATETIME2(0)  NULL
);
CREATE INDEX guiat_ix_orc_empresa ON dbo.guiat_orcamentos(empresa_id, created_at);
CREATE INDEX guiat_ix_orc_cliente ON dbo.guiat_orcamentos(cliente_id, created_at);

CREATE TABLE dbo.guiat_orcamento_itens (
  id            INT IDENTITY(1,1) CONSTRAINT guiat_pk_orcamento_itens PRIMARY KEY,
  orcamento_id  INT NOT NULL CONSTRAINT guiat_fk_item_orc REFERENCES dbo.guiat_orcamentos(id) ON DELETE CASCADE,
  passeio_id    INT NULL CONSTRAINT guiat_fk_item_passeio REFERENCES dbo.guiat_passeios(id),
  passeio_nome  NVARCHAR(120) NOT NULL,
  data_passeio  DATE NULL,
  pessoas       TINYINT NOT NULL,
  opcao_id      INT NULL CONSTRAINT guiat_fk_item_opcao REFERENCES dbo.guiat_passeio_opcoes(id),
  opcao_rotulo  NVARCHAR(120) NULL,
  qtd_veiculos  TINYINT NOT NULL CONSTRAINT guiat_df_item_qtd DEFAULT 1,
  valor_base    DECIMAL(10,2) NOT NULL CONSTRAINT guiat_df_item_base DEFAULT 0,
  sob_consulta  BIT NOT NULL CONSTRAINT guiat_df_item_consulta DEFAULT 0,
  subtotal      DECIMAL(10,2) NOT NULL CONSTRAINT guiat_df_item_sub DEFAULT 0
);
CREATE INDEX guiat_ix_item_orc ON dbo.guiat_orcamento_itens(orcamento_id);

CREATE TABLE dbo.guiat_orcamento_item_extras (
  id          INT IDENTITY(1,1) CONSTRAINT guiat_pk_orcamento_item_extras PRIMARY KEY,
  item_id     INT NOT NULL CONSTRAINT guiat_fk_ie_item REFERENCES dbo.guiat_orcamento_itens(id) ON DELETE CASCADE,
  extra_id    INT NULL CONSTRAINT guiat_fk_ie_extra REFERENCES dbo.guiat_passeio_extras(id),
  nome        NVARCHAR(120) NOT NULL,
  preco_unit  DECIMAL(10,2) NOT NULL,
  quantidade  TINYINT NOT NULL,
  subtotal    DECIMAL(10,2) NOT NULL
);
CREATE INDEX guiat_ix_ie_item ON dbo.guiat_orcamento_item_extras(item_id);
GO

-- ---------------------------------------------------------------------
-- Reserva (orçamento fechado) e agenda do guia
-- ---------------------------------------------------------------------
CREATE TABLE dbo.guiat_reservas (
  id                INT IDENTITY(1,1) CONSTRAINT guiat_pk_reservas PRIMARY KEY,
  empresa_id        INT NOT NULL CONSTRAINT guiat_fk_res_empresa REFERENCES dbo.guiat_empresas(id),
  orcamento_id      INT NOT NULL CONSTRAINT guiat_fk_res_orc REFERENCES dbo.guiat_orcamentos(id) CONSTRAINT guiat_uq_res_orc UNIQUE,
  forma_pagamento   VARCHAR(20)   NOT NULL CONSTRAINT guiat_ck_res_forma
                    CHECK (forma_pagamento IN ('pix','cartao_credito','cartao_debito','dinheiro','transferencia','misto')),
  parcelas          TINYINT       NOT NULL CONSTRAINT guiat_df_res_parc DEFAULT 1,
  valor_orcado      DECIMAL(10,2) NOT NULL,
  desconto          DECIMAL(10,2) NOT NULL CONSTRAINT guiat_df_res_desc DEFAULT 0,
  acrescimo         DECIMAL(10,2) NOT NULL CONSTRAINT guiat_df_res_acres DEFAULT 0,   -- ex.: itens sob consulta
  valor_final       DECIMAL(10,2) NOT NULL,
  valor_pago        DECIMAL(10,2) NOT NULL CONSTRAINT guiat_df_res_pago DEFAULT 0,    -- sinal ou total já recebido
  status_pagamento  VARCHAR(12)   NOT NULL CONSTRAINT guiat_df_res_stpg DEFAULT 'pendente'
                    CONSTRAINT guiat_ck_res_stpg CHECK (status_pagamento IN ('pendente','sinal_pago','pago')),
  observacoes       NVARCHAR(1000) NULL,
  usuario_id        INT NULL CONSTRAINT guiat_fk_res_usuario REFERENCES dbo.guiat_usuarios(id),
  created_at        DATETIME2(0)  NOT NULL CONSTRAINT guiat_df_res_created DEFAULT SYSDATETIME()
);
CREATE INDEX guiat_ix_res_empresa ON dbo.guiat_reservas(empresa_id, created_at);

CREATE TABLE dbo.guiat_agenda (
  id                INT IDENTITY(1,1) CONSTRAINT guiat_pk_agenda PRIMARY KEY,
  empresa_id        INT NOT NULL CONSTRAINT guiat_fk_ag_empresa REFERENCES dbo.guiat_empresas(id),
  reserva_id        INT NOT NULL CONSTRAINT guiat_fk_ag_reserva REFERENCES dbo.guiat_reservas(id) ON DELETE CASCADE,
  orcamento_item_id INT NULL CONSTRAINT guiat_fk_ag_item REFERENCES dbo.guiat_orcamento_itens(id),
  data_passeio      DATE          NOT NULL,
  hora_saida        VARCHAR(5)    NULL,             -- HH:MM
  passeio_nome      NVARCHAR(120) NOT NULL,
  cliente_nome      NVARCHAR(120) NOT NULL,
  cliente_whatsapp  VARCHAR(20)   NOT NULL,
  pessoas           TINYINT       NOT NULL,
  local_embarque    NVARCHAR(150) NULL,
  status            VARCHAR(12)   NOT NULL CONSTRAINT guiat_df_ag_status DEFAULT 'agendado'
                    CONSTRAINT guiat_ck_ag_status CHECK (status IN ('agendado','realizado','cancelado')),
  observacoes       NVARCHAR(500) NULL,
  created_at        DATETIME2(0)  NOT NULL CONSTRAINT guiat_df_ag_created DEFAULT SYSDATETIME()
);
CREATE INDEX guiat_ix_ag_empresa_data ON dbo.guiat_agenda(empresa_id, data_passeio);

-- Notas de serviço (uma por reserva; numeração por empresa e ano: 081-2026)
CREATE TABLE dbo.guiat_notas (
  id                INT IDENTITY(1,1) CONSTRAINT guiat_pk_notas PRIMARY KEY,
  empresa_id        INT NOT NULL CONSTRAINT guiat_fk_nota_empresa REFERENCES dbo.guiat_empresas(id),
  reserva_id        INT NOT NULL CONSTRAINT guiat_fk_nota_reserva REFERENCES dbo.guiat_reservas(id) CONSTRAINT guiat_uq_nota_reserva UNIQUE,
  numero            INT NOT NULL,
  ano               SMALLINT NOT NULL,
  cliente_nome      NVARCHAR(150) NOT NULL,
  cliente_cpf       VARCHAR(20)   NULL,
  cliente_telefone  VARCHAR(20)   NULL,
  acompanhantes     NVARCHAR(500) NULL,
  observacoes       NVARCHAR(1000) NULL,
  emitida_em        DATETIME2(0)  NOT NULL CONSTRAINT guiat_df_nota_emitida DEFAULT SYSDATETIME(),
  CONSTRAINT guiat_uq_nota_numero UNIQUE (empresa_id, ano, numero)
);
GO

-- =====================================================================
-- Dados iniciais
-- =====================================================================
SET IDENTITY_INSERT dbo.guiat_empresas ON;
INSERT INTO dbo.guiat_empresas (id, slug, nome, whatsapp, instagram, cidade_base, frase_capa, sobre, logo, imagem_capa, codigo_prefixo) VALUES
 (1,'severino',N'Severino Tour','5581999999999','severinotour',N'Porto de Galinhas',
  N'Escolha os passeios, a data e o número de pessoas. Você vê o valor na hora e envia o orçamento direto para o WhatsApp.',
  N'Os passeios são conduzidos pelo próprio Severino: ele responde seu orçamento no WhatsApp, combina o horário e busca você em Porto de Galinhas. Atendimento direto, sem intermediários.',
  'severino/logo.jpg','severino/capa.jpg','SEV');
SET IDENTITY_INSERT dbo.guiat_empresas OFF;

-- Senhas provisórias (o sistema obriga a troca no primeiro acesso):
--   admin    / Admin@2026
--   severino / Severino@2026
INSERT INTO dbo.guiat_usuarios (empresa_id, nome, login, senha_hash, papel) VALUES
 (NULL, N'Administrador', 'admin',    'scrypt$e7cca203c6a62b9a3f6d20f65eac7b8e$d3756322a833ac894b3f2e7c081a4de74d82cd1d8709604adbbed60cdeeb920925c45d6712c31e204957ca56e03ad4f6c7bb09f63c1de372c8522df887d6719c', 'admin'),
 (1,    N'Severino',      'severino', 'scrypt$ca7cc264b6015def8f99eb498544b4cc$1b79fd8a668ed0c4e343bd1a88a26cb0cf73428f52bb468a22960fc892ce24e8ae9f39e0af50a5f509b55a9cbef476e184716e6bf6aecf0cc07fd96ebbcbbb70', 'empresa');

UPDATE dbo.guiat_empresas SET
  nota_titulo = N'Severinotuor Passeios e Transfer',
  nota_titular = N'SEVERINO GAUDENCIO DE SENA 03620473404',
  nota_documento = '38.481.934/0001-65',
  nota_endereco = N'Nossa Senhora do Ó, Ipojuca-PE',
  nota_cidade = N'Ipojuca',
  nota_cep = '55592-000',
  nota_email = N'severino_gaudencio@hotmail.com',
  nota_telefone = '5581994926285',
  nota_facebook = N'severinotuor',
  nota_responsavel = N'Severino Gaudêncio',
  nota_meios_pagamento = N'Dinheiro, cartão de crédito, cartão de débito ou pix.',
  nota_condicoes = N'Para agendamento trabalhamos com um sinal de 20% do valor total.' + CHAR(10) +
                   N'Não fazemos reembolso do sinal em caso de cancelamento. Só em caso de doenças com atestado médico 24 horas antes.',
  nota_numero_inicial = 81
WHERE slug = 'severino';

SET IDENTITY_INSERT dbo.guiat_passeios ON;
INSERT INTO dbo.guiat_passeios (id, empresa_id, nome, regiao, imagem, tipo_cobranca, inclui, observacoes, ordem) VALUES
 (1,1,N'Maragogi',N'Alagoas','severino/maragogi.jpg','veiculo',
   N'Piscinas naturais' + CHAR(10) + N'Caminho de Moisés' + CHAR(10) + N'Praia de Antunes',
   N'Transporte privativo e lancha compartilhada. Day use não incluso. Cerca de 5h na praia.',1),
 (2,1,N'Praia dos Carneiros',N'Pernambuco','severino/carneiros.jpg','veiculo',
   N'Igrejinha' + CHAR(10) + N'Praia da argila' + CHAR(10) + N'Banco de areia' + CHAR(10) + N'Piscinas naturais',
   N'Transporte privativo e lancha compartilhada. Day use não incluso. Cerca de 6h na praia.',2),
 (3,1,N'Ilha de Santo Aleixo',N'Pernambuco','severino/santo-aleixo.jpg','veiculo',
   N'Passeio de lancha' + CHAR(10) + N'Guarda-sol e cadeiras' + CHAR(10) + N'Trilha na ilha',
   N'Transporte privativo e lancha compartilhada. Day use não incluso. Cerca de 5h na praia.',3),
 (4,1,N'Calhetas',N'Pernambuco','severino/calhetas.jpg','veiculo',
   N'Praia de Enseada dos Corais' + CHAR(10) + N'Praia de Pedra do Xaréu' + CHAR(10) + N'Praia de Xaréu' + CHAR(10) + N'Calhetas (Praia do Coração)',
   N'Transporte privativo. Day use não incluso. Cerca de 6h na praia.',4),
 (5,1,N'Passeio de buggy',N'Porto de Galinhas','severino/buggy.jpg','buggy',
   N'Muro Alto' + CHAR(10) + N'Pontal de Maracaípe' + CHAR(10) + N'Pontal do Cupe' + CHAR(10) + N'Maracaípe',
   N'Cada buggy leva até 4 pessoas.',5),
 (6,1,N'City tour Recife e Olinda',N'Pernambuco','severino/city-tour.jpg','veiculo',
   N'Praia de Boa Viagem' + CHAR(10) + N'Marco Zero' + CHAR(10) + N'Rua do Bom Jesus' + CHAR(10) + N'Embaixada dos Bonecos' + CHAR(10) + N'Museu dos Bonecos Gigantes' + CHAR(10) + N'Praça do Arsenal' + CHAR(10) + N'Mosteiro de São Bento' + CHAR(10) + N'Alto da Sé',
   N'Passeio completo com transporte privativo e guia.',6),
 (7,1,N'Mergulho com cilindro',N'Porto de Galinhas','severino/mergulho.jpg','pessoa',
   N'Aula teórica' + CHAR(10) + N'Jangada até o mergulho' + CHAR(10) + N'Duração de 1h' + CHAR(10) + N'Mergulho de 20 minutos' + CHAR(10) + N'Fotos subaquáticas',
   N'Valor por pessoa.',7);
SET IDENTITY_INSERT dbo.guiat_passeios OFF;

INSERT INTO dbo.guiat_categorias (empresa_id, nome, descricao, ordem)
SELECT id, N'Passeios privativos', N'Carro exclusivo para o seu grupo.', 1 FROM dbo.guiat_empresas WHERE slug = 'severino'
  AND NOT EXISTS (SELECT 1 FROM dbo.guiat_categorias c JOIN dbo.guiat_empresas e ON e.id = c.empresa_id WHERE e.slug = 'severino');
INSERT INTO dbo.guiat_categorias (empresa_id, nome, descricao, ordem)
SELECT id, N'Passeios coletivos', N'Saídas em grupo, com valor por pessoa.', 2 FROM dbo.guiat_empresas WHERE slug = 'severino'
  AND (SELECT COUNT(*) FROM dbo.guiat_categorias c JOIN dbo.guiat_empresas e ON e.id = c.empresa_id WHERE e.slug = 'severino') = 1;
UPDATE p SET categoria_id = c.id
FROM dbo.guiat_passeios p JOIN dbo.guiat_empresas e ON e.id = p.empresa_id
JOIN dbo.guiat_categorias c ON c.empresa_id = e.id AND c.nome = N'Passeios privativos'
WHERE e.slug = 'severino' AND p.categoria_id IS NULL;

INSERT INTO dbo.guiat_passeio_opcoes (passeio_id, rotulo, capacidade, preco, ordem) VALUES
 (1,N'Carro privativo 1 a 4 pessoas',4,400.00,1),(1,N'Carro privativo 1 a 6 pessoas',6,500.00,2),
 (2,N'Carro privativo 1 a 4 pessoas',4,350.00,1),(2,N'Carro privativo 1 a 6 pessoas',6,450.00,2),
 (3,N'Carro privativo 1 a 4 pessoas',4,350.00,1),(3,N'Carro privativo 1 a 6 pessoas',6,450.00,2),
 (4,N'Carro privativo 1 a 4 pessoas',4,400.00,1),(4,N'Carro privativo 1 a 6 pessoas',6,500.00,2),
 (5,N'2 horas',4,400.00,1),(5,N'4 horas',4,500.00,2),(5,N'6 horas',4,600.00,3),(5,N'8 horas',4,700.00,4),
 (6,N'Carro privativo 1 a 4 pessoas',4,400.00,1),(6,N'Carro privativo 1 a 6 pessoas',6,500.00,2),
 (7,N'Passeio completo (por pessoa)',1,200.00,1);

INSERT INTO dbo.guiat_passeio_extras (passeio_id, nome, preco, ordem) VALUES
 (1,N'Passeio de catamarã',100.00,1),(1,N'Passeio de lancha',150.00,2),
 (2,N'Passeio de catamarã', 80.00,1),(2,N'Passeio de lancha',100.00,2),
 (3,N'Travessia de lancha',100.00,1),(3,N'Passeio de jet ski',180.00,2);
GO

SELECT e.nome AS empresa, COUNT(p.id) AS passeios FROM dbo.guiat_empresas e LEFT JOIN dbo.guiat_passeios p ON p.empresa_id = e.id GROUP BY e.nome;
GO
