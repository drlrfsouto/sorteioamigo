'use strict';

/* ============ Karaokê da Família — app da TV/PC ============ */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

const CAT_ROWS = [
  { key: 'top', label: '🔥 Top da casa' },
  { key: 'novas', label: '🆕 Novas no ar' },
  { key: 'destaque', label: '⭐ Em destaque' },
  { key: 'nacionais', label: '🇧🇷 Nacionais' },
  { key: 'internacionais', label: '🌍 Internacionais' },
  { key: 'latinas', label: '💃 Portuguesas, Espanholas & Latinas' },
  { key: 'gospel', label: '🙏 Gospel' },
  { key: 'asiaticas', label: '🌸 Asiáticas' },
  { key: 'varias', label: '🎵 Mais músicas' },
];

const SCORE_SECONDS = 12; // tempo da tela de nota antes da próxima

const norm = (s) =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const thumbOf = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

let catalog = []; // todas as músicas
let st = null; // último estado do servidor
let yt = null; // player do YouTube
let ytReady = false;
let loadedVideoId = null;
let playerOpen = false;
let countdownTimer = null;
let armedFromQid = null; // qid da rodada que está com contagem regressiva
let toastTimer = null;
let hoverTimer = null;

// ---------------------------------------------------------------- utils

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

function singerName() {
  return localStorage.getItem('karaoke:singer') || '';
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
    const prev = st;
    st = await api('/api/state');
    renderState(prev);
  } catch { /* rede caiu, tenta de novo no próximo tick */ }
}

function renderState(prev) {
  // badge da fila
  const n = st.queue.length;
  $('#queue-count').textContent = n;
  $('#qp-count') && ($('#qp-count').textContent = n ? `(${n})` : '');

  // botão "tocar a fila" (visível fora do palco; também recupera fila presa)
  $('#hero-start').hidden = playerOpen || n === 0;

  // mini "no ar"
  const mini = $('#now-mini');
  if (st.current && !st.current.endedAt) {
    mini.hidden = false;
    $('#now-mini-text').textContent = `${st.current.singer} · ${st.current.title}`;
  } else if (!st.current) {
    mini.hidden = true;
  }

  // painel da fila
  renderQueue();

  // rodada de notas
  const ended = Boolean(st.current && st.current.endedAt);
  if (ended) showScore();
  else if (!ended && prev && prev.current && prev.current.endedAt) hideScore();

  // se outra tela iniciou uma música diferente
  if (st.current && playerOpen && ytReady && st.current.videoId !== loadedVideoId && !ended) {
    loadVideo(st.current.videoId);
  }

  // se o player está aberto mas não há mais música (outra tela limpou)
  if (playerOpen && !st.current && !armedFromQid) {
    closePlayer();
  }

  // contagem regressiva (inicia só uma vez por rodada)
  if (ended && playerOpen && armedFromQid !== st.current.qid) {
    startCountdown();
  }
}

// ---------------------------------------------------------------- catálogo

function cardHtml(song) {
  const fav = (st && st.favorites || []).some((f) => f.videoId === song.videoId);
  return `
    <article class="card" data-id="${esc(song.videoId)}" data-title="${esc(song.title)}" data-dur="${esc(song.duration || '')}">
      <div class="thumb">
        <img src="${thumbOf(song.videoId)}" alt="${esc(song.title)}" loading="lazy">
        <span class="play-ico">▶</span>
        ${song.duration ? `<span class="dur">${esc(song.duration)}</span>` : ''}
        <button class="fav ${fav ? 'on' : ''}" title="Minha lista" aria-label="Favoritar">❤</button>
      </div>
      <div class="card-title">${esc(song.title)}</div>
    </article>`;
}

function renderRows() {
  const box = $('#rows');
  const byCat = {};
  for (const s of catalog) (byCat[s.category] = byCat[s.category] || []).push(s);

  let html = '';
  for (const row of CAT_ROWS) {
    const songs = byCat[row.key] || [];
    if (!songs.length) continue;
    html += `
      <section class="row-section">
        <h2>${row.label} <span class="count">${songs.length}</span></h2>
        <div class="grid">${songs.slice(0, 24).map(cardHtml).join('')}</div>
      </section>`;
  }

  // Minha lista
  const favs = (st && st.favorites || [])
    .map((f) => catalog.find((s) => s.videoId === f.videoId))
    .filter(Boolean);
  if (favs.length) {
    html += `
      <section class="row-section">
        <h2>❤️ Minha lista <span class="count">${favs.length}</span></h2>
        <div class="grid">${favs.slice(0, 24).map(cardHtml).join('')}</div>
      </section>`;
  }

  box.innerHTML = html || `<div class="empty-state"><span class="big">🎶</span>Carregando catálogo…</div>`;
}

