// Envia as fotos do Severino (instalacao/fotos_severino) para o FTP: <FTP_PASTA>/severino/
// Rodar uma vez, dentro da pasta "servidor":   node instalacao/enviar_fotos_severino.js
const fs = require('fs'), path = require('path');
const cfg = require('../config');
const {comFTP} = require('../ftp');
(async () => {
  const pasta = path.join(__dirname, 'fotos_severino');
  await comFTP(cfg, async f => {
    await f.criarPastas(`/${cfg.FTP_PASTA}/severino`);
    for (const a of fs.readdirSync(pasta).filter(x => x.endsWith('.jpg'))) {
      await f.enviar(`/${cfg.FTP_PASTA}/severino/${a}`, fs.readFileSync(path.join(pasta, a)));
      console.log('OK', `/${cfg.FTP_PASTA}/severino/${a}`);
    }
  });
  console.log('Pronto. Teste: ' + cfg.API_PUBLICA + '/foto/severino/maragogi.jpg');
})().catch(e => { console.error('Falhou:', e.message); process.exit(1); });
