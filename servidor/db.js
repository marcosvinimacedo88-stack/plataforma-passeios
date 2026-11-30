// Acesso ao banco: SQL Server (produção, pacote "mssql") ou SQLite embutido do Node (somente testes)
const cfg = require('./config');
let pool = null, lite = null, mssql = null;
const SQLSRV = cfg.DB_DRIVER !== 'sqlite';
/* Todas as tabelas da plataforma usam o prefixo (padrão "guiat_") para não se misturar com as do sistema */
const TABELAS = ['orcamento_item_extras', 'orcamento_itens', 'orcamentos', 'passeio_extras', 'passeio_opcoes', 'passeios', 'empresas', 'usuarios', 'clientes', 'reservas', 'agenda', 'notas', 'categorias'];
const RE_TAB = new RegExp(`\\b(FROM|JOIN|INTO|UPDATE)\\s+(${TABELAS.join('|')})\\b`, 'gi');
const prefixar = sql => sql.replace(RE_TAB, (m, k, t) => `${k} ${cfg.TABELA_PREFIXO}${t}`);

const p2 = n => String(n).padStart(2, '0');
const dt = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
function normaliza(row) {
  for (const k in row) {
    const v = row[k];
    if (v instanceof Date) row[k] = dt(v);
    else if (typeof v === 'boolean') row[k] = v ? 1 : 0;
    else if (typeof v === 'bigint') row[k] = Number(v);
  }
  return row;
}

async function iniciar() {
  if (!SQLSRV) {
    const {DatabaseSync} = require('node:sqlite');
    lite = new DatabaseSync(cfg.DB_SQLITE); lite.exec('PRAGMA foreign_keys = ON');
    return;
  }
  mssql = require('mssql');
  pool = await new mssql.ConnectionPool({
    server: cfg.DB_HOST, port: cfg.DB_INSTANCIA ? undefined : cfg.DB_PORTA, database: cfg.DB_NOME,
    user: cfg.DB_USUARIO, password: cfg.DB_SENHA, pool: {max: 10, min: 0, idleTimeoutMillis: 30000},
    options: {encrypt: cfg.DB_CRIPTOGRAFAR, trustServerCertificate: true, useUTC: false, instanceName: cfg.DB_INSTANCIA || undefined},
  }).connect();
}

/** Cria as funções de consulta; com "tr" (transação do SQL Server) as consultas rodam dentro dela */
function conexao(tr = null) {
  async function q(sql, params = []) {
    sql = prefixar(sql);
    if (!SQLSRV) {
      const st = lite.prepare(sql);
      const ps = params.map(v => typeof v === 'boolean' ? (v ? 1 : 0) : (v === undefined ? null : v));
      if (/^\s*(select|with)/i.test(sql)) return st.all(...ps).map(r => normaliza({...r}));
      const r = st.run(...ps); return [{id: Number(r.lastInsertRowid), _alterados: r.changes}];
    }
    let i = 0;
    const req = tr ? new mssql.Request(tr) : pool.request();
    const txt = sql.replace(/\?/g, () => '@p' + (i++));
    params.forEach((v, k) => req.input('p' + k, v === undefined ? null : v));
    const r = await req.query(txt);
    return (r.recordset || []).map(normaliza);
  }
  const um = async (s, p) => (await q(s, p))[0] || null;
  const valor = async (s, p) => { const r = await um(s, p); return r ? Object.values(r)[0] : null; };
  async function ins(tab, d) {
    const cols = Object.keys(d), ph = cols.map(() => '?').join(', ');
    if (SQLSRV) return (await um(`INSERT INTO ${tab} (${cols.join(', ')}) OUTPUT INSERTED.id VALUES (${ph})`, Object.values(d))).id;
    return (await q(`INSERT INTO ${tab} (${cols.join(', ')}) VALUES (${ph})`, Object.values(d)))[0].id;
  }
  async function upd(tab, d, id) {
    const cols = Object.keys(d); if (!cols.length) return;
    await q(`UPDATE ${tab} SET ${cols.map(c => c + ' = ?').join(', ')} WHERE id = ?`, [...Object.values(d), id]);
  }
  return {q, um, todos: q, valor, ins, upd};
}

async function transacao(fn) {
  if (!SQLSRV) {
    lite.exec('BEGIN');
    try { const r = await fn(conexao()); lite.exec('COMMIT'); return r; } catch (e) { lite.exec('ROLLBACK'); throw e; }
  }
  const tr = new mssql.Transaction(pool); await tr.begin();
  try { const r = await fn(conexao(tr)); await tr.commit(); return r; } catch (e) { try { await tr.rollback(); } catch (x) { /* já desfeita */ } throw e; }
}

const top = n => SQLSRV ? `TOP ${n} ` : '';
const lim = n => SQLSRV ? '' : ` LIMIT ${n}`;
module.exports = {iniciar, ...conexao(), transacao, top, lim, dt, prefixar};
