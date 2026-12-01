/**
 * Servidor de aplicação da plataforma de passeios
 *   node server.js          (porta definida em .env, padrão 444)
 * Rotas:  GET  /saude                 -> teste rápido
 *         GET|POST /api?r=<rota>      -> API em JSON
 *         GET  /foto/<empresa>/<arquivo>.jpg -> fotos guardadas no FTP (com cache local)
 */
'use strict';
const cfg = require('./config');
process.env.TZ = cfg.FUSO;
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const db = require('./db');
const {comFTP} = require('./ftp');

// ---------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------
class Erro extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const erro = (m, s = 400) => { throw new Erro(m, s); };
const agora = () => db.dt(new Date());
const txt = (v, max) => { v = String(v ?? '').trim(); return v === '' ? null : v.slice(0, max); };
const fone = v => String(v ?? '').replace(/\D/g, '').slice(0, 20);
const num = v => Math.round(parseFloat(String(v ?? 0).replace(',', '.')) * 100) / 100 || 0;
const dataOk = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : null;
const brl = v => 'R$ ' + Number(v).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const dataBr = d => d ? String(d).slice(0, 10).split('-').reverse().join('/') : 'a definir';
const int = v => parseInt(v, 10) || 0;

/* Senhas: scrypt (embutido no Node) */
function hashSenha(s) { const sal = crypto.randomBytes(16); return 'scrypt$' + sal.toString('hex') + '$' + crypto.scryptSync(String(s), sal, 64).toString('hex'); }
function confereSenha(s, h) {
  const [tipo, sal, hash] = String(h || '').split('$');
  if (tipo !== 'scrypt' || !sal || !hash) return false;
  const calc = crypto.scryptSync(String(s), Buffer.from(sal, 'hex'), 64);
  return crypto.timingSafeEqual(calc, Buffer.from(hash, 'hex'));
}
/* Tokens de login assinados (sem sessão no servidor) */
const b64 = b => Buffer.from(b).toString('base64url');
function token(dados, dias = 30) {
  const corpo = b64(JSON.stringify({...dados, exp: Date.now() + dias * 864e5}));
  return corpo + '.' + crypto.createHmac('sha256', cfg.TOKEN_SEGREDO).update(corpo).digest('base64url');
}
function leToken(t) {
  const [corpo, ass] = String(t || '').split('.');
  if (!corpo || !ass) return null;
  const certo = crypto.createHmac('sha256', cfg.TOKEN_SEGREDO).update(corpo).digest('base64url');
  if (ass.length !== certo.length || !crypto.timingSafeEqual(Buffer.from(ass), Buffer.from(certo))) return null;
  try { const d = JSON.parse(Buffer.from(corpo, 'base64url').toString()); return d.exp > Date.now() ? d : null; } catch (e) { return null; }
}
/* Limite de tentativas de login por IP */
const falhas = new Map();
function confereTentativas(ip) { const f = falhas.get(ip); if (f && f.n >= 8 && Date.now() - f.t < 15 * 60e3) erro('Muitas tentativas. Aguarde 15 minutos.', 429); }
function falhou(ip) { const f = falhas.get(ip) || {n: 0, t: 0}; if (Date.now() - f.t > 15 * 60e3) f.n = 0; f.n++; f.t = Date.now(); falhas.set(ip, f); }

/* Fotos: guardadas no FTP em <FTP_PASTA>/<empresa>/<arquivo>.jpg */
const foto = p => !p ? null : /^https?:\/\//.test(p) ? p : (cfg.FOTOS_URL_BASE ? cfg.FOTOS_URL_BASE : cfg.API_PUBLICA + '/foto') + '/' + p.replace(/^\/+/, '');
const CACHE = path.join(__dirname, 'cache', 'fotos');
async function guardarFoto(buf, slug) {
  const rel = `${slug}/${crypto.randomBytes(8).toString('hex')}.jpg`;
  await comFTP(cfg, async f => { await f.criarPastas(`/${cfg.FTP_PASTA}/${slug}`); await f.enviar(`/${cfg.FTP_PASTA}/${rel}`, buf); });
  const loc = path.join(CACHE, rel); fs.mkdirSync(path.dirname(loc), {recursive: true}); fs.writeFileSync(loc, buf);
  return rel;
}

