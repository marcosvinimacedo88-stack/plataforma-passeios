-- =====================================================================
-- Atualização 002 – Nota de serviço
-- Rode UMA vez no banco manager (SSMS: abrir o arquivo, escolher "manager", F5).
-- Não apaga nenhum dado.
-- =====================================================================
SET NOCOUNT ON;
GO
IF COL_LENGTH('dbo.guiat_empresas', 'nota_titulo') IS NULL
ALTER TABLE dbo.guiat_empresas ADD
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
  nota_numero_inicial  INT            NOT NULL CONSTRAINT guiat_df_emp_nota_ini DEFAULT 1;
GO
IF OBJECT_ID('dbo.guiat_notas', 'U') IS NULL
BEGIN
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
END;
GO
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
GO
SELECT nome, nota_titulo, nota_documento, nota_numero_inicial FROM dbo.guiat_empresas;
GO
