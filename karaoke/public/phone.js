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
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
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

  // ---- voto: o cartão fica SEMPRE visível, o convidado precisa saber onde vota
  const vote = $('#vote-card');
  const canVote = Boolean(st.current && st.current.endedAt);
  vote.hidden = false;
  vote.classList.toggle('locked', !canVote);
  $('#vote-range').disabled = !canVote;
  $('#vote-send').disabled = !canVote;
  $('#vote-state').textContent = canVote
    ? 'A votação está aberta — escolha a nota!'
    : st.current
      ? 'Abre quando a música terminar ⏳'
      : 'Assim que alguém começar a cantar, a nota aparece aqui.';
  if (!canVote) {
    $('#vote-song').textContent = st.current
      ? `${st.current.singer} está cantando “${st.current.title}”`
      : 'Ninguém cantando agora';
    $('#vote-thanks').hidden = true;
    $('#vote-send').textContent = 'Aguardando o fim da música ⏳';
  }
  if (canVote) {
    $('#vote-song').textContent = `${st.current.singer} cantou “${st.current.title}”`;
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
  ql.innerHTML = st.queue
    .map(
      (q, i) => `
      <div class="fila-pos">
        <span class="fp-n">${i + 1}</span>
        <div class="fp-info">
          <div class="fp-title">${esc(q.title)}</div>
          <div class="fp-singer">🎤 ${esc(q.singer)}</div>
        </div>
      </div>`
    )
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

function renderResults(songs) {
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
      </div>`
    )
    .join('');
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
    await post('/api/queue', { videoId: songRow.dataset.id, singer });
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
      toast('Nota enviada! ⭐');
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

document.addEventListener('DOMContentLoaded', boot);
