'use strict';

/* ================= Sorteio Amigo Secreto — front-end ================= */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function showView(name) {
  for (const v of $$('.view')) v.hidden = true;
  const view = $('#view-' + name);
  if (view) view.hidden = false;
  window.scrollTo({ top: 0, behavior: 'auto' });
}

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/* ---------------- estado do formulário ---------------- */

const state = {
  participants: [
    { id: uid(), name: '', exclude: new Set() },
    { id: uid(), name: '', exclude: new Set() },
    { id: uid(), name: '', exclude: new Set() },
  ],
};

function uid() { return 'u' + Math.random().toString(36).slice(2, 10); }

function renderParticipants() {
  const box = $('#participants');
  box.innerHTML = '';
  state.participants.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'p-row';
    row.innerHTML = `
      <span class="p-num">${i + 1}</span>
      <input type="text" class="p-name" maxlength="60" autocomplete="off"
             placeholder="Nome do participante ${i + 1}"
             aria-label="Nome do participante ${i + 1}">
      <button type="button" class="p-del" title="Remover participante"
              aria-label="Remover participante ${i + 1}">×</button>`;
    const input = $('.p-name', row);
    input.value = p.name;
    input.addEventListener('input', () => {
      p.name = input.value;
      renderRestrictions();
    });
    const del = $('.p-del', row);
    del.disabled = state.participants.length <= 2;
    del.addEventListener('click', () => {
      state.participants = state.participants.filter((x) => x.id !== p.id);
      for (const other of state.participants) other.exclude.delete(p.id);
      renderParticipants();
    });
    box.appendChild(row);
  });
  renderRestrictions();
}

function renderRestrictions() {
  const box = $('#restrictions-list');
  const named = state.participants.filter((p) => p.name.trim());
  box.innerHTML = '';
  if (named.length < 2) {
    box.innerHTML = '<p class="muted">Preencha os nomes para escolher restrições.</p>';
    return;
  }
  for (const owner of named) {
    const group = document.createElement('div');
    group.className = 'r-group';
    const label = document.createElement('span');
    label.className = 'r-owner';
    label.textContent = owner.name.trim() + ' não sorteia:';
    group.appendChild(label);
    for (const target of named) {
      if (target.id === owner.id) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (owner.exclude.has(target.id) ? ' on' : '');
      chip.textContent = target.name.trim();
      chip.setAttribute('aria-pressed', owner.exclude.has(target.id) ? 'true' : 'false');
      chip.addEventListener('click', () => {
        if (owner.exclude.has(target.id)) owner.exclude.delete(target.id);
        else owner.exclude.add(target.id);
        renderRestrictions();
      });
      group.appendChild(chip);
    }
    box.appendChild(group);
  }
}

function showError(msg) {
  const el = $('#form-error');
  if (!msg) { el.hidden = true; el.textContent = ''; return; }
  el.textContent = msg;
  el.hidden = false;
}

async function handleCreate(ev) {
  ev.preventDefault();
  showError('');

  const title = $('#draw-title').value.trim();
  const value = $('#draw-value').value.trim();
  const organizerName = $('#my-name').value.trim();

  const participants = [];
  const seen = new Set();
  for (const p of state.participants) {
    const name = p.name.trim().replace(/\s+/g, ' ');
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) {
      showError(`Nome duplicado: "${name}". Cada participante precisa de um nome único.`);
      return;
    }
    seen.add(key);
    participants.push({
      name,
      exclude: Array.from(p.exclude)
        .map((id) => (state.participants.find((x) => x.id === id) || {}).name || '')
        .map((n) => n.trim())
        .filter(Boolean),
    });
  }

  if (participants.length < 2) {
    showError('Adicione pelo menos 2 participantes para sortear.');
    return;
  }

  const btn = $('#submit-btn');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Sorteando…';

  try {
    const res = await fetch('/api/draws', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, value, organizerName, participants }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError(data.error || 'Não foi possível criar o sorteio. Tente novamente.');
      return;
    }
    // guarda o painel para "continuar depois"
    try {
      const saved = JSON.parse(localStorage.getItem('sa:panels') || '{}');
      saved[data.panelToken] = title || 'Amigo Secreto';
      localStorage.setItem('sa:panels', JSON.stringify(saved));
    } catch { /* sem localStorage, tudo bem */ }
    location.href = '/painel/' + data.panelToken;
  } catch {
    showError('Falha de conexão com o servidor. Tente novamente.');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

/* ---------------- painel do organizador ---------------- */

function renderResume() {
  const box = $('#resume-box');
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('sa:panels') || '{}'); } catch { saved = {}; }
  const entries = Object.entries(saved).slice(-3);
  if (!entries.length) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = '<strong>Seus sorteios:</strong> ' + entries.map(([tok, t]) =>
    `<a href="/painel/${esc(tok)}">${esc(t)}</a>`).join(' · ');
}

