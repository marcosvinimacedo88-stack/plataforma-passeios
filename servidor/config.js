// Lê o arquivo .env (sem dependências) e expõe a configuração
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Configuração: arquivo "config.env" (ou ".env") na pasta do servidor
const arq = process.env.ENV_FILE || [path.join(__dirname, 'config.env'), path.join(__dirname, '.env')].find(f => fs.existsSync(f)) || '';
if (arq && fs.existsSync(arq)) {
  for (const linha of fs.readFileSync(arq, 'utf8').split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || linha.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
const e = (k, d = '') => (process.env[k] ?? d);

// Segredo dos tokens de login: gerado na 1ª execução e guardado em .segredo
let segredo = e('TOKEN_SEGREDO');
if (!segredo) {
  const f = path.join(__dirname, '.segredo');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString('hex'));
  segredo = fs.readFileSync(f, 'utf8').trim();
}

module.exports = {
  PORTA: +e('PORTA', '444'),
  HTTPS_PFX: e('HTTPS_PFX'), HTTPS_PFX_SENHA: e('HTTPS_PFX_SENHA'),
  HTTPS_CERT: e('HTTPS_CERT'), HTTPS_KEY: e('HTTPS_KEY'),
  API_PUBLICA: e('API_PUBLICA', 'http://localhost:444').replace(/\/$/, ''),
  CORS_ORIGENS: e('CORS_ORIGENS').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean),
  FUSO: e('FUSO', 'America/Recife'),

  DB_DRIVER: e('DB_DRIVER', 'mssql'),
  DB_HOST: e('DB_HOST', '127.0.0.1'), DB_PORTA: +e('DB_PORTA', '1433'),
  DB_NOME: e('DB_NOME', 'manager'),
  TABELA_PREFIXO: e('TABELA_PREFIXO', 'guiat_'), DB_USUARIO: e('DB_USUARIO'), DB_SENHA: e('DB_SENHA'),
  DB_INSTANCIA: e('DB_INSTANCIA'), DB_CRIPTOGRAFAR: e('DB_CRIPTOGRAFAR', 'false') === 'true',
  DB_SQLITE: e('DB_SQLITE', path.join(__dirname, 'teste.sqlite')),

  FTP_HOST: e('FTP_HOST'), FTP_PORTA: +e('FTP_PORTA', '21'),
  FTP_USUARIO: e('FTP_USUARIO'), FTP_SENHA: e('FTP_SENHA'), FTP_PASTA: e('FTP_PASTA', 'GUIAT').replace(/^\/|\/$/g, ''),
  FOTOS_URL_BASE: e('FOTOS_URL_BASE').replace(/\/$/, ''),   // opcional: se vazio, o servidor entrega as fotos em /foto/...

  PLATAFORMA_NOME: e('PLATAFORMA_NOME', 'Passeios'),
  PLATAFORMA_WHATSAPP: e('PLATAFORMA_WHATSAPP'),
  EMPRESA_PADRAO: e('EMPRESA_PADRAO', ''),
  TOKEN_SEGREDO: segredo,
};