// ---------------------------------------------------------------------
// Regras de negócio (catálogo, cálculo, orçamentos, indicadores)
// ---------------------------------------------------------------------
async function catalogo(empresaId, todosItens = false) {
  const f = todosItens ? '' : ' AND ativo = 1';
  const ps = await db.todos(`SELECT * FROM passeios WHERE empresa_id = ?${f} ORDER BY ordem, id`, [empresaId]);
  if (!ps.length) return [];
  const ids = ps.map(p => int(p.id)).join(',');
  const ops = await db.todos(`SELECT * FROM passeio_opcoes WHERE passeio_id IN (${ids})${f} ORDER BY ordem, id`);
  const exs = await db.todos(`SELECT * FROM passeio_extras WHERE passeio_id IN (${ids})${f} ORDER BY ordem, id`);
  return ps.map(p => ({
    id: p.id, nome: p.nome, regiao: p.regiao, categoria_id: p.categoria_id || null, img: foto(p.imagem), tipo: p.tipo_cobranca, obs: p.observacoes, ordem: p.ordem, ativo: +p.ativo,
    inclui: String(p.inclui || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean),
    opcoes: ops.filter(o => o.passeio_id === p.id).map(o => ({id: o.id, rotulo: o.rotulo, cap: o.capacidade, preco: Number(o.preco), ativo: +o.ativo})),
    extras: exs.filter(x => x.passeio_id === p.id).map(x => ({id: x.id, nome: x.nome, preco: Number(x.preco), ativo: +x.ativo})),
  }));
}
/** Mesmo cálculo do site; o servidor sempre recalcula (não confia no navegador) */
function calcular(p, opcaoId, pax, extrasIds) {
  const ops = p.opcoes; let o = ops.find(x => x.id === opcaoId) || ops[0] || null, qtd = 1, base = 0, consulta = false;
  if (o) {
    if (p.tipo === 'pessoa') base = o.preco * pax;
    else if (p.tipo === 'buggy') { qtd = Math.ceil(pax / Math.max(1, o.cap)); base = o.preco * qtd; }
    else {
      if (o.cap < pax) { const cabe = ops.filter(x => x.cap >= pax).sort((a, b) => a.preco - b.preco); if (cabe.length) o = cabe[0]; }
      if (o.cap >= pax) base = o.preco; else consulta = true;
    }
  } else consulta = true;
  const extras = p.extras.filter(x => extrasIds.includes(x.id)).map(x => ({...x, qtd: pax, sub: x.preco * pax}));
  return {opcao: o, qtd, base, consulta, extras, subtotal: base + extras.reduce((s, x) => s + x.sub, 0)};
}
async function novoCodigo(prefixo) {
  const abc = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let i = 0; i < 20; i++) {
    let c = prefixo.toUpperCase() + '-';
    for (let j = 0; j < 5; j++) c += abc[crypto.randomInt(abc.length)];
    if (!+(await db.valor('SELECT COUNT(*) AS n FROM orcamentos WHERE codigo = ?', [c]))) return c;
  }
  erro('Não foi possível gerar o código', 500);
}
async function orcamentoCompleto(o) {
  const itens = await db.todos('SELECT * FROM orcamento_itens WHERE orcamento_id = ? ORDER BY id', [o.id]);
  const ids = itens.map(i => int(i.id)).join(',') || '0';
  const exs = await db.todos(`SELECT * FROM orcamento_item_extras WHERE item_id IN (${ids}) ORDER BY id`);
  const res = await db.um('SELECT * FROM reservas WHERE orcamento_id = ?', [o.id]);
  const ag = res ? await db.todos('SELECT * FROM agenda WHERE reserva_id = ? ORDER BY data_passeio, hora_saida', [res.id]) : [];
  return {
    id: o.id, codigo: o.codigo, status: o.status, criado_em: o.created_at, cliente_nome: o.cliente_nome, cliente_whatsapp: o.cliente_whatsapp,
    hospedagem: o.hospedagem, observacoes: o.observacoes, total: Number(o.total_estimado), sob_consulta: +o.tem_sob_consulta,
    itens: itens.map(i => ({id: i.id, passeio: i.passeio_nome, data: i.data_passeio ? String(i.data_passeio).slice(0, 10) : null, pessoas: i.pessoas,
      opcao: i.opcao_rotulo, qtd: i.qtd_veiculos, valor_base: Number(i.valor_base), sob_consulta: +i.sob_consulta, subtotal: Number(i.subtotal),
      extras: exs.filter(x => x.item_id === i.id).map(x => ({nome: x.nome, preco: Number(x.preco_unit), qtd: x.quantidade, subtotal: Number(x.subtotal)}))})),
    reserva: res ? {forma_pagamento: res.forma_pagamento, parcelas: res.parcelas, valor_orcado: Number(res.valor_orcado), desconto: Number(res.desconto),
      acrescimo: Number(res.acrescimo), valor_final: Number(res.valor_final), valor_pago: Number(res.valor_pago), status_pagamento: res.status_pagamento,
      observacoes: res.observacoes, confirmado_em: res.created_at} : null,
    agenda: ag.map(a => ({id: a.id, data: String(a.data_passeio).slice(0, 10), hora: a.hora_saida, passeio: a.passeio_nome, status: a.status, local: a.local_embarque})),
  };
}
async function indicadores(empresaId) {
  const rows = await db.todos(`SELECT o.empresa_id, o.status, o.created_at, o.total_estimado, r.valor_final, r.valor_pago
    FROM orcamentos o LEFT JOIN reservas r ON r.orcamento_id = o.id ${empresaId ? 'WHERE o.empresa_id = ?' : ''}`, empresaId ? [empresaId] : []);
  const d = new Date(), mesIni = db.dt(new Date(d.getFullYear(), d.getMonth(), 1)), d30 = db.dt(new Date(Date.now() - 30 * 864e5));
  const base = () => ({enviados: 0, enviados_mes: 0, enviados_30d: 0, confirmados: 0, cancelados: 0, pendentes: 0, valor_orcado: 0, valor_fechado: 0, valor_recebido: 0});
  const tot = base(), porEmp = {}, serie = {};
  for (let i = 5; i >= 0; i--) { const m = new Date(d.getFullYear(), d.getMonth() - i, 1); const k = db.dt(m).slice(0, 7); serie[k] = {mes: k, enviados: 0, confirmados: 0}; }
  for (const r of rows) {
    porEmp[r.empresa_id] = porEmp[r.empresa_id] || base();
    for (const k of [tot, porEmp[r.empresa_id]]) {
      k.enviados++; k.valor_orcado += Number(r.total_estimado);
      if (r.created_at >= mesIni) k.enviados_mes++;
      if (r.created_at >= d30) k.enviados_30d++;
      if (r.status === 'confirmado') { k.confirmados++; k.valor_fechado += Number(r.valor_final || 0); k.valor_recebido += Number(r.valor_pago || 0); }
      else if (r.status === 'cancelado') k.cancelados++; else k.pendentes++;
    }
    const m = String(r.created_at).slice(0, 7);
    if (serie[m]) { serie[m].enviados++; if (r.status === 'confirmado') serie[m].confirmados++; }
  }
  const conv = k => ({...k, conversao: k.enviados ? Math.round(k.confirmados * 1000 / k.enviados) / 10 : 0});
  const pe = {}; for (const k in porEmp) pe[k] = conv(porEmp[k]);
  return {total: conv(tot), por_empresa: pe, serie: Object.values(serie)};
}

/* ---------- Nota de serviço ---------- */
const NOMES_PG = {pix: 'Pix', cartao_credito: 'Cartão de crédito', cartao_debito: 'Cartão de débito', dinheiro: 'Dinheiro', transferencia: 'Transferência', misto: 'Misto'};
const numeroNota = n => String(n.numero).padStart(3, '0') + '-' + n.ano;
async function montarNota(n) {
  const e = await db.um('SELECT * FROM empresas WHERE id = ?', [n.empresa_id]);
  const r = await db.um('SELECT * FROM reservas WHERE id = ?', [n.reserva_id]);
  const o = await db.um('SELECT * FROM orcamentos WHERE id = ?', [r.orcamento_id]);
  const comp = await orcamentoCompleto(o);
  const itens = comp.itens.map(i => {
    const a = comp.agenda.find(x => x.passeio === i.passeio) || {};
    const linhas = [];
    if (i.opcao) linhas.push((i.qtd > 1 ? i.qtd + ' × ' : '') + i.opcao);
    for (const x of i.extras) linhas.push(`${x.nome}: ${x.qtd} × ${brl(x.preco)}`);
    linhas.push(`Data: ${dataBr(a.data || i.data)}` + (a.hora ? ` · Horário de saída: ${a.hora}` : ''));
    linhas.push(`Pessoas: ${i.pessoas}` + (a.local ? ` · Embarque: ${a.local}` : ''));
    if (i.sob_consulta) linhas.push('Transporte combinado à parte');
    return {titulo: i.passeio, linhas, valor: i.subtotal};
  });
  const final = Number(r.valor_final), pago = Number(r.valor_pago);
  return {
    numero: numeroNota(n), codigo: o.codigo, emitida_em: n.emitida_em,
    empresa: {titulo: e.nota_titulo || e.nome, titular: e.nota_titular, documento: e.nota_documento, endereco: e.nota_endereco,
      cep: e.nota_cep, email: e.nota_email, telefone: e.nota_telefone, whatsapp: e.whatsapp, instagram: e.instagram, facebook: e.nota_facebook,
      cidade: e.nota_cidade || e.cidade_base, responsavel: e.nota_responsavel || e.nome, logo: foto(e.logo)},
    cliente: {nome: n.cliente_nome, cpf: n.cliente_cpf, telefone: n.cliente_telefone},
    acompanhantes: n.acompanhantes, observacoes: n.observacoes, itens,
    subtotal: Number(r.valor_orcado), desconto: Number(r.desconto), acrescimo: Number(r.acrescimo), total: final,
    pagamento: {forma: NOMES_PG[r.forma_pagamento] || r.forma_pagamento, parcelas: r.parcelas, status: r.status_pagamento, pago, restante: Math.max(0, Math.round((final - pago) * 100) / 100)},
    meios_pagamento: e.nota_meios_pagamento, condicoes: e.nota_condicoes,
  };
}
const notaToken = n => token({t: 'nota', id: n.id}, 3650);