async function loadCatalog() {
  try {
    const data = await api('/api/songs?limit=800');
    catalog = data.songs;
    renderRows();
    const c = st && st.catalog ? st.catalog : null;
    $('#footer-catalog').textContent = c
      ? `${c.count} músicas · sincronizado ${c.syncedAt ? new Date(c.syncedAt).toLocaleDateString('pt-BR') : '—'}`
      : '';
  } catch {
    $('#rows').innerHTML = `<div class="empty-state"><span class="big">😵</span>Não foi carregar o catálogo.</div>`;
  }
}

function renderSearch() {
  const q = norm($('#search').value.trim());
  const section = $('#search-section');
  if (!q) {
    section.hidden = true;
    return;
  }
  const hits = catalog.filter((s) => norm(s.title).includes(q)).slice(0, 60);
  section.hidden = false;
  $('#search-count').textContent = `(${hits.length})`;
  $('#search-grid').innerHTML = hits.length
    ? hits.map(cardHtml).join('')
    : `<div class="empty-state"><span class="big">🔎</span>Nada encontrado para “${esc($('#search').value)}”.</div>`;
}

// ---------------------------------------------------------------- modais

function openModal(id) {
  $(id).hidden = false;
}
function closeModals() {
  $$('.modal').forEach((m) => { m.hidden = true; });
}

// ---- QR ----
function openQr() {
  const url = location.origin + '/f';
  $('#qr-url').value = url;
  $('#qr-img').src = '/api/qr?url=' + encodeURIComponent(url);
  openModal('#modal-qr');
}

// ---- adicionar / cantar ----
let addSelected = null; // {videoId, title, duration}

function openAdd(song) {
  addSelected = song || null;
  $('#add-singer').value = singerName();
  $('#add-search').value = '';
  renderAddGrid(catalog.slice(0, 30));
  if (song) showAddSong(song);
  else $('#add-song').hidden = true;
  $('#add-actions').hidden = !song;
  $('#add-title').textContent = song ? '🎤 Cantar ou pôr na fila' : '➕ Adicionar música';
  openModal('#modal-add');
  setTimeout(() => (song ? $('#add-singer') : $('#add-search')).focus(), 60);
}

function showAddSong(song) {
  addSelected = song;
  $('#add-song').hidden = false;
  $('#add-song-thumb').src = thumbOf(song.videoId);
  $('#add-song-title').textContent = song.title;
  $('#add-song-dur').textContent = song.duration ? `⏱ ${song.duration}` : '';
  $('#add-actions').hidden = false;
  $('#add-title').textContent = '🎤 Cantar ou pôr na fila';
}

function renderAddGrid(songs) {
  $('#add-grid').innerHTML = songs
    .slice(0, 30)
    .map(
      (s) => `
      <article class="card" data-id="${esc(s.videoId)}">
        <div class="thumb"><img src="${thumbOf(s.videoId)}" alt="${esc(s.title)}" loading="lazy">
        <span class="play-ico">▶</span></div>
        <div class="card-title">${esc(s.title)}</div>
      </article>`
    )
    .join('');
}

async function confirmSinger() {
  const singer = $('#add-singer').value.trim();
  if (!singer) {
    toast('Diga primeiro quem vai cantar 🎤');
    $('#add-singer').focus();
    return null;
  }
  localStorage.setItem('karaoke:singer', singer);
  return singer;
}

async function singNow() {
  if (!addSelected) return;
  const singer = await confirmSinger();
  if (!singer) return;
  try {
    const r = await post('/api/play', { videoId: addSelected.videoId, singer });
    closeModals();
    openPlayerFromState(r.state);
  } catch (e) {
    toast(e.message);
  }
}

async function queueAdd() {
  if (!addSelected) return;
  const singer = await confirmSinger();
  if (!singer) return;
  try {
    await post('/api/queue', { videoId: addSelected.videoId, singer });
    closeModals();
    toast(`Na fila para ${singer} 🎉`);
    refreshState();
  } catch (e) {
    toast(e.message);
  }
}

