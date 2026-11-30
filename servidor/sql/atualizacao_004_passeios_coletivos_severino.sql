-- =====================================================================
-- Atualização 004 – Passeios coletivos do Severino (folheto "Passeios compartilhados")
-- Rode UMA vez no banco manager (SSMS: abrir o arquivo, escolher "manager", F5).
-- Não apaga nada. Se rodar de novo, não duplica (pula o que já existe).
-- Preço cadastrado = preço normal. O valor promocional no Pix vai nas observações.
-- =====================================================================
SET NOCOUNT ON;
DECLARE @emp INT = (SELECT id FROM dbo.guiat_empresas WHERE slug = 'severino');
DECLARE @cat INT = (SELECT TOP 1 id FROM dbo.guiat_categorias WHERE empresa_id = @emp AND nome = N'Passeios coletivos');
DECLARE @p INT;

IF @emp IS NULL OR @cat IS NULL
BEGIN
  RAISERROR(N'Empresa severino ou categoria "Passeios coletivos" não encontrada. Rode antes a atualização 003.', 16, 1);
  RETURN;
END;

UPDATE dbo.guiat_categorias SET descricao = N'Saídas de Recife, com transporte compartilhado e valor por pessoa.' WHERE id = @cat;

-- 1. Maragogi -----------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.guiat_passeios WHERE empresa_id = @emp AND nome = N'Maragogi (coletivo)')
BEGIN
  INSERT INTO dbo.guiat_passeios (empresa_id, categoria_id, nome, regiao, imagem, tipo_cobranca, inclui, observacoes, ordem)
  VALUES (@emp, @cat, N'Maragogi (coletivo)', N'Alagoas', 'severino/maragogi.jpg', 'pessoa',
    N'Piscinas naturais' + CHAR(10) + N'Caminho de Moisés' + CHAR(10) + N'Praia de Antunes',
    N'Saída de Recife. Transporte e lancha compartilhados, day use não incluso, cerca de 6h na praia. No Pix: catamarã R$ 220,00 e lancha R$ 247,00 por pessoa. Extras sob consulta: mergulho com cilindro, buggy ou quadriciclo, sessão de fotos.', 11);
  SET @p = SCOPE_IDENTITY();
  INSERT INTO dbo.guiat_passeio_opcoes (passeio_id, rotulo, capacidade, preco, ordem) VALUES
    (@p, N'Passeio de catamarã (por pessoa)', 1, 250.00, 1),
    (@p, N'Passeio de lancha (por pessoa)', 1, 270.00, 2);
END;

-- 2. Praia dos Carneiros --------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.guiat_passeios WHERE empresa_id = @emp AND nome = N'Praia dos Carneiros (coletivo)')
BEGIN
  INSERT INTO dbo.guiat_passeios (empresa_id, categoria_id, nome, regiao, imagem, tipo_cobranca, inclui, observacoes, ordem)
  VALUES (@emp, @cat, N'Praia dos Carneiros (coletivo)', N'Pernambuco', 'severino/carneiros.jpg', 'pessoa',
    N'Igrejinha' + CHAR(10) + N'Praia da argila' + CHAR(10) + N'Banco de areia' + CHAR(10) + N'Piscinas naturais',
    N'Saída de Recife. Transporte e lancha compartilhados, day use não incluso, cerca de 6h na praia. No Pix: catamarã R$ 200,00 e lancha R$ 230,00 por pessoa. Extras sob consulta: jet ski, paramotor, sessão de fotos.', 12);
  SET @p = SCOPE_IDENTITY();
  INSERT INTO dbo.guiat_passeio_opcoes (passeio_id, rotulo, capacidade, preco, ordem) VALUES
    (@p, N'Passeio de catamarã (por pessoa)', 1, 230.00, 1),
    (@p, N'Passeio de lancha (por pessoa)', 1, 250.00, 2);
END;

-- 3. Ilha de Santo Aleixo -------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.guiat_passeios WHERE empresa_id = @emp AND nome = N'Ilha de Santo Aleixo (coletivo)')
BEGIN
  INSERT INTO dbo.guiat_passeios (empresa_id, categoria_id, nome, regiao, imagem, tipo_cobranca, inclui, observacoes, ordem)
  VALUES (@emp, @cat, N'Ilha de Santo Aleixo (coletivo)', N'Pernambuco', 'severino/santo-aleixo.jpg', 'pessoa',
    N'Passeio de lancha' + CHAR(10) + N'Guarda-sol e cadeiras' + CHAR(10) + N'Trilha na ilha',
    N'Saída de Recife. Transporte e lancha compartilhados, cerca de 5h na ilha. No Pix: R$ 180,00 por pessoa. Extras sob consulta: jet ski, banana boat.', 13);
  SET @p = SCOPE_IDENTITY();
  INSERT INTO dbo.guiat_passeio_opcoes (passeio_id, rotulo, capacidade, preco, ordem) VALUES
    (@p, N'Passeio de lancha (por pessoa)', 1, 200.00, 1);
END;