async function loadPanel(panelToken) {
  showView('panel');
  let data;
  try {
    const res = await fetch('/api/panel/' + encodeURIComponent(panelToken));
    data = await res.json();
    if (!res.ok) throw new Error(data.error || 'not found');
  } catch {
    $('#panel-title').textContent = 'Painel não encontrado';
    $('#panel-meta').textContent = 'Este link de painel não existe. Peça um novo link para quem criou o sorteio.';
    $('#panel-list').innerHTML = '';
    $('#panel-self').hidden = true;
    return;
  }

  $('#panel-title').textContent = data.title;
  const meta = ['Criado em ' + formatDate(data.createdAt)];
  if (data.value) meta.push('Presente: ' + data.value);
  $('#panel-meta').textContent = meta.join(' · ');

  // resultado do próprio organizador (só o dele)
  const self = $('#panel-self');
  if (data.organizer) {
    self.hidden = false;
    $('#panel-self-link').href = '/resultado/' + data.organizer.token;
    $('#panel-self-link').textContent = 'Ver meu resultado (' + data.organizer.name + ')';
  } else {
    self.hidden = true;
  }

  // lista de links (sem resultados)
  const list = $('#panel-list');
  list.innerHTML = '';
  for (const p of data.participants) {
    const url = location.origin + '/resultado/' + p.token;
    const li = document.createElement('li');
    li.className = 'link-item';
    li.innerHTML = `
      <span class="link-name">${esc(p.name)}</span>
      <span class="link-masked" aria-hidden="true">●●●●●●●●●●●●</span>
      <span class="link-actions">
        <button type="button" class="btn btn-outline" data-act="copy">Copiar</button>
        <button type="button" class="btn btn-whatsapp" data-act="wa">WhatsApp</button>
        <button type="button" class="btn btn-mail" data-act="mail">E-mail</button>
      </span>`;
    const msg = `Oi, ${p.name}! 🎄 Você foi sorteado(a) no "${data.title}". Abra seu link secreto para descobrir quem você pegou: ${url}`;
    $('[data-act="copy"]', li).addEventListener('click', async () => {
      const ok = await copyText(url);
      toast(ok ? 'Link de ' + p.name + ' copiado!' : 'Não foi possível copiar.');
    });
    $('[data-act="wa"]', li).addEventListener('click', () => {
      window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank', 'noopener');
    });
    $('[data-act="mail"]', li).addEventListener('click', () => {
      const subject = encodeURIComponent(data.title + ' — seu resultado secreto 🎄');
      const body = encodeURIComponent(msg);
      location.href = `mailto:?subject=${subject}&body=${body}`;
    });
    list.appendChild(li);
  }

  const panelUrl = location.origin + '/painel/' + panelToken;
  $('#panel-url').value = panelUrl;
  $('#copy-panel').onclick = async () => {
    const ok = await copyText(panelUrl);
    toast(ok ? 'Link do painel copiado!' : 'Não foi possível copiar.');
  };
}

/* ---------------- resultado ---------------- */

async function loadResult(token) {
  showView('result');
  $('#result-error').hidden = true;
  let data;
  try {
    const res = await fetch('/api/result/' + encodeURIComponent(token));
    data = await res.json();
    if (!res.ok) throw new Error(data.error || 'invalid');
  } catch (e) {
    $('.result-card').hidden = true;
    $('.result-privacy').hidden = true;
    const err = $('#result-error');
    err.textContent = (e && e.message) || 'Link inválido. Peça um novo link para quem organizou o sorteio.';
    err.hidden = false;
    return;
  }
  $('.result-card').hidden = false;
  $('.result-privacy').hidden = false;
  $('#result-title').textContent = data.title;
  $('#result-name').textContent = data.name;
  $('#result-drawn').textContent = data.drawnName;
  const val = $('#result-value');
  if (data.value) {
    val.hidden = false;
    val.textContent = 'Valor do presente: ' + data.value;
  } else {
    val.hidden = true;
  }
  $('#result-meta').textContent = 'Sorteado em ' + formatDate(data.createdAt);
}

/* ---------------- aviso de acesso local ---------------- */

function isLocalAccess() {
  const h = location.hostname;
  return (
    h === 'localhost' || h === '127.0.0.1' || h === '::1' ||
    /^192\.168\./.test(h) || /^10\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^169\.254\./.test(h) ||
    /\.local$/i.test(h) || /^\d{1,3}(\.\d{1,3}){3}$/.test(h)
  );
}

function showLocalWarning() {
  if (!isLocalAccess()) return;
  const html =
    '⚠️ Você está acessando por <strong>' + esc(location.host) +
    '</strong> (rede local). Os links criados por aqui <strong>não abrem fora de casa</strong>. ' +
    'Pegue o endereço público no ZimaOS → container <code>sorteioamigo-tunnel</code> → Logs ' +
    '(um <code>https://....trycloudflare.com</code>), acesse por ele e crie/reenvie os links por lá.';
  for (const id of ['warn-home', 'warn-panel']) {
    const el = document.getElementById(id);
    if (el) { el.innerHTML = html; el.hidden = false; }
  }
}

/* ---------------- rotas ---------------- */

function route() {
  const path = location.pathname;
  let m = path.match(/^\/resultado\/(.+)$/);
  if (m) { loadResult(m[1]); return; }
  m = path.match(/^\/painel\/(.+)$/);
  if (m) { loadPanel(m[1]); return; }
  showView('home');
  renderResume();
}

document.addEventListener('DOMContentLoaded', () => {
  renderParticipants();
  $('#create-form').addEventListener('submit', handleCreate);
  $('#add-participant').addEventListener('click', () => {
    if (state.participants.length >= 100) return;
    state.participants.push({ id: uid(), name: '', exclude: new Set() });
    renderParticipants();
    const inputs = $$('.p-name');
    inputs[inputs.length - 1].focus();
  });
  route();
  showLocalWarning();
});