// ---------------------------------------------------------------------
// Autenticação
// ---------------------------------------------------------------------
async function cliente(ctx) {
  const t = leToken(ctx.tokenCliente);
  const c = t && t.t === 'cli' ? await db.um('SELECT id, nome, whatsapp, email FROM clientes WHERE id = ?', [t.id]) : null;
  if (!c) erro('Entre na sua conta para continuar', 401);
  return c;
}
async function usuario(ctx) {
  const t = leToken(ctx.tokenPainel);
  const u = t && t.t === 'usr' ? await db.um('SELECT id, empresa_id, nome, login, papel, trocar_senha, ativo FROM usuarios WHERE id = ?', [t.id]) : null;
  if (!u || !+u.ativo) erro('Sessão expirada. Entre novamente.', 401);
  u.ctx = t.ctx || 0;
  return u;
}
async function admin(ctx) { const u = await usuario(ctx); if (u.papel !== 'admin') erro('Acesso restrito ao administrador', 403); return u; }
async function empresaCtx(ctx) {
  const u = await usuario(ctx);
  const eid = u.papel === 'admin' ? int(u.ctx) : int(u.empresa_id);
  if (!eid) erro('Escolha uma empresa no painel do administrador');
  const e = await db.um('SELECT * FROM empresas WHERE id = ?', [eid]);
  if (!e) erro('Empresa não encontrada', 404);
  return [u, e];
}
const empresaPublica = e => e && ({...e, logo: foto(e.logo), imagem_capa: foto(e.imagem_capa)});

// ---------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------
const R = {};

// ---------------- Público ----------------
R['empresa'] = async ({q}) => {
  const slug = String(q.get('e') || '').toLowerCase().replace(/[^a-z0-9-]/g, '') || cfg.EMPRESA_PADRAO;
  const e = slug ? await db.um('SELECT * FROM empresas WHERE slug = ? AND ativo = 1', [slug]) : null;
  const plataforma = {nome: cfg.PLATAFORMA_NOME, whatsapp: cfg.PLATAFORMA_WHATSAPP};
  if (!e) {
    const lista = await db.todos('SELECT slug, nome, cidade_base, logo FROM empresas WHERE ativo = 1 ORDER BY nome');
    return {empresa: null, empresas: lista.map(x => ({...x, logo: foto(x.logo)})), plataforma};
  }
  return {empresa: {slug: e.slug, nome: e.nome, whatsapp: e.whatsapp, instagram: e.instagram, cidade_base: e.cidade_base, frase_capa: e.frase_capa,
    sobre: e.sobre, logo: foto(e.logo), imagem_capa: foto(e.imagem_capa)}, passeios: await catalogo(e.id),
    categorias: await db.todos('SELECT id, nome, descricao FROM categorias WHERE empresa_id = ? AND ativo = 1 ORDER BY ordem, id', [e.id]), plataforma};
};

// ---------------- Conta do cliente ----------------
R['cliente/cadastro'] = async ({b}) => {
  const nome = txt(b.nome, 120), senha = String(b.senha || ''); let wa = fone(b.whatsapp);
  if (!nome) erro('Informe seu nome');
  if (wa.length < 10) erro('Informe seu WhatsApp com DDD');
  if (wa.length <= 11) wa = '55' + wa;
  if (senha.length < 6) erro('A senha precisa ter pelo menos 6 caracteres');
  if (+(await db.valor('SELECT COUNT(*) AS n FROM clientes WHERE whatsapp = ?', [wa]))) erro('Este WhatsApp já tem conta. Use "Entrar".', 409);
  const id = await db.ins('clientes', {nome, whatsapp: wa, email: txt(b.email, 150), senha_hash: hashSenha(senha), ultimo_acesso: agora(), created_at: agora()});
  return {ok: true, token: token({t: 'cli', id}, 180), cliente: {id, nome, whatsapp: wa}};
};
R['cliente/login'] = async ({b, ip}) => {
  confereTentativas(ip);
  let wa = fone(b.whatsapp); if (wa.length <= 11) wa = '55' + wa;
  const c = await db.um('SELECT * FROM clientes WHERE whatsapp = ?', [wa]);
  if (!c || !confereSenha(b.senha, c.senha_hash)) { falhou(ip); erro('WhatsApp ou senha incorretos', 401); }
  await db.upd('clientes', {ultimo_acesso: agora()}, c.id);
  return {ok: true, token: token({t: 'cli', id: c.id}, 180), cliente: {id: c.id, nome: c.nome, whatsapp: c.whatsapp}};
};
R['cliente/eu'] = async (ctx) => { try { return {cliente: await cliente(ctx)}; } catch (e) { return {cliente: null}; } };
R['cliente/orcamentos'] = async (ctx) => {
  const c = await cliente(ctx);
  const os = await db.todos(`SELECT ${db.top(50)}o.*, e.nome AS empresa_nome, e.slug AS empresa_slug, e.whatsapp AS empresa_whatsapp
    FROM orcamentos o JOIN empresas e ON e.id = o.empresa_id WHERE o.cliente_id = ? ORDER BY o.created_at DESC${db.lim(50)}`, [c.id]);
  const out = [];
  for (const o of os) {
    const comp = await orcamentoCompleto(o);
    const r = comp.reserva ? await db.um('SELECT id FROM reservas WHERE orcamento_id = ?', [o.id]) : null;
    const n = r ? await db.um('SELECT * FROM notas WHERE reserva_id = ?', [r.id]) : null;
    out.push({...comp, empresa: o.empresa_nome, empresa_slug: o.empresa_slug, empresa_whatsapp: o.empresa_whatsapp, nota: n ? {numero: numeroNota(n), token: notaToken(n)} : null});
  }
  return out;
};