// ---------------------------------------------------------------- surpreenda

function surprise() {
  if (!catalog.length) return toast('Catálogo vazio');
  const song = catalog[Math.floor(Math.random() * catalog.length)];
  openAdd(song);
}

// ---------------------------------------------------------------- player

function openPlayerFromState(state) {
  st = state;
  $('#player').hidden = false;
  playerOpen = true;
  document.body.style.overflow = 'hidden';
  if (st.current) {
    $('#now-title').textContent = st.current.title;
    $('#now-singer').textContent = `🎤 ${st.current.singer}`;
    if (st.current.videoId !== loadedVideoId) loadVideo(st.current.videoId);
  }
  showBarTemporarily();
}

function loadVideo(videoId) {
  loadedVideoId = videoId;
  if (!ytReady || !yt) return;
  yt.loadVideoById(videoId);
  showBarTemporarily();
}

function ensurePlayer() {
  if (ytReady || window.__ytLoading) return;
  window.__ytLoading = true;
  const tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(tag);
}

window.onYouTubeIframeAPIReady = function () {
  yt = new YT.Player('player-video', {
    videoId: '',
    playerVars: { autoplay: 1, controls: 1, rel: 0, modestbranding: 1, playsinline: 1 },
    events: {
      onReady: () => {
        ytReady = true;
        if (st && st.current && playerOpen) loadVideo(st.current.videoId);
      },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.ENDED) onSongEnded();
        if (e.data === YT.PlayerState.PLAYING) showBarTemporarily();
      },
    },
  });
};

function onSongEnded() {
  if (!st || !st.current || st.current.endedAt) return;
  post('/api/song-ended')
    .then((r) => { st = r.state; showScore(); startCountdown(); })
    .catch(() => {});
}

function showBarTemporarily() {
  const bar = $('#player-bar');
  bar.classList.remove('hide');
  clearTimeout(bar._t);
  bar._t = setTimeout(() => {
    if (playerOpen) bar.classList.add('hide');
  }, 3500);
}

function startCountdown() {
  if (!st || !st.current || !st.current.endedAt) return;
  if (armedFromQid === st.current.qid) return;
  armedFromQid = st.current.qid;
  const endAt = Date.parse(st.current.endedAt) + SCORE_SECONDS * 1000;

  clearInterval(countdownTimer);
  const tick = () => {
    const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    $('#score-countdown').textContent = left > 0 ? `Próxima música em ${left}s` : '';
    if (left <= 0) {
      clearInterval(countdownTimer);
      advance();
    }
  };
  tick();
  countdownTimer = setInterval(tick, 500);
}

async function advance() {
  const fromQid = armedFromQid;
  armedFromQid = null;
  clearInterval(countdownTimer);
  try {
    const r = await post('/api/next', { fromQid });
    st = r.state;
    if (st.current) {
      $('#now-title').textContent = st.current.title;
      $('#now-singer').textContent = `🎤 ${st.current.singer}`;
      hideScore();
      loadVideo(st.current.videoId);
    } else {
      hideScore();
      closePlayer();
      toast('Acabou a fila! 🎉');
      refreshState();
    }
  } catch (e) {
    if (e.message && !/avanç/i.test(e.message)) toast(e.message);
    refreshState();
  }
}

function closePlayer() {
  playerOpen = false;
  loadedVideoId = null;
  armedFromQid = null;
  clearInterval(countdownTimer);
  $('#player').hidden = true;
  $('#queue-panel').hidden = true;
  hideScore();
  document.body.style.overflow = '';
  if (yt && ytReady) try { yt.stopVideo(); } catch {}
  refreshState();
}

// ---- tela de nota ----
let lastShownAvg = -1;

function showScore() {
  if (!st || !st.current || !st.current.endedAt) return;
  const scr = $('#score-screen');
  if (scr.hidden) {
    scr.hidden = false;
    burstConfetti();
  }
  const v = st.votes || { count: 0, avg: 0 };
  const num = $('#score-number');
  const target = v.count ? v.avg : 0;
  if (lastShownAvg !== target) {
    animateNumber(num, Number(num.textContent) || 0, target);
    lastShownAvg = target;
  }
  $('#score-meta').textContent =
    v.count === 0 ? 'nenhum voto ainda — corra!' :
    v.count === 1 ? '1 voto · média ' + v.avg :
    `${v.count} votos · média ${v.avg}`;
}

