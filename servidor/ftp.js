// Cliente FTP mínimo (modo passivo), sem dependências: enviar e baixar arquivos
const net = require('net');

class FTP {
  constructor() { this.buf = ''; this.fila = []; this.respostas = []; }

  conectar(host, porta = 21, usuario, senha, tempo = 30000) {
    this.host = host;
    return new Promise((ok, falha) => {
      this.s = net.createConnection({host, port: porta});
      this.s.setTimeout(tempo, () => this.s.destroy(new Error('FTP sem resposta')));
      this.s.on('error', er => { this.fila.splice(0).forEach(w => w.falha(er)); falha(er); });
      this.s.on('data', d => this._dados(d));
      this.ler().then(async r => {
        try {
          if (r.cod >= 400) throw new Error(r.msg);
          const u = await this.cmd('USER ' + usuario);
          if (u.cod === 331) await this.ok('PASS ' + senha); else if (u.cod >= 400) throw new Error(u.msg);
          await this.ok('TYPE I');
          ok(this);
        } catch (er) { falha(new Error('FTP: login recusado (' + er.message + ')')); }
      }, falha);
    });
  }
  _dados(d) {
    this.buf += d.toString('latin1');
    let r;
    while ((r = this._resposta())) { const w = this.fila.shift(); if (w) w.ok(r); else this.respostas.push(r); }
  }
  _resposta() {
    const linhas = this.buf.split('\r\n');
    if (linhas.length < 2) return null;
    const cod = linhas[0].slice(0, 3);
    if (linhas[0][3] === '-') {   // resposta de várias linhas
      for (let i = 1; i < linhas.length - 1; i++) if (linhas[i].startsWith(cod + ' ')) {
        this.buf = linhas.slice(i + 1).join('\r\n'); return {cod: +cod, msg: linhas.slice(0, i + 1).join('\n')};
      }
      return null;
    }
    this.buf = linhas.slice(1).join('\r\n');
    return {cod: +cod, msg: linhas[0]};
  }
  ler() { return this.respostas.length ? Promise.resolve(this.respostas.shift()) : new Promise((ok, falha) => this.fila.push({ok, falha})); }
  cmd(c) { this.s.write(c + '\r\n'); return this.ler(); }
  async ok(c) { const r = await this.cmd(c); if (r.cod >= 400) throw new Error(`${c.split(' ')[0]}: ${r.msg}`); return r; }
  async _passivo() {
    const r = await this.ok('PASV');
    const m = r.msg.match(/(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/);
    if (!m) throw new Error('PASV inválido');
    const porta = (+m[5]) * 256 + (+m[6]);
    return new Promise((ok, falha) => { const d = net.createConnection({host: this.host, port: porta}, () => ok(d)); d.on('error', falha); });
  }
  async criarPastas(caminho) {
    let atual = '';
    for (const p of caminho.split('/').filter(Boolean)) {
      atual += '/' + p;
      const r = await this.cmd('CWD ' + atual);
      if (r.cod >= 400) await this.ok('MKD ' + atual);
    }
  }
  async enviar(caminho, buffer) {
    const d = await this._passivo();
    const r = await this.cmd('STOR ' + caminho);
    if (r.cod >= 400) { d.destroy(); throw new Error('STOR: ' + r.msg); }
    await new Promise((ok, falha) => { d.on('error', falha); d.on('close', ok); d.end(buffer); });
    const fim = await this.ler(); if (fim.cod >= 400) throw new Error('STOR: ' + fim.msg);
  }
  async baixar(caminho) {
    const d = await this._passivo(), partes = [];
    const pronto = new Promise((ok, falha) => { d.on('data', c => partes.push(c)); d.on('error', falha); d.on('end', ok); });
    const r = await this.cmd('RETR ' + caminho);
    if (r.cod >= 400) { d.destroy(); throw new Error('RETR: ' + r.msg); }
    await pronto;
    const fim = await this.ler(); if (fim.cod >= 400) throw new Error('RETR: ' + fim.msg);
    return Buffer.concat(partes);
  }
  fechar() { try { this.s.write('QUIT\r\n'); this.s.end(); } catch (e) { /* ignora */ } }
}

async function comFTP(cfg, fn) {
  const f = await new FTP().conectar(cfg.FTP_HOST, cfg.FTP_PORTA, cfg.FTP_USUARIO, cfg.FTP_SENHA);
  try { return await fn(f); } finally { f.fechar(); }
}
module.exports = {FTP, comFTP};