// ---------------- Envio do orçamento (gera o código) ----------------
/* Envio sem cadastro: limite por IP para evitar pedidos falsos em massa */
const envios = new Map();
function limiteConvidado(ip) {
  const agoraMs = Date.now(), lista = (envios.get(ip) || []).filter(t => agoraMs - t < 60 * 60e3);
  if (lista.length >= 10) erro('Muitos orçamentos enviados em pouco tempo. Tente de novo mais tarde ou crie uma conta.', 429);
  lista.push(agoraMs); envios.set(ip, lista);
}
R['orcamento/enviar'] = async (ctx) => {
  const b = ctx.b;
  let c;
  try { c = await cliente(ctx); }
  catch (er) {   // sem conta: só nome e WhatsApp
    const g = b.convidado || {};
    const nome = txt(g.nome, 120); let wa = fone(g.whatsapp);
    if (!nome || wa.length < 10) throw er;
    if (wa.length <= 11) wa = '55' + wa;
    limiteConvidado(ctx.ip);
    c = {id: null, nome, whatsapp: wa};
  }
  const e = await db.um('SELECT * FROM empresas WHERE slug = ? AND ativo = 1', [String(b.empresa || '')]);
  if (!e) erro('Empresa não encontrada', 404);
  const cat = {}; for (const p of await catalogo(e.id)) cat[p.id] = p;
  const calc = [];
  for (const it of (Array.isArray(b.itens) ? b.itens : []).slice(0, 20)) {
    const p = cat[int(it.passeio)]; if (!p) continue;
    const pax = Math.max(1, Math.min(60, int(it.pessoas) || 1));
    calc.push({p, pax, data: dataOk(it.data), r: calcular(p, int(it.opcao), pax, (it.extras || []).map(int))});
  }
  if (!calc.length) erro('Adicione pelo menos um passeio');
  const total = calc.reduce((s, x) => s + x.r.subtotal, 0), consulta = calc.some(x => x.r.consulta);
  const codigo = await novoCodigo(e.codigo_prefixo), hosp = txt(b.hospedagem, 150), obs = txt(b.observacoes, 1000);
  await db.transacao(async t => {
    const oid = await t.ins('orcamentos', {empresa_id: e.id, cliente_id: c.id, codigo, cliente_nome: c.nome, cliente_whatsapp: c.whatsapp, hospedagem: hosp,
      observacoes: obs, total_estimado: total, tem_sob_consulta: consulta ? 1 : 0, status: 'enviado', created_at: agora()});
    for (const x of calc) {
      const r = x.r;
      const iid = await t.ins('orcamento_itens', {orcamento_id: oid, passeio_id: x.p.id, passeio_nome: x.p.nome, data_passeio: x.data, pessoas: x.pax,
        opcao_id: r.opcao ? r.opcao.id : null, opcao_rotulo: r.opcao ? r.opcao.rotulo : null, qtd_veiculos: r.qtd, valor_base: r.base,
        sob_consulta: r.consulta ? 1 : 0, subtotal: r.subtotal});
      for (const ex of r.extras) await t.ins('orcamento_item_extras', {item_id: iid, extra_id: ex.id, nome: ex.nome, preco_unit: ex.preco, quantidade: ex.qtd, subtotal: ex.sub});
    }
  });
  // Mensagem do WhatsApp: o WhatsApp não tem cores; usamos *negrito*, _itálico_ e emojis simples
  const icone = {veiculo: '🚗', buggy: '🚙', pessoa: '🎫'};
  const L = [`🌴 *NOVO ORÇAMENTO · ${e.nome.toUpperCase()}*`, `🔖 Código: *${codigo}*`, '━━━━━━━━━━━━━━━━'];
  calc.forEach((x, i) => {
    const r = x.r;
    L.push('', `*${i + 1}. ${x.p.nome.toUpperCase()}*`, `📅 ${dataBr(x.data)}   👥 ${x.pax} ${x.pax > 1 ? 'pessoas' : 'pessoa'}`);
    const rot = x.p.tipo === 'buggy' ? `${r.qtd} veículo(s) · ${r.opcao.rotulo}` : x.p.tipo === 'pessoa' ? `${x.pax} × ${brl(r.opcao.preco)}` : (r.opcao ? r.opcao.rotulo : '');
    L.push(r.consulta ? `${icone[x.p.tipo] || '🚗'} Transporte: _sob consulta (grupo grande)_`
      : x.p.tipo === 'pessoa' ? `🎫 Por pessoa: ${x.pax} × ${brl(r.opcao.preco)} = ${brl(r.base)}` : `${icone[x.p.tipo] || '🚗'} ${rot}: ${brl(r.base)}`);
    for (const ex of r.extras) L.push(`➕ ${ex.nome}: ${ex.qtd} × ${brl(ex.preco)} = ${brl(ex.sub)}`);
    L.push(`💵 Subtotal: *${brl(r.subtotal)}*`);
  });
  L.push('', '━━━━━━━━━━━━━━━━', `💰 *TOTAL ESTIMADO: ${brl(total)}*`);
  if (consulta) L.push('_+ itens sob consulta_');
  L.push('', `👤 ${c.nome}`);
  if (hosp) L.push(`🏨 ${hosp}`);
  if (obs) L.push(`📝 _${obs.replace(/[_*~]/g, '')}_`);
  L.push('', '_Enviado pelo site. Aguardo a confirmação!_ ✅');
  return {ok: true, codigo, total, whatsapp: e.whatsapp, mensagem: L.join('\n')};
};