-- 4. Cabo de Santo Agostinho e Calhetas ----------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.guiat_passeios WHERE empresa_id = @emp AND nome = N'Cabo de Santo Agostinho e Calhetas (coletivo)')
BEGIN
  INSERT INTO dbo.guiat_passeios (empresa_id, categoria_id, nome, regiao, imagem, tipo_cobranca, inclui, observacoes, ordem)
  VALUES (@emp, @cat, N'Cabo de Santo Agostinho e Calhetas (coletivo)', N'Pernambuco', 'severino/calhetas.jpg', 'pessoa',
    N'Praia de Enseada dos Corais' + CHAR(10) + N'Praia de Pedra do Xaréu' + CHAR(10) + N'Praia de Xaréu' + CHAR(10) + N'Calhetas (Praia do Coração)',
    N'Saída de Recife. Transporte compartilhado, day use não incluso, cerca de 6h na praia. No Pix: R$ 170,00 por pessoa.', 14);
  SET @p = SCOPE_IDENTITY();
  INSERT INTO dbo.guiat_passeio_opcoes (passeio_id, rotulo, capacidade, preco, ordem) VALUES
    (@p, N'Passeio completo (por pessoa)', 1, 200.00, 1);
END;

-- 5. Buggy ----------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.guiat_passeios WHERE empresa_id = @emp AND nome = N'Passeio de buggy (coletivo)')
BEGIN
  INSERT INTO dbo.guiat_passeios (empresa_id, categoria_id, nome, regiao, imagem, tipo_cobranca, inclui, observacoes, ordem)
  VALUES (@emp, @cat, N'Passeio de buggy (coletivo)', N'Porto de Galinhas', 'severino/buggy.jpg', 'buggy',
    N'Muro Alto' + CHAR(10) + N'Pontal de Maracaípe' + CHAR(10) + N'Pontal do Cupe' + CHAR(10) + N'Maracaípe',
    N'Cada buggy leva até 4 pessoas. No Pix: 2h R$ 400,00, 4h R$ 450,00, 6h R$ 550,00, 8h R$ 650,00. Extra sob consulta: transfer Recife x Porto de Galinhas ida e volta.', 15);
  SET @p = SCOPE_IDENTITY();
  INSERT INTO dbo.guiat_passeio_opcoes (passeio_id, rotulo, capacidade, preco, ordem) VALUES
    (@p, N'2 horas', 4, 450.00, 1),
    (@p, N'4 horas', 4, 500.00, 2),
    (@p, N'6 horas', 4, 600.00, 3),
    (@p, N'8 horas', 4, 700.00, 4);
END;

-- 6. City tour Recife e Olinda --------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.guiat_passeios WHERE empresa_id = @emp AND nome = N'City tour Recife e Olinda (coletivo)')
BEGIN
  INSERT INTO dbo.guiat_passeios (empresa_id, categoria_id, nome, regiao, imagem, tipo_cobranca, inclui, observacoes, ordem)
  VALUES (@emp, @cat, N'City tour Recife e Olinda (coletivo)', N'Pernambuco', 'severino/city-tour.jpg', 'pessoa',
    N'Orla de Boa Viagem' + CHAR(10) + N'Marco Zero' + CHAR(10) + N'Rua do Bom Jesus' + CHAR(10) + N'Embaixada dos Bonecos' + CHAR(10) + N'Museu dos Bonecos Gigantes' + CHAR(10) + N'Praça do Arsenal' + CHAR(10) + N'Mosteiro de São Bento' + CHAR(10) + N'Alto da Sé',
    N'Saída de Recife. Transporte compartilhado, cerca de 6h de passeio. No Pix: R$ 150,00 por pessoa.', 16);
  SET @p = SCOPE_IDENTITY();
  INSERT INTO dbo.guiat_passeio_opcoes (passeio_id, rotulo, capacidade, preco, ordem) VALUES
    (@p, N'Passeio completo (por pessoa)', 1, 190.00, 1);
END;

-- 7. Mergulho com cilindro ------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM dbo.guiat_passeios WHERE empresa_id = @emp AND nome = N'Mergulho com cilindro (coletivo)')
BEGIN
  INSERT INTO dbo.guiat_passeios (empresa_id, categoria_id, nome, regiao, imagem, tipo_cobranca, inclui, observacoes, ordem)
  VALUES (@emp, @cat, N'Mergulho com cilindro (coletivo)', N'Porto de Galinhas', 'severino/mergulho.jpg', 'pessoa',
    N'Aula teórica' + CHAR(10) + N'Jangada até o mergulho' + CHAR(10) + N'Duração de 30 minutos' + CHAR(10) + N'Mergulho de 20 minutos' + CHAR(10) + N'Fotos subaquáticas',
    N'Saída de Recife. No Pix: R$ 180,00 por pessoa.', 17);
  SET @p = SCOPE_IDENTITY();
  INSERT INTO dbo.guiat_passeio_opcoes (passeio_id, rotulo, capacidade, preco, ordem) VALUES
    (@p, N'Passeio completo (por pessoa)', 1, 230.00, 1);
END;

-- Conferência
SELECT c.nome AS categoria, p.nome AS passeio, o.rotulo AS opcao, o.preco
FROM dbo.guiat_passeios p
JOIN dbo.guiat_categorias c ON c.id = p.categoria_id
JOIN dbo.guiat_passeio_opcoes o ON o.passeio_id = p.id
WHERE p.empresa_id = @emp AND c.id = @cat
ORDER BY p.ordem, o.ordem;
