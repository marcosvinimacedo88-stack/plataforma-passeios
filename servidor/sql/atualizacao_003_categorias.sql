-- =====================================================================
-- Atualização 003 – Categorias de serviço
-- Rode UMA vez no banco manager (SSMS: abrir o arquivo, escolher "manager", F5).
-- Não apaga nenhum dado.
-- =====================================================================
SET NOCOUNT ON;
GO
IF OBJECT_ID('dbo.guiat_categorias', 'U') IS NULL
BEGIN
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
END;
GO
IF COL_LENGTH('dbo.guiat_passeios', 'categoria_id') IS NULL
ALTER TABLE dbo.guiat_passeios ADD categoria_id INT NULL CONSTRAINT guiat_fk_pas_categoria REFERENCES dbo.guiat_categorias(id);
GO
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
GO
SELECT c.nome AS categoria, COUNT(p.id) AS passeios
FROM dbo.guiat_categorias c LEFT JOIN dbo.guiat_passeios p ON p.categoria_id = c.id
GROUP BY c.nome, c.ordem ORDER BY c.ordem;
GO