// ---------------- Painel (empresa) ----------------
R['painel/login'] = async ({b, ip}) => {
  confereTentativas(ip);
  const u = await db.um('SELECT * FROM usuarios WHERE login = ?', [String(b.login || '').trim().toLowerCase()]);
  if (!u || !+u.ativo || !confereSenha(b.senha, u.senha_hash)) { falhou(ip); erro('Login ou senha incorretos', 401); }
  await db.upd('usuarios', {ultimo_acesso: agora()}, u.id);
  return {ok: true, token: token({t: 'usr', id: u.id}, 7)};
};
R['painel/eu'] = async (ctx) => {
  const u = await usuario(ctx), eid = u.papel === 'admin' ? int(u.ctx) : int(u.empresa_id);
  const e = eid ? await db.um('SELECT * FROM empresas WHERE id = ?', [eid]) : null;
  return {usuario: {nome: u.nome, login: u.login, papel: u.papel, trocar_senha: +u.trocar_senha}, empresa: empresaPublica(e)};
};
R['painel/senha'] = async (ctx) => {
  const u = await usuario(ctx), h = await db.valor('SELECT senha_hash FROM usuarios WHERE id = ?', [u.id]);
  if (!confereSenha(ctx.b.atual, h)) erro('Senha atual incorreta');
  const nova = String(ctx.b.nova || ''); if (nova.length < 8) erro('A nova senha precisa ter pelo menos 8 caracteres');
  await db.upd('usuarios', {senha_hash: hashSenha(nova), trocar_senha: 0}, u.id);
  return {ok: true};
};
R['painel/resumo'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx), ind = await indicadores(e.id);
  const hoje = db.dt(new Date()).slice(0, 10), fim = db.dt(new Date(Date.now() + 7 * 864e5)).slice(0, 10);
  const prox = await db.todos('SELECT * FROM agenda WHERE empresa_id = ? AND status = ? AND data_passeio >= ? AND data_passeio <= ? ORDER BY data_passeio, hora_saida', [e.id, 'agendado', hoje, fim]);
  return {indicadores: ind.total, serie: ind.serie, proximos: prox.map(a => ({...a, data_passeio: String(a.data_passeio).slice(0, 10)}))};
};
R['painel/orcamentos'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx), q = ctx.q;
  const st = ['enviado', 'confirmado', 'cancelado'].includes(q.get('status')) ? q.get('status') : null, busca = txt(q.get('q'), 60);
  let sql = `SELECT ${db.top(200)}id, codigo, cliente_nome, cliente_whatsapp, total_estimado, tem_sob_consulta, status, created_at FROM orcamentos WHERE empresa_id = ?`;
  const p = [e.id];
  if (st) { sql += ' AND status = ?'; p.push(st); }
  if (busca) { const dig = fone(busca); sql += ' AND (codigo LIKE ? OR cliente_nome LIKE ?' + (dig ? ' OR cliente_whatsapp LIKE ?' : '') + ')'; p.push(`%${busca}%`, `%${busca}%`); if (dig) p.push(`%${dig}%`); }
  return db.todos(sql + ' ORDER BY created_at DESC' + db.lim(200), p);
};
R['painel/orcamento'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx);
  let cod = String(ctx.q.get('codigo') || '').replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  if (cod && !cod.includes('-')) cod = e.codigo_prefixo + '-' + cod;   // aceita só os 5 caracteres
  const o = await db.um('SELECT * FROM orcamentos WHERE codigo = ? AND empresa_id = ?', [cod, e.id]);
  if (!o) erro('Código não encontrado. Confira se foi digitado corretamente.', 404);
  return orcamentoCompleto(o);
};
R['painel/confirmar'] = async (ctx) => {
  const [u, e] = await empresaCtx(ctx), b = ctx.b;
  const o = await db.um('SELECT * FROM orcamentos WHERE codigo = ? AND empresa_id = ?', [String(b.codigo || '').toUpperCase(), e.id]);
  if (!o) erro('Orçamento não encontrado', 404);
  if (o.status === 'confirmado') erro('Este orçamento já foi confirmado', 409);
  const forma = String(b.forma_pagamento || '');
  if (!['pix', 'cartao_credito', 'cartao_debito', 'dinheiro', 'transferencia', 'misto'].includes(forma)) erro('Escolha a forma de pagamento');
  const stpg = ['pendente', 'sinal_pago', 'pago'].includes(b.status_pagamento) ? b.status_pagamento : 'pendente';
  const orcado = Number(o.total_estimado), desc = Math.max(0, num(b.desconto)), acres = Math.max(0, num(b.acrescimo));
  const final = Math.round((orcado - desc + acres) * 100) / 100;
  if (final < 0) erro('O desconto é maior que o valor do orçamento');
  const pago = stpg === 'pago' ? final : Math.max(0, num(b.valor_pago));
  const itens = await db.todos('SELECT * FROM orcamento_itens WHERE orcamento_id = ?', [o.id]);
  const ag = {}; for (const it of b.itens || []) ag[int(it.id)] = it;
  for (const i of itens) if (!(dataOk((ag[i.id] || {}).data) || i.data_passeio)) erro(`Informe a data do passeio "${i.passeio_nome}"`);
  await db.transacao(async t => {
    const rid = await t.ins('reservas', {empresa_id: e.id, orcamento_id: o.id, forma_pagamento: forma, parcelas: Math.max(1, Math.min(24, int(b.parcelas) || 1)),
      valor_orcado: orcado, desconto: desc, acrescimo: acres, valor_final: final, valor_pago: pago, status_pagamento: stpg,
      observacoes: txt(b.observacoes, 1000), usuario_id: u.id, created_at: agora()});
    for (const i of itens) {
      const a = ag[i.id] || {}, orig = i.data_passeio ? String(i.data_passeio).slice(0, 10) : null, d = dataOk(a.data) || orig;
      await t.ins('agenda', {empresa_id: e.id, reserva_id: rid, orcamento_item_id: i.id, data_passeio: d, hora_saida: /^\d{2}:\d{2}$/.test(a.hora || '') ? a.hora : null,
        passeio_nome: i.passeio_nome, cliente_nome: o.cliente_nome, cliente_whatsapp: o.cliente_whatsapp, pessoas: i.pessoas,
        local_embarque: txt(a.local ?? o.hospedagem, 150), status: 'agendado', observacoes: txt(a.obs, 500), created_at: agora()});
      if (d !== orig) await t.upd('orcamento_itens', {data_passeio: d}, i.id);
    }
    await t.upd('orcamentos', {status: 'confirmado', updated_at: agora()}, o.id);
  });
  return {ok: true, orcamento: await orcamentoCompleto(await db.um('SELECT * FROM orcamentos WHERE id = ?', [o.id]))};
};
R['painel/pagamento'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx), b = ctx.b;
  const o = await db.um('SELECT * FROM orcamentos WHERE codigo = ? AND empresa_id = ?', [String(b.codigo || '').toUpperCase(), e.id]);
  const res = o ? await db.um('SELECT * FROM reservas WHERE orcamento_id = ?', [o.id]) : null;
  if (!res) erro('Reserva não encontrada', 404);
  const stpg = ['pendente', 'sinal_pago', 'pago'].includes(b.status_pagamento) ? b.status_pagamento : res.status_pagamento;
  await db.upd('reservas', {status_pagamento: stpg, valor_pago: stpg === 'pago' ? Number(res.valor_final) : Math.max(0, num(b.valor_pago ?? res.valor_pago))}, res.id);
  return {ok: true};
};
R['painel/cancelar'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx);
  const o = await db.um('SELECT * FROM orcamentos WHERE codigo = ? AND empresa_id = ?', [String(ctx.b.codigo || '').toUpperCase(), e.id]);
  if (!o) erro('Orçamento não encontrado', 404);
  await db.upd('orcamentos', {status: 'cancelado', updated_at: agora()}, o.id);
  const res = await db.um('SELECT id FROM reservas WHERE orcamento_id = ?', [o.id]);
  if (res) await db.q('UPDATE agenda SET status = ? WHERE reserva_id = ?', ['cancelado', res.id]);
  return {ok: true};
};
R['painel/agenda'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx), hoje = new Date();
  const de = dataOk(ctx.q.get('de')) || db.dt(new Date(hoje.getFullYear(), hoje.getMonth(), 1)).slice(0, 10);
  const ate = dataOk(ctx.q.get('ate')) || db.dt(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0)).slice(0, 10);
  const rows = await db.todos(`SELECT a.*, o.codigo, r.status_pagamento, r.valor_final, r.valor_pago FROM agenda a
    JOIN reservas r ON r.id = a.reserva_id JOIN orcamentos o ON o.id = r.orcamento_id
    WHERE a.empresa_id = ? AND a.data_passeio >= ? AND a.data_passeio <= ? ORDER BY a.data_passeio, a.hora_saida`, [e.id, de, ate]);
  return rows.map(a => ({id: a.id, data: String(a.data_passeio).slice(0, 10), hora: a.hora_saida, passeio: a.passeio_nome, cliente: a.cliente_nome,
    whatsapp: a.cliente_whatsapp, pessoas: a.pessoas, local: a.local_embarque, status: a.status, obs: a.observacoes, codigo: a.codigo,
    pagamento: a.status_pagamento, valor_final: Number(a.valor_final), valor_pago: Number(a.valor_pago)}));
};
R['painel/agenda/salvar'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx), b = ctx.b;
  const a = await db.um('SELECT * FROM agenda WHERE id = ? AND empresa_id = ?', [int(b.id), e.id]);
  if (!a) erro('Item da agenda não encontrado', 404);
  const d = {};
  if (['agendado', 'realizado', 'cancelado'].includes(b.status)) d.status = b.status;
  if (dataOk(b.data)) d.data_passeio = b.data;
  if ('hora' in b) d.hora_saida = /^\d{2}:\d{2}$/.test(b.hora || '') ? b.hora : null;
  if ('local' in b) d.local_embarque = txt(b.local, 150);
  await db.upd('agenda', d, a.id);
  return {ok: true};
};
R['painel/nota'] = async (ctx) => {   // nota já emitida para um orçamento (ou null)
  const [, e] = await empresaCtx(ctx);
  const o = await db.um('SELECT * FROM orcamentos WHERE codigo = ? AND empresa_id = ?', [String(ctx.q.get('codigo') || '').toUpperCase(), e.id]);
  const r = o ? await db.um('SELECT id FROM reservas WHERE orcamento_id = ?', [o.id]) : null;
  const n = r ? await db.um('SELECT * FROM notas WHERE reserva_id = ?', [r.id]) : null;
  return {nota: n ? {numero: numeroNota(n), token: notaToken(n), cliente_cpf: n.cliente_cpf, acompanhantes: n.acompanhantes, observacoes: n.observacoes, emitida_em: n.emitida_em} : null};
};
R['painel/nota/emitir'] = async (ctx) => {   // gera (ou atualiza) a nota de serviço de uma reserva confirmada
  const [, e] = await empresaCtx(ctx), b = ctx.b;
  const o = await db.um('SELECT * FROM orcamentos WHERE codigo = ? AND empresa_id = ?', [String(b.codigo || '').toUpperCase(), e.id]);
  if (!o) erro('Orçamento não encontrado', 404);
  if (o.status !== 'confirmado') erro('Confirme o orçamento antes de gerar a nota');
  const r = await db.um('SELECT * FROM reservas WHERE orcamento_id = ?', [o.id]);
  const dados = {cliente_nome: txt(b.cliente_nome, 150) || o.cliente_nome, cliente_cpf: txt(b.cliente_cpf, 20), cliente_telefone: o.cliente_whatsapp,
    acompanhantes: txt(b.acompanhantes, 500), observacoes: txt(b.observacoes, 1000)};
  let n = await db.um('SELECT * FROM notas WHERE reserva_id = ?', [r.id]);
  if (n) await db.upd('notas', dados, n.id);
  else {
    const ano = new Date().getFullYear();
    await db.transacao(async t => {
      const max = +(await t.valor('SELECT MAX(numero) AS m FROM notas WHERE empresa_id = ? AND ano = ?', [e.id, ano])) || 0;
      const numero = Math.max(max + 1, +e.nota_numero_inicial || 1);
      await t.ins('notas', {...dados, empresa_id: e.id, reserva_id: r.id, numero, ano, emitida_em: agora()});
    });
  }
  n = await db.um('SELECT * FROM notas WHERE reserva_id = ?', [r.id]);
  return {ok: true, numero: numeroNota(n), token: notaToken(n)};
};
R['nota'] = async (ctx) => {   // público: quem tem o link vê a nota
  const t = leToken(ctx.q.get('t'));
  const n = t && t.t === 'nota' ? await db.um('SELECT * FROM notas WHERE id = ?', [t.id]) : null;
  if (!n) erro('Nota não encontrada', 404);
  return montarNota(n);
};
R['painel/passeios'] = async (ctx) => { const [, e] = await empresaCtx(ctx); return catalogo(e.id, true); };
R['painel/categorias'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx);
  const cs = await db.todos('SELECT * FROM categorias WHERE empresa_id = ? ORDER BY ordem, id', [e.id]);
  const ps = await db.todos('SELECT categoria_id FROM passeios WHERE empresa_id = ? AND ativo = 1', [e.id]);
  return cs.map(c => ({id: c.id, nome: c.nome, descricao: c.descricao, ordem: c.ordem, ativo: +c.ativo, passeios: ps.filter(p => p.categoria_id === c.id).length}));
};
R['painel/categoria/salvar'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx), b = ctx.b;
  const nome = txt(b.nome, 80); if (!nome) erro('Informe o nome da categoria');
  const d = {nome, descricao: txt(b.descricao, 300), ordem: int(b.ordem), ativo: b.ativo === undefined || b.ativo ? 1 : 0};
  let id = int(b.id);
  if (id) { if (!+(await db.valor('SELECT COUNT(*) AS n FROM categorias WHERE id = ? AND empresa_id = ?', [id, e.id]))) erro('Categoria não encontrada', 404); await db.upd('categorias', d, id); }
  else id = await db.ins('categorias', {...d, empresa_id: e.id});
  return {ok: true, id};
};
R['painel/passeio/salvar'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx), b = ctx.b;
  const nome = txt(b.nome, 120); if (!nome) erro('Informe o nome do passeio');
  const tipo = ['veiculo', 'buggy', 'pessoa'].includes(b.tipo) ? b.tipo : 'veiculo';
  const ops = (b.opcoes || []).filter(o => txt(o.rotulo, 120) && num(o.preco) > 0);
  if (!ops.length) erro('Cadastre pelo menos uma opção de preço');
  const dados = {nome, regiao: txt(b.regiao, 60) || e.cidade_base || '', tipo_cobranca: tipo, inclui: txt((b.inclui || []).join('\n'), 4000),
    observacoes: txt(b.obs, 1000), ordem: int(b.ordem), ativo: b.ativo ? 1 : 0, categoria_id: null};
  if (int(b.categoria_id)) {
    if (!+(await db.valor('SELECT COUNT(*) AS n FROM categorias WHERE id = ? AND empresa_id = ?', [int(b.categoria_id), e.id]))) erro('Categoria inválida');
    dados.categoria_id = int(b.categoria_id);
  }
  let pid = int(b.id);
  await db.transacao(async t => {
    if (pid) { if (!+(await t.valor('SELECT COUNT(*) AS n FROM passeios WHERE id = ? AND empresa_id = ?', [pid, e.id]))) erro('Passeio não encontrado', 404); await t.upd('passeios', dados, pid); }
    else pid = await t.ins('passeios', {...dados, empresa_id: e.id, created_at: agora()});
    for (const [tab, lista] of [['passeio_opcoes', ops], ['passeio_extras', b.extras || []]]) {
      const manter = [];
      for (const [k, x] of lista.entries()) {
        let d;
        if (tab === 'passeio_opcoes') d = {rotulo: txt(x.rotulo, 120), capacidade: Math.max(1, Math.min(99, int(x.cap) || 1)), preco: num(x.preco), ordem: k, ativo: 1};
        else { const n = txt(x.nome, 120); if (!n || num(x.preco) <= 0) continue; d = {nome: n, preco: num(x.preco), ordem: k, ativo: 1}; }
        let xid = int(x.id);
        if (xid && +(await t.valor(`SELECT COUNT(*) AS n FROM ${tab} WHERE id = ? AND passeio_id = ?`, [xid, pid]))) await t.upd(tab, d, xid);
        else xid = await t.ins(tab, {...d, passeio_id: pid});
        manter.push(xid);
      }
      await t.q(`UPDATE ${tab} SET ativo = 0 WHERE passeio_id = ? AND id NOT IN (${manter.map(int).join(',') || 0})`, [pid]);
    }
  });
  return {ok: true, id: pid};
};
R['painel/upload'] = async (ctx) => {   // foto já redimensionada no navegador, enviada em base64 (JPEG)
  const [, e] = await empresaCtx(ctx), b = ctx.b;
  const m = String(b.foto || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) erro('Envie uma foto JPG');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > 6 * 1024 * 1024) erro('Imagem muito grande');
  if (buf[0] !== 0xFF || buf[1] !== 0xD8 || buf[2] !== 0xFF) erro('Arquivo não é uma foto JPG válida');
  let rel;
  try { rel = await guardarFoto(buf, e.slug); } catch (er) { console.error('FTP:', er.message); erro('Não foi possível enviar a foto para o FTP', 502); }
  if (b.tipo === 'logo') await db.upd('empresas', {logo: rel}, e.id);
  else if (b.tipo === 'capa') await db.upd('empresas', {imagem_capa: rel}, e.id);
  else if (int(b.passeio_id)) await db.q('UPDATE passeios SET imagem = ? WHERE id = ? AND empresa_id = ?', [rel, int(b.passeio_id), e.id]);
  return {ok: true, caminho: foto(rel)};
};
R['painel/empresa'] = async (ctx) => {
  const [, e] = await empresaCtx(ctx), b = ctx.b;
  const wa = fone(b.whatsapp ?? e.whatsapp); if (wa.length < 12) erro('Informe o WhatsApp com DDI e DDD, ex.: 5581999999999');
  await db.upd('empresas', {nome: txt(b.nome, 120) || e.nome, whatsapp: wa, instagram: txt(String(b.instagram || '').replace(/^@/, ''), 60),
    cidade_base: txt(b.cidade_base, 80), frase_capa: txt(b.frase_capa, 300), sobre: txt(b.sobre, 1000)}, e.id);
  return {ok: true};
};
R['painel/empresa/nota'] = async (ctx) => {   // dados que aparecem na nota de serviço
  const [, e] = await empresaCtx(ctx), b = ctx.b;
  await db.upd('empresas', {nota_titulo: txt(b.nota_titulo, 150), nota_titular: txt(b.nota_titular, 150), nota_documento: txt(b.nota_documento, 30),
    nota_endereco: txt(b.nota_endereco, 200), nota_cidade: txt(b.nota_cidade, 80), nota_cep: txt(b.nota_cep, 10), nota_email: txt(b.nota_email, 150),
    nota_telefone: txt(fone(b.nota_telefone), 20), nota_facebook: txt(b.nota_facebook, 80), nota_responsavel: txt(b.nota_responsavel, 120),
    nota_meios_pagamento: txt(b.nota_meios_pagamento, 300), nota_condicoes: txt(b.nota_condicoes, 1000),
    nota_numero_inicial: Math.max(1, int(b.nota_numero_inicial) || 1)}, e.id);
  return {ok: true};
};