function hideScore() {
  $('#score-screen').hidden = true;
  lastShownAvg = -1;
}

function animateNumber(el, from, to) {
  const dur = 600;
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur);
    el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function burstConfetti() {
  const box = $('#confetti');
  box.innerHTML = '';
  const colors = ['#ff2d95', '#8b5cf6', '#22d3ee', '#ffd166', '#34d399'];
  for (let i = 0; i < 60; i++) {
    const s = document.createElement('i');
    s.style.left = Math.random() * 100 + '%';
    s.style.background = colors[i % colors.length];
    s.style.animationDuration = 1.8 + Math.random() * 1.6 + 's';
    s.style.animationDelay = Math.random() * 0.6 + 's';
    box.appendChild(s);
  }
}

// ---------------------------------------------------------------- fila (painel)

function renderQueue() {
  const list = $('#queue-list');
  const n = st.queue.length;
  $('#queue-empty').hidden = n > 0;
  $('#btn-clear-queue').hidden = n === 0;
  $('#one-per').checked = Boolean(st.settings && st.settings.onePerPerson);

  list.innerHTML = st.queue
    .map(
      (q, i) => `
      <li>
        <span class="q-pos">${i + 1}</span>
        <div class="q-info">
          <div class="q-title">${esc(q.title)}</div>
          <div class="q-singer">🎤 ${esc(q.singer)}</div>
        </div>
        <div class="q-actions">
          <button data-up="${q.qid}" title="Subir">▲</button>
          <button data-down="${q.qid}" title="Descer">▼</button>
          <button data-del="${q.qid}" title="Remover">✕</button>
        </div>
      </li>`
    )
    .join('');
}

async function queueAction(path, body, msg) {
  try {
    const r = await post(path, body);
    st = r.state || st;
    renderQueue();
    if (msg) toast(msg);
  } catch (e) {
    toast(e.message);
  }
}

// ---------------------------------------------------------------- aviso local

function showLocalWarning() {
  const h = location.hostname;
  const isLocal =
    h === 'localhost' || h === '127.0.0.1' ||
    /^192\.168\./.test(h) || /^10\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
  if (!isLocal) return;
  const el = $('#local-warning');
  el.innerHTML =
    '⚠️ Você está em <strong>' + esc(location.host) + '</strong> (rede local). ' +
    'O QR code e os links <strong>não abrirão fora de casa</strong> — acesse pelo ' +
    'endereço do túnel (container <code>karaoke-tunnel</code> → Logs) antes da festa começar.';
  el.hidden = false;
}

// ---------------------------------------------------------------- atalhos

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
  if (e.key === 'Escape') {
    if (!$$('.modal').every((m) => m.hidden)) { closeModals(); return; }
    if (!$('#queue-panel').hidden) { $('#queue-panel').hidden = true; return; }
    return;
  }
  if (typing && e.key !== 'Escape') return;

  const k = e.key.toLowerCase();
  if (e.key === '/' ) { e.preventDefault(); $('#search').focus(); return; }
  if (k === 'a') { e.preventDefault(); openAdd(null); return; }
  if (k === 'q') { e.preventDefault(); toggleQueuePanel(); return; }
  if (k === 's') { e.preventDefault(); surprise(); return; }
  if (!playerOpen) return;

  if (e.code === 'Space') {
    e.preventDefault();
    if (!ytReady) return;
    const state = yt.getPlayerState();
    state === YT.PlayerState.PLAYING ? yt.pauseVideo() : yt.playVideo();
    showBarTemporarily();
  } else if (k === 'n') {
    e.preventDefault();
    advance();
  } else if (k === 'f') {
    e.preventDefault();
    toggleFullscreen();
  } else if (k === 'r') {
    e.preventDefault();
    if (ytReady) { yt.seekTo(0, true); yt.playVideo(); }
    showBarTemporarily();
  }
});

function toggleQueuePanel() {
  if (!playerOpen) return;
  const p = $('#queue-panel');
  p.hidden = !p.hidden;
}

function toggleFullscreen() {
  const el = $('#player');
  if (!document.fullscreenElement) el.requestFullscreen?.();
  else document.exitFullscreen?.();
}

// ---------------------------------------------------------------- eventos

