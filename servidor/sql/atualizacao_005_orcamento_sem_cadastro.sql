-- =====================================================================
-- Atualização 005 – Orçamento sem cadastro
-- Permite orçamentos de clientes que não criaram conta (cliente_id vazio).
-- Rode UMA vez no banco manager (SSMS: abrir o arquivo, escolher "manager", F5).
-- Não apaga nenhum dado.
-- =====================================================================
SET NOCOUNT ON;
GO
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.guiat_orcamentos') AND name = 'cliente_id' AND is_nullable = 0)
BEGIN
  IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'guiat_ix_orc_cliente' AND object_id = OBJECT_ID('dbo.guiat_orcamentos'))
    DROP INDEX guiat_ix_orc_cliente ON dbo.guiat_orcamentos;
  IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'guiat_fk_orc_cliente')
    ALTER TABLE dbo.guiat_orcamentos DROP CONSTRAINT guiat_fk_orc_cliente;
  ALTER TABLE dbo.guiat_orcamentos ALTER COLUMN cliente_id INT NULL;
  ALTER TABLE dbo.guiat_orcamentos ADD CONSTRAINT guiat_fk_orc_cliente FOREIGN KEY (cliente_id) REFERENCES dbo.guiat_clientes(id);
  CREATE INDEX guiat_ix_orc_cliente ON dbo.guiat_orcamentos(cliente_id, created_at);
END;
GO
SELECT name AS coluna, is_nullable AS aceita_vazio FROM sys.columns
WHERE object_id = OBJECT_ID('dbo.guiat_orcamentos') AND name = 'cliente_id';
GO
