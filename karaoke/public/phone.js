'use strict';

/* ============ Karaokê da Família — página do celular (/f) ============ */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

const norm = (s) =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const thumbOf = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

let st = null;
let toastTimer = null;

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

async function api(path, opts) {
  const o = Object.assign({}, opts);
  o.headers = Object.assign({}, o.headers || {});
  const pin = admPin();
  if (pin) o.headers['X-Admin-Pin'] = pin;
  const res = await fetch(path, o);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.needPin) {
    const typed = window.prompt('PIN do dono (só para ações de administração):');
    if (typed && typed.trim()) {
      localStorage.setItem('karaoke:pin', typed.trim());
      o.headers['X-Admin-Pin'] = typed.trim();
      const r2 = await fetch(path, o);
      const d2 = await r2.json().catch(() => ({}));
      if (!r2.ok) throw new Error(d2.error || 'Erro ' + r2.status);
      return d2;
    }
    throw new Error('Ação bloqueada — precisa do PIN do dono.');
  }
  if (!res.ok) throw new Error(data.error || 'Erro ' + res.status);
  return data;
}

function post(path, body) {
  return api(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
}

function voterId() {
  let v = localStorage.getItem('karaoke:voter');
  if (!v) {
    v = 'v' + Math.random().toString(36).slice(2, 12);
    localStorage.setItem('karaoke:voter', v);
  }
  return v;
}

// ---------------------------------------------------------------- estado

async function refreshState() {
  try {
    st = await api('/api/state');
    render();
  } catch { /* offline momentâneo */ }
}

function render() {
  if (!st) return;

  // ---- faixa "tocando agora"
  const now = $('#phone-now');
  if (st.current) {
    now.hidden = false;
    $('#pn-thumb').src = thumbOf(st.current.videoId);
    $('#pn-title').textContent = st.current.title;
    $('#pn-singer').textContent = '🎤 ' + st.current.singer;
    $('#pn-status').textContent = st.current.endedAt ? '⏳ votação aberta' : '▶ tocando agora';
    $('#pn-status').style.color = st.current.endedAt ? 'var(--gold)' : 'var(--cyan)';
  } else {
    now.hidden = true;
  }

  // ---- badge da fila
  $('#fila-badge').textContent = st.queue.length ? `(${st.queue.length})` : '';

  // ---- voto AO VIVO: abre enquanto a música toca, fecha no fim e mostra a nota
  const vote = $('#vote-card');
  const live = Boolean(st.current && !st.current.endedAt);
  const closed = Boolean(st.current && st.current.endedAt);
  const canVote = live;
  vote.hidden = false;
  vote.classList.toggle('locked', !canVote);
  vote.classList.toggle('closed', closed);
  $('#vote-range').disabled = !canVote;
  $('#vote-send').disabled = !canVote;

  if (live) {
    const v = st.votes || {};
    const n = v.count || 0;
    $('#vote-state').textContent = n
      ? `🔴 votação ao vivo · ${n} voto(s) até agora`
      : '🔴 votação ao vivo — dê sua nota agora!';
    $('#vote-song').textContent = `${st.current.singer} canta “${st.current.title}”`;
    const myId = voterId();
    const already = st.myVotes && st.myVotes.includes(myId);
    const saved = Number(localStorage.getItem('karaoke:lastVote'));
    if (already) {
      $('#vote-thanks').hidden = false;
      $('#vote-thanks').textContent = `Sua nota: ${saved} ✓ (pode mudar)`;
      $('#vote-send').textContent = 'Atualizar nota ✨';
    } else {
      $('#vote-thanks').hidden = true;
      $('#vote-send').textContent = 'Enviar minha nota ✨';
    }
  } else if (closed) {
    const v = st.votes || {};
    const nota = v.count ? `⭐ ${v.avg}` : 'sem votos';
    $('#vote-state').textContent = `✅ votação encerrada — ${nota}`;
    $('#vote-song').textContent = `${st.current.singer} cantou “${st.current.title}”`;
    $('#vote-thanks').hidden = true;
    $('#vote-send').textContent = 'Votação encerrada';
  } else {
    $('#vote-state').textContent = 'assim que alguém começar a cantar, a votação abre aqui';
    $('#vote-song').textContent = 'Ninguém cantando agora';
    $('#vote-thanks').hidden = true;
    $('#vote-send').textContent = 'Aguardando alguém cantar ⏳';
  }

  // ---- rodada anterior
  const rc = $('#round-card');
  if (st.lastRound) {
    rc.hidden = false;
    rc.className = 'round-card';
    rc.innerHTML = `
      <div class="muted small">Última rodada</div>
      <div class="rc-score">⭐ ${st.lastRound.avg}</div>
      <div class="rc-meta">${esc(st.lastRound.singer)} · “${esc(st.lastRound.title)}” · ${st.lastRound.count} voto(s)</div>`;
  } else {
    rc.hidden = true;
  }

  // ---- fila
  const ql = $('#queue-list');
  $('#queue-empty').hidden = st.queue.length > 0;
  const me = deviceId();
  let acumulado = 0;
  ql.innerHTML = st.queue
    .map((q, i) => {
      const meu = Boolean(q.device && q.device === me);
      const espera = acumulado;
      acumulado += durationSeconds(q.duration) || 210; // 3min30 como média quando não sabem a duração
      const label = espera ? `⏳ ~${Math.max(1, Math.round(espera / 60))} min` : '⏳ a seguir';
      return `
      <div class="fila-pos${meu ? ' mine' : ''}">
        <span class="fp-n">${i + 1}</span>
        <div class="fp-info">
          <div class="fp-title">${esc(q.title)}</div>
          <div class="fp-singer">🎤 ${esc(q.singer)}${meu ? ' · seu pedido' : ''}</div>
          <div class="fp-wait">${label}</div>
        </div>
        ${meu ? `<button class="fp-del" data-del="${esc(q.qid)}" title="Cancelar meu pedido">✕</button>` : ''}
      </div>`;
    })
    .join('');

  // ---- favoritos
  const fl = $('#favs-list');
  $('#favs-empty').hidden = st.favorites.length > 0;
  fl.innerHTML = st.favorites
    .map((f) => {
      return `
      <div class="song-row" data-id="${esc(f.videoId)}">
        <img src="${thumbOf(f.videoId)}" alt="" loading="lazy">
        <div class="sr-info">
          <div class="sr-title">${esc(f.title)}</div>
          <div class="sr-meta">na sua lista</div>
        </div>
        <button class="btn small primary" data-ask>Pedir</button>
        <button class="btn small ghost" data-unfav>✕</button>
      </div>`;
    })
    .join('');
}

// ---------------------------------------------------------------- pedir

async function loadInitial() {
  try {
    const data = await api('/api/songs?limit=20');
    renderResults(data.songs);
  } catch { /* fica vazio */ }
}

// "03:40" -> 220 segundos
function durationSeconds(d) {
  const m = String(d || '').match(/(\d+):(\d+)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

let lastResults = []; // últimos resultados da busca (para o menu ⋮)

function renderResults(songs) {
  lastResults = songs || [];
  const box = $('#results');
  $('#pedir-hint').hidden = songs.length > 0;
  box.innerHTML = songs
    .slice(0, 40)
    .map(
      (s) => `
      <div class="song-row" data-id="${esc(s.videoId)}">
        <img src="${thumbOf(s.videoId)}" alt="" loading="lazy">
        <div class="sr-info">
          <div class="sr-title">${esc(s.title)}</div>
          <div class="sr-meta">${esc(s.duration || '')}</div>
        </div>
        <button class="btn small primary" data-ask>Pedir 🎤</button>
        <button class="sr-more" data-more title="Mais opções" aria-label="Mais opções">⋮</button>
      </div>`
    )
    .join('');
}

// id deste aparelho: permite remover os próprios pedidos e votar uma vez
function deviceId() {
  let d = localStorage.getItem('karaoke:device');
  if (!d) {
    d = 'd' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem('karaoke:device', d);
  }
  return d;
}

function admPin() {
  return localStorage.getItem('karaoke:pin') || '';
}

function currentSinger() {
  return $('#singer').value.trim();
}

async function ask(songRow) {
  const singer = currentSinger();
  if (!singer) {
    toast('Digite seu nome primeiro ✍️');
    $('#singer').focus();
    return;
  }
  localStorage.setItem('karaoke:singer', singer);
  try {
    await post('/api/queue', { videoId: songRow.dataset.id, singer, device: deviceId() });
    toast('Pedido enviado! 🎉');
    refreshState();
  } catch (e) {
    toast(e.message);
  }
}

// ---------------------------------------------------------------- abas

function switchTab(name) {
  for (const [t, v] of [['pedir', '#view-pedir'], ['fila', '#view-fila'], ['favs', '#view-favs']]) {
    $(v).hidden = t !== name;
    $('#tab-' + t).classList.toggle('on', t === name);
  }
  window.scrollTo({ top: 0 });
}

// ---------------------------------------------------------------- boot

function showLocalWarning() {
  const h = location.hostname;
  const isLocal =
    h === 'localhost' || h === '127.0.0.1' ||
    /^192\.168\./.test(h) || /^10\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
  if (!isLocal) return;
  const el = $('#local-warning');
  el.innerHTML =
    '⚠️ Você está em <strong>' + esc(location.host) +
    '</strong> (rede local) — este link não abre fora de casa. Peça o endereço ' +
    'do túnel para quem organizou.';
  el.hidden = false;
}

function wire() {
  $('#tab-pedir').onclick = () => switchTab('pedir');
  $('#tab-fila').onclick = () => switchTab('fila');
  $('#tab-favs').onclick = () => switchTab('favs');

  // nome lembrado
  const saved = localStorage.getItem('karaoke:singer');
  if (saved) {
    $('#singer').value = saved;
    $('#singer-tag').hidden = false;
  }
  $('#singer').addEventListener('input', () => {
    $('#singer-tag').hidden = !currentSinger();
  });

  // busca
  let t = null;
  $('#q').addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const q = $('#q').value.trim();
      try {
        const d = await api(`/api/songs?q=${encodeURIComponent(q)}&limit=30`);
        renderResults(d.songs);
      } catch { /* tenta de novo no próximo input */ }
    }, 200);
  });

  // pedir (delegação)
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.song-menu') && !e.target.closest('[data-more]')) closeSongMenu();
    const moreBtn = e.target.closest('[data-more]');
    if (moreBtn) {
      const row = moreBtn.closest('.song-row');
      const song = row && getSongById(row.dataset.id);
      if (song) openSongMenu(song);
      return;
    }
    const delBtn = e.target.closest('[data-del]');
    if (delBtn) {
      const qid = delBtn.dataset.del;
      api('/api/queue/' + encodeURIComponent(qid) + '?device=' + encodeURIComponent(deviceId()), { method: 'DELETE' })
        .then((r) => {
          if (r && r.state) st = r.state;
          toast('Pedido cancelado 🗑️');
          render();
        })
        .catch((err) => toast(err.message));
      return;
    }
    const askBtn = e.target.closest('[data-ask]');
    if (askBtn) {
      ask(askBtn.closest('.song-row'));
      return;
    }
    const unfav = e.target.closest('[data-unfav]');
    if (unfav) {
      const row = unfav.closest('.song-row');
      post('/api/favorites', { videoId: row.dataset.id })
        .then((r) => { st = r.state; render(); })
        .catch((err) => toast(err.message));
    }
  });

  // voto
  $('#vote-range').addEventListener('input', () => {
    $('#vote-value').textContent = $('#vote-range').value;
  });
  $('#vote-send').onclick = async () => {
    try {
      const value = Number($('#vote-range').value);
      localStorage.setItem('karaoke:lastVote', value);
      await post('/api/vote', { voter: voterId(), value });
      toast('Nota enviada ao vivo! ⭐');
      refreshState();
    } catch (e) {
      toast(e.message);
    }
  };
}