function wire() {
  // busca da vitrine
  $('#search').addEventListener('input', renderSearch);

  // botões do cabeçalho/hero
  $('#btn-surpreenda').onclick = surprise;
  $('#hero-surpreenda').onclick = surprise;
  $('#btn-qr').onclick = openQr;
  $('#hero-qr').onclick = openQr;
  $('#btn-show-qr') && ($('#btn-show-qr').onclick = openQr);
  $('#btn-add').onclick = () => openAdd(null);
  $('#hero-start').onclick = async () => {
    if (!st.queue.length) return;
    try {
      const r = await post('/api/play', { qid: st.queue[0].qid });
      openPlayerFromState(r.state);
    } catch (e) { toast(e.message); }
  };
  $('#now-mini-open').onclick = () => {
    if (st && st.current) openPlayerFromState(st);
  };

  // QR modal
  $('#qr-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('#qr-url').value);
      toast('Link copiado!');
    } catch { toast('Não foi possível copiar'); }
  };

  // modal de adicionar
  $$('.modal-x[data-close]').forEach((b) => (b.onclick = closeModals));
  $$('.modal').forEach((m) =>
    m.addEventListener('click', (e) => { if (e.target === m) closeModals(); })
  );
  $('#add-search').addEventListener('input', () => {
    const q = norm($('#add-search').value.trim());
    renderAddGrid(q ? catalog.filter((s) => norm(s.title).includes(q)) : catalog.slice(0, 30));
  });
  $('#btn-sing-now').onclick = singNow;
  $('#btn-queue-add').onclick = queueAdd;

  // cliques em cartões (delegação — vitrine e modal)
  document.addEventListener('click', (e) => {
    const favBtn = e.target.closest('.fav');
    if (favBtn) {
      e.stopPropagation();
      const card = favBtn.closest('.card');
      post('/api/favorites', { videoId: card.dataset.id })
        .then((r) => {
          st = r.state;
          favBtn.classList.toggle('on', st.favorites.some((f) => f.videoId === card.dataset.id));
          renderRows();
          if (!$('#search-section').hidden) renderSearch();
        })
        .catch((err) => toast(err.message));
      return;
    }
    const card = e.target.closest('.card');
    if (!card) return;
    const song = catalog.find((s) => s.videoId === card.dataset.id);
    if (!song) return;
    if (card.closest('#add-grid')) { showAddSong(song); return; }
    openAdd(song);
  });

  // player
  $('#btn-pause').onclick = () => {
    if (!ytReady) return;
    const state = yt.getPlayerState();
    state === YT.PlayerState.PLAYING ? yt.pauseVideo() : yt.playVideo();
    showBarTemporarily();
  };
  $('#btn-restart').onclick = () => { if (ytReady) { yt.seekTo(0, true); yt.playVideo(); } showBarTemporarily(); };
  $('#btn-next').onclick = advance;
  $('#btn-queue-panel').onclick = toggleQueuePanel;
  $('#btn-full').onclick = toggleFullscreen;
  $('#btn-exit').onclick = closePlayer;
  $('#sp-close').onclick = () => ($('#queue-panel').hidden = true);
  $('#player').addEventListener('mousemove', showBarTemporarily);

  // ações da fila
  $('#queue-list').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.up) queueAction('/api/queue/move', { qid: b.dataset.up, dir: 'up' });
    else if (b.dataset.down) queueAction('/api/queue/move', { qid: b.dataset.down, dir: 'down' });
    else if (b.dataset.del) queueAction('/api/queue/' + b.dataset.del, null, 'Removido da fila');
  });
  $('#btn-clear-queue').onclick = () => queueAction('/api/queue/clear', null, 'Fila limpa 🧹');
  $('#one-per').onchange = (e) =>
    queueAction('/api/settings', { onePerPerson: e.target.checked });

  $('#search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') e.preventDefault();
  });
}

// ---------------------------------------------------------------- boot

async function boot() {
  wire();
  showLocalWarning();
  ensurePlayer();
  await refreshState();
  await loadCatalog();
  renderRows();

  setInterval(refreshState, 2500);

  // aviso de sincronização (status discreto no rodapé)
  try {
    const s = await api('/api/sync');
    if (s.lastError && !s.last) {
      $('#footer-catalog').textContent = 'catálogo local (sincronização indisponível agora)';
    }
  } catch { /* ok */ }
}

document.addEventListener('DOMContentLoaded', boot);