// ---------------- Administrador da plataforma ----------------
R['admin/resumo'] = async (ctx) => {
  await admin(ctx); const ind = await indicadores(null);
  const emps = await db.todos('SELECT id, slug, nome, whatsapp, ativo FROM empresas ORDER BY nome');
  return {total: ind.total, serie: ind.serie, empresas: emps.map(x => ({...x, indicadores: ind.por_empresa[x.id] || null}))};
};
R['admin/empresas'] = async (ctx) => {
  await admin(ctx);
  const emps = await db.todos('SELECT * FROM empresas ORDER BY nome');
  const us = await db.todos("SELECT id, empresa_id, nome, login, ativo, trocar_senha, ultimo_acesso FROM usuarios WHERE papel = 'empresa' ORDER BY nome");
  return emps.map(x => ({...x, usuarios: us.filter(u => u.empresa_id === x.id)}));
};
R['admin/empresa/salvar'] = async (ctx) => {
  await admin(ctx); const b = ctx.b;
  const slug = String(b.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, ''), nome = txt(b.nome, 120), wa = fone(b.whatsapp);
  const pref = (String(b.codigo_prefixo || '').replace(/[^A-Za-z0-9]/g, '') || slug.slice(0, 3)).toUpperCase().slice(0, 4);
  if (!nome || slug.length < 3) erro('Informe nome e endereço (mínimo 3 letras)');
  if (wa.length < 12) erro('WhatsApp com DDI e DDD, ex.: 5581999999999');
  let id = int(b.id);
  if (+(await db.valor('SELECT COUNT(*) AS n FROM empresas WHERE slug = ? AND id <> ?', [slug, id]))) erro('Este endereço já está em uso');
  const d = {slug, nome, whatsapp: wa, codigo_prefixo: pref, cidade_base: txt(b.cidade_base, 80), instagram: txt(String(b.instagram || '').replace(/^@/, ''), 60), ativo: b.ativo ? 1 : 0};
  if (id) await db.upd('empresas', d, id); else id = await db.ins('empresas', {...d, created_at: agora()});
  return {ok: true, id};
};
R['admin/usuario/salvar'] = async (ctx) => {
  await admin(ctx); const b = ctx.b;
  let id = int(b.id); const eid = int(b.empresa_id);
  const login = String(b.login || '').toLowerCase().replace(/[^a-z0-9._-]/g, ''), nome = txt(b.nome, 120), senha = String(b.senha || '');
  if (!nome || login.length < 3) erro('Informe nome e login (mínimo 3 caracteres)');
  if (!id && !+(await db.valor('SELECT COUNT(*) AS n FROM empresas WHERE id = ?', [eid]))) erro('Empresa inválida');
  if (+(await db.valor('SELECT COUNT(*) AS n FROM usuarios WHERE login = ? AND id <> ?', [login, id]))) erro('Este login já existe');
  if (!id && senha.length < 8) erro('Senha provisória com pelo menos 8 caracteres');
  const d = {nome, login, ativo: b.ativo ? 1 : 0};
  if (senha) { if (senha.length < 8) erro('Senha com pelo menos 8 caracteres'); d.senha_hash = hashSenha(senha); d.trocar_senha = 1; }
  if (id) { if (!+(await db.valor("SELECT COUNT(*) AS n FROM usuarios WHERE id = ? AND papel = 'empresa'", [id]))) erro('Usuário inválido'); await db.upd('usuarios', d, id); }
  else id = await db.ins('usuarios', {...d, empresa_id: eid, papel: 'empresa', created_at: agora()});
  return {ok: true, id};
};
R['admin/orcamentos'] = async (ctx) => {   // orçamentos recebidos (todas as empresas ou uma)
  await admin(ctx); const q = ctx.q;
  const eid = int(q.get('empresa_id')), st = ['enviado', 'confirmado', 'cancelado'].includes(q.get('status')) ? q.get('status') : null, busca = txt(q.get('q'), 60);
  let sql = `SELECT ${db.top(300)}o.id, o.codigo, o.cliente_nome, o.cliente_whatsapp, o.total_estimado, o.tem_sob_consulta, o.status, o.created_at,
    e.id AS empresa_id, e.nome AS empresa_nome, r.valor_final FROM orcamentos o JOIN empresas e ON e.id = o.empresa_id
    LEFT JOIN reservas r ON r.orcamento_id = o.id WHERE 1 = 1`;
  const p = [];
  if (eid) { sql += ' AND o.empresa_id = ?'; p.push(eid); }
  if (st) { sql += ' AND o.status = ?'; p.push(st); }
  if (busca) { const dig = fone(busca); sql += ' AND (o.codigo LIKE ? OR o.cliente_nome LIKE ?' + (dig ? ' OR o.cliente_whatsapp LIKE ?' : '') + ')'; p.push(`%${busca}%`, `%${busca}%`); if (dig) p.push(`%${dig}%`); }
  return db.todos(sql + ' ORDER BY o.created_at DESC' + db.lim(300), p);
};
R['admin/orcamento'] = async (ctx) => {
  await admin(ctx);
  const cod = String(ctx.q.get('codigo') || '').replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  const o = await db.um('SELECT o.*, e.nome AS empresa_nome FROM orcamentos o JOIN empresas e ON e.id = o.empresa_id WHERE o.codigo = ?', [cod]);
  if (!o) erro('Orçamento não encontrado', 404);
  return {...(await orcamentoCompleto(o)), empresa: o.empresa_nome};
};
R['admin/acessar'] = async (ctx) => {   // o admin abre o painel de uma empresa (ex.: cadastrar o catálogo dela)
  const u = await admin(ctx), eid = int(ctx.b.empresa_id);
  if (!+(await db.valor('SELECT COUNT(*) AS n FROM empresas WHERE id = ?', [eid]))) erro('Empresa inválida');
  return {ok: true, token: token({t: 'usr', id: u.id, ctx: eid}, 7)};
};
R['admin/sair-empresa'] = async (ctx) => { const u = await admin(ctx); return {ok: true, token: token({t: 'usr', id: u.id}, 7)}; };