async function boot() {
  wire();
  showLocalWarning();
  await refreshState();
  await loadInitial();
  setInterval(refreshState, 2500);
}

// ---- menu ⋮ (ocultar música que não é karaokê) ----
function getSongById(videoId) {
  const all = lastResults || [];
  const f = (st && st.favorites) || [];
  const found = all.find((s) => s.videoId === videoId) || f.find((s) => s.videoId === videoId);
  return found || { videoId, title: '' };
}

function openSongMenu(song) {
  closeSongMenu();
  const m = document.createElement('div');
  m.className = 'song-menu';
  m.id = 'song-menu';
  m.innerHTML = `
    <div class="sm-title">${esc(song.title || '')}</div>
    <button class="sm-item" data-hide>🚫 Não é karaokê — ocultar</button>
    <button class="sm-item ghost" data-cancel>Cancelar</button>`;
  m.addEventListener('click', async (e) => {
    if (e.target.closest('[data-cancel]')) return closeSongMenu();
    if (e.target.closest('[data-hide]')) {
      try {
        await post('/api/hide', { videoId: song.videoId });
        toast('Oculta para todos 🚫');
        closeSongMenu();
        if (lastResults) {
          lastResults = lastResults.filter((s) => s.videoId !== song.videoId);
          renderResults(lastResults);
        }
        refreshState();
      } catch (err) {
        toast(err.message);
      }
    }
  });
  document.body.appendChild(m);
}

function closeSongMenu() {
  const m = $('#song-menu');
  if (m) m.remove();
}

// PWA: habilita "Adicionar à tela inicial" (service worker sem cache)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

document.addEventListener('DOMContentLoaded', boot);
