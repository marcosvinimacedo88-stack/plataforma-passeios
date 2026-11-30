/* Funções compartilhadas pelas três telas */
window.App = (() => {
  const API = String(window.API_URL || '').replace(/\/$/, '');
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const brl = v => (Number(v) || 0).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
  const dataBr = d => d ? String(d).slice(0, 10).split('-').reverse().join('/') : 'a definir';
  const dataHoraBr = d => d ? dataBr(d) + ' ' + String(d).slice(11, 16) : '';
  const hoje = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const fone = w => { const d = String(w || '').replace(/\D/g, ''); const n = d.startsWith('55') ? d.slice(2) : d;
    return n.length >= 10 ? `(${n.slice(0, 2)}) ${n.slice(2, n.length - 4)}-${n.slice(-4)}` : d; };
  const waLink = (num, txt = '') => `https://wa.me/${String(num).replace(/\D/g, '')}${txt ? '?text=' + encodeURIComponent(txt) : ''}`;
  const NOMES = {enviado: 'Aguardando', confirmado: 'Confirmado', cancelado: 'Cancelado', pendente: 'Pagamento pendente',
    sinal_pago: 'Sinal pago', pago: 'Pago', agendado: 'Agendado', realizado: 'Realizado',
    pix: 'Pix', cartao_credito: 'Cartão de crédito', cartao_debito: 'Cartão de débito', dinheiro: 'Dinheiro', transferencia: 'Transferência', misto: 'Misto'};
  const chip = s => `<span class="chip st-${esc(s)}">${esc(NOMES[s] || s)}</span>`;

  /* Tokens de login: "cli" = cliente do site, "usr" = painel (empresa/admin) */
  const token = {
    get: k => { try { return localStorage.getItem('tok_' + k) || ''; } catch (e) { return ''; } },
    set: (k, v) => { try { v ? localStorage.setItem('tok_' + k, v) : localStorage.removeItem('tok_' + k); } catch (e) { /* sem armazenamento */ } },
  };
  async function api(rota, dados) {
    const headers = {'ngrok-skip-browser-warning': '1'}, init = {headers};
    const tc = token.get('cli'), tu = token.get('usr');
    if (tc) headers['X-Token-Cliente'] = tc;
    if (tu) headers['Authorization'] = 'Bearer ' + tu;
    if (dados !== undefined) { init.method = 'POST'; headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(dados); }
    let r, j;
    try { r = await fetch(API + '/api?r=' + rota, init); j = await r.json(); }
    catch (e) { throw Object.assign(new Error('Sem conexão com o servidor. Tente novamente.'), {status: 0}); }
    if (!r.ok) throw Object.assign(new Error(j.erro || 'Erro inesperado'), {status: r.status});
    return j;
  }
  /* Reduz a foto no navegador (máx. 1600 px) e devolve JPEG em base64 */
  function fotoJpeg(file, max = 1600) {
    return new Promise((ok, falha) => {
      if (!file || !/^image\//.test(file.type)) return falha(new Error('Escolha uma imagem'));
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.84));
      };
      img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('Não foi possível ler a imagem')); };
      img.src = url;
    });
  }
  function toast(m) { let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = m; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2600); }
  function modal(html, cls = '') {
    const m = document.createElement('div'); m.className = 'modal ' + cls; m.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => { m.remove(); document.removeEventListener('keydown', k); };
    const k = e => { if (e.key === 'Escape') close(); };
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', k); document.body.appendChild(m);
    const f = m.querySelector('input,select,textarea,button:not(.x)'); if (f) setTimeout(() => f.focus(), 30);
    return {el: m, close};
  }
  /* Fotos servidas pela API: carregadas com o cabeçalho que pula o aviso do ngrok (plano gratuito) */
  const fotos = new Map();
  function foto(img) {
    const s = img.getAttribute('src') || '', abs = img.src || '';
    if (!/\/foto\//.test(abs) || (API && !abs.startsWith(API)) || (!API && !abs.startsWith(location.origin)) || img.dataset.fx === s) return;
    img.dataset.fx = s;
    if (!fotos.has(s)) fotos.set(s, fetch(s, {headers: {'ngrok-skip-browser-warning': '1'}}).then(r => r.ok ? r.blob() : Promise.reject()).then(b => URL.createObjectURL(b)));
    fotos.get(s).then(u => { if (img.dataset.fx === s) img.src = u; }).catch(() => fotos.delete(s));
  }
  if (window.API_NGROK || /ngrok/.test(API)) new MutationObserver(ms => { for (const m of ms) {
      if (m.type === 'attributes') { if (m.target.tagName === 'IMG') foto(m.target); continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.tagName === 'IMG') foto(n); else n.querySelectorAll?.('img').forEach(foto); } } })
    .observe(document, {childList: true, subtree: true, attributes: true, attributeFilter: ['src']});
  new MutationObserver(() => { for (const c of $$('.stack td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; } })
    .observe(document, {childList: true, subtree: true});
  return {$, $$, esc, brl, dataBr, dataHoraBr, hoje, fone, waLink, chip, NOMES, api, token, fotoJpeg, toast, modal};
})();