// ---------------------------------------------------------------------
// Servidor HTTP(S)
// ---------------------------------------------------------------------
function cors(req, res) {
  const o = (req.headers.origin || '').replace(/\/$/, '');
  if (o && (cfg.CORS_ORIGENS.includes(o) || cfg.CORS_ORIGENS.includes('*'))) {
    res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Token-Cliente, ngrok-skip-browser-warning');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}
function json(res, status, dados) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
  res.end(JSON.stringify(dados));
}
function lerCorpo(req, limite = 9 * 1024 * 1024) {
  return new Promise((ok, falha) => {
    const partes = []; let tam = 0;
    req.on('data', c => { tam += c.length; if (tam > limite) { falha(new Erro('Envio muito grande', 413)); req.destroy(); } else partes.push(c); });
    req.on('end', () => { const s = Buffer.concat(partes).toString('utf8'); if (!s) return ok({}); try { const j = JSON.parse(s); ok(j && typeof j === 'object' ? j : {}); } catch (e) { falha(new Erro('JSON inválido')); } });
    req.on('error', falha);
  });
}
const baixando = new Map();
async function servirFoto(res, rel) {
  if (!/^[a-z0-9-]+\/[A-Za-z0-9_-]+\.jpg$/.test(rel)) return json(res, 404, {erro: 'Foto não encontrada'});
  const loc = path.join(CACHE, rel);
  try {
    if (!fs.existsSync(loc)) {
      if (!baixando.has(rel)) baixando.set(rel, comFTP(cfg, f => f.baixar(`/${cfg.FTP_PASTA}/${rel}`)).then(buf => { fs.mkdirSync(path.dirname(loc), {recursive: true}); fs.writeFileSync(loc, buf); }).finally(() => baixando.delete(rel)));
      await baixando.get(rel);
    }
    res.writeHead(200, {'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*'});
    fs.createReadStream(loc).pipe(res);
  } catch (er) { json(res, 404, {erro: 'Foto não encontrada'}); }
}

async function atender(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/saude') return json(res, 200, {ok: true, hora: agora()});
  if (url.pathname.startsWith('/foto/') && req.method === 'GET') return servirFoto(res, decodeURIComponent(url.pathname.slice(6)));
  if (url.pathname !== '/api' && url.pathname !== '/api.php') return json(res, 404, {erro: 'Não encontrado'});
  const rota = url.searchParams.get('r') || '', fn = R[rota];
  if (!fn) return json(res, 404, {erro: 'Rota não encontrada'});
  try {
    const b = req.method === 'POST' ? await lerCorpo(req) : {};
    const auth = String(req.headers.authorization || '');
    const ctx = {q: url.searchParams, b, ip: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(),
      tokenPainel: auth.startsWith('Bearer ') ? auth.slice(7) : '', tokenCliente: req.headers['x-token-cliente'] || ''};
    const r = await fn(ctx);
    json(res, rota === 'cliente/cadastro' || rota === 'orcamento/enviar' ? 201 : 200, r);
  } catch (er) {
    if (er instanceof Erro) return json(res, er.status, {erro: er.message});
    console.error(new Date().toISOString(), rota, er);
    json(res, 500, {erro: 'Erro interno no servidor'});
  }
}

(async () => {
  await db.iniciar();
  let srv;
  if (cfg.HTTPS_PFX) srv = https.createServer({pfx: fs.readFileSync(cfg.HTTPS_PFX), passphrase: cfg.HTTPS_PFX_SENHA}, atender);
  else if (cfg.HTTPS_CERT && cfg.HTTPS_KEY) srv = https.createServer({cert: fs.readFileSync(cfg.HTTPS_CERT), key: fs.readFileSync(cfg.HTTPS_KEY)}, atender);
  else { srv = http.createServer(atender); console.warn('ATENÇÃO: rodando sem HTTPS. O site na Vercel (https) só consegue chamar a API com HTTPS.'); }
  srv.requestTimeout = 60000;
  srv.listen(cfg.PORTA, () => console.log(`Servidor de passeios no ar na porta ${cfg.PORTA} (${cfg.HTTPS_PFX || cfg.HTTPS_CERT ? 'https' : 'http'}) · banco: ${cfg.DB_DRIVER}`));
})().catch(er => { console.error('Falha ao iniciar:', er.message); process.exit(1); });
