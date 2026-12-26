'use strict';

/* ============ Karaokê da Família — app da TV/PC ============ */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

const CAT_ROWS = [
  { key: 'paraense', label: '🇧🇷 Bregas do Pará' },
  { key: 'marcantes', label: '🔥 Marcantes' },
  { key: 'mais-cantadas', label: '🏆 Mais cantadas' },
  { key: 'novidades', label: '🆕 Novidades' },
  { key: 'top', label: '🔥 Top da casa' },
  { key: 'sertanejo', label: '🤠 Sertanejo' },
  { key: 'pagode', label: '🕺 Pagode' },
  { key: 'samba', label: '🥁 Samba' },
  { key: 'forro', label: '🪗 Forró' },
  { key: 'mpb', label: '🎼 MPB' },
  { key: 'rock', label: '🎸 Rock' },
  { key: 'nacionais', label: '🇧🇷 Nacionais' },
  { key: 'internacionais', label: '🌍 Internacionais' },
  { key: 'gospel', label: '🙏 Gospel' },
  { key: 'romantica', label: '💕 Românticas' },
  { key: 'anos80', label: '📼 Anos 80' },
  { key: 'anos90', label: '📺 Anos 90' },
  { key: 'infantil', label: '🧒 Infantil' },
  { key: 'natal', label: '🎄 Natal & Réveillon' },
  { key: 'catalogo', label: '🎵 Todo o catálogo' },
];

const SCORE_SECONDS = 10; // a nota fica 10s na tela antes da próxima

const norm = (s) =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const thumbOf = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

// Índice local das músicas já exibidas (linhas, busca, modal).
const songIndex = new Map();
function remember(songs) {
  for (const s of songs || []) if (!songIndex.has(s.videoId)) songIndex.set(s.videoId, s);
}
function getSong(id) {
  return songIndex.get(id) || null;
}

let st = null; // último estado do servidor
let homeRows = []; // [{row, songs}] para re-renderizar após favoritar
let lastSearch = '';
let yt = null;
let ytReady = false;
let loadedVideoId = null;
let playerOpen = false;
let countdownTimer = null;
let armedFromQid = null;
let toastTimer = null;

// ---------------------------------------------------------------- utils

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function adminPin() {
  return localStorage.getItem('karaoke:pin') || '';
}

async function api(path, opts) {
  const o = Object.assign({}, opts);
  o.headers = Object.assign({}, o.headers || {});
  const pin = adminPin();
  if (pin) o.headers['X-Admin-Pin'] = pin;
  const res = await fetch(path, o);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.needPin) {
    const typed = window.prompt('PIN do dono (ações administrativas):');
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

function singerName() {
  return localStorage.getItem('karaoke:singer') || '';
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
  const n = st.queue.length;
  $('#queue-count').textContent = n;
  const spCount = $('#sp-count');
  if (spCount) spCount.textContent = n;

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

  renderHall();

  // rodapé com tamanho do catálogo
  if (st.catalog) {
    $('#footer-catalog').textContent =
      `${st.catalog.count.toLocaleString('pt-BR')} músicas` +
      (st.catalog.syncedAt
        ? ` · sincronizado ${new Date(st.catalog.syncedAt).toLocaleDateString('pt-BR')}`
        : ' · amostra local');
  }

  renderQueue();
  renderNowSection();
  renderHistory();

  const ended = Boolean(st.current && st.current.endedAt);
  if (ended) showScore();
  else if (!ended && prev && prev.current && prev.current.endedAt) hideScore();

  if (st.current && playerOpen && ytReady && st.current.videoId !== loadedVideoId && !ended) {
    loadVideo(st.current.videoId);
  }

  if (playerOpen && !st.current && !armedFromQid) closePlayer();

  if (ended && playerOpen && armedFromQid !== st.current.qid) startCountdown();
}

// ---------------------------------------------------------------- catálogo (linhas)

function cardHtml(song) {
  const fav = (st && st.favorites) || [];
  const isFav = fav.some((f) => f.videoId === song.videoId);
  return `
    <article class="card" data-id="${esc(song.videoId)}">
      <div class="thumb">
        <img src="${thumbOf(song.videoId)}" alt="${esc(song.title)}" loading="lazy">
        <span class="play-ico">▶</span>
        ${song.duration ? `<span class="dur">${esc(song.duration)}</span>` : ''}
        <button class="fav ${isFav ? 'on' : ''}" title="Minha lista" aria-label="Favoritar">❤</button>
        <button class="more" title="Mais opções" aria-label="Mais opções">⋮</button>
      </div>
      <div class="card-title">${esc(song.title)}</div>
    </article>`;
}

async function loadHome() {
  try {
    const results = await Promise.all(
      CAT_ROWS.map((row) =>
        api(`/api/songs?category=${encodeURIComponent(row.key)}&limit=24`)
          .then((d) => ({ row, songs: d.songs }))
          .catch(() => ({ row, songs: [] }))
      )
    );
    homeRows = results.filter((r) => r.songs.length);
    for (const r of homeRows) remember(r.songs);
    renderRows();
  } catch {
    $('#rows').innerHTML = `<div class="empty-state"><span class="big">😵</span>Não foi carregar o catálogo.</div>`;
  }
}

function renderRows() {
  const box = $('#rows');
  let html = '';
  for (const { row, songs } of homeRows) {
    html += `
      <section class="row-section">
        <h2>${row.label} <span class="count">${songs.length}</span></h2>
        <div class="grid">${songs.map(cardHtml).join('')}</div>
      </section>`;
  }

  const favs = ((st && st.favorites) || []).map((f) => ({
    videoId: f.videoId,
    title: f.title,
    duration: '',
  }));
  if (favs.length) {
    html += `
      <section class="row-section">
        <h2>❤️ Minha lista <span class="count">${favs.length}</span></h2>
        <div class="grid">${favs.map(cardHtml).join('')}</div>
      </section>`;
  }

  box.innerHTML = html || `<div class="empty-state"><span class="big">🎶</span>Carregando catálogo…</div>`;
}

// ---------------------------------------------------------------- busca (servidor)

let searchTimer = null;

async function doSearch() {
  const q = lastSearch;
  const section = $('#search-section');
  if (!q) {
    section.hidden = true;
    return;
  }
  try {
    const d = await api(`/api/songs?q=${encodeURIComponent(q)}&limit=40`);
    if (q !== lastSearch) return; // resposta velha
    remember(d.songs);
    section.hidden = false;
    $('#search-count').textContent = `(${d.count})`;
    $('#search-grid').innerHTML = d.songs.length
      ? d.songs.map(cardHtml).join('')
      : `<div class="empty-state"><span class="big">🔎</span>Nada encontrado para “${esc(q)}”.</div>`;
  } catch { /* tenta de novo no próximo input */ }
}

// ---------------------------------------------------------------- modais

function openModal(id) {
  $(id).hidden = false;
}
function closeModals() {
  $$('.modal').forEach((m) => { m.hidden = true; });
}

// ---- menu de opções da música (⋮) ----
let menuSong = null;

function openSongMenu(song) {
  closeSongMenu();
  menuSong = song;
  const m = document.createElement('div');
  m.className = 'song-menu';
  m.id = 'song-menu';
  m.innerHTML = `
    <div class="sm-title">${esc(song.title)}</div>
    <button class="sm-item" data-hide>🚫 Não é karaokê — ocultar do catálogo</button>
    <button class="sm-item ghost" data-cancel>Cancelar</button>`;
  m.addEventListener('click', async (e) => {
    if (e.target.closest('[data-cancel]')) return closeSongMenu();
    if (e.target.closest('[data-hide]')) {
      try {
        await post('/api/hide', { videoId: song.videoId });
        toast('Ocultada do catálogo 🚫');
        closeSongMenu();
        loadHome();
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
  menuSong = null;
}

// ---- QR ----
function openQr() {
  const url = location.origin + '/f';
  $('#qr-url').value = url;
  $('#qr-img').src = '/api/qr?url=' + encodeURIComponent(url);
  openModal('#modal-qr');
}

// ---- adicionar / cantar ----
let addSelected = null;

async function openAdd(song) {
  addSelected = song || null;
  $('#add-singer').value = singerName();
  $('#add-search').value = '';
  try {
    const d = await api('/api/songs?limit=30');
    remember(d.songs);
    renderAddGrid(d.songs);
  } catch {
    renderAddGrid([]);
  }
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

async function surprise() {
  try {
    const d = await api('/api/songs?random=1&limit=1');
    if (!d.songs.length) return toast('Catálogo vazio');
    remember(d.songs);
    openAdd(d.songs[0]);
  } catch (e) {
    toast(e.message);
  }
}

// ---------------------------------------------------------------- player

function openPlayerFromState(state) {
  st = state;
  $('#player').hidden = false;
  playerOpen = true;
  document.body.style.overflow = 'hidden';
  // painel lateral sempre presente (QR + fila)
  $('#queue-panel').hidden = false;
  const qrUrl = '/api/qr?url=' + encodeURIComponent(location.origin + '/f');
  const qrImg = $('#sp-qr-img');
  if (qrImg && !qrImg.src) qrImg.src = qrUrl;
  const qrFloatImg = $('#qr-float-img');
  if (qrFloatImg && !qrFloatImg.src) qrFloatImg.src = qrUrl;
  if (st.current) {
    $('#now-title').textContent = st.current.title;
    $('#now-singer').textContent = `🎤 ${st.current.singer}`;
    if (st.current.videoId !== loadedVideoId) loadVideo(st.current.videoId);
  }
  renderNowSection();
  renderHistory();
  showBarTemporarily();
  watchEnd();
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
        if (e.data === YT.PlayerState.ENDED) finishSong('vídeo terminou');
        if (e.data === YT.PlayerState.PLAYING) {
          showBarTemporarily();
          watchEnd();
        }
        if (e.data === YT.PlayerState.CUED) watchEnd();
      },
      // vídeo bloqueado para embed, removido ou com erro: não dá para cantar
      onError: () => {
        toast('⚠️ Este vídeo não abre aqui — encerrando a rodada');
        setTimeout(() => finishSong('erro no vídeo'), 3500);
      },
    },
  });
};

/**
 * Encerra a rodada e abre a votação. O evento ENDED do YouTube nem sempre vem
 * (embed bloqueado, vídeo travado, TV que dormiu), então o fim também é
 * detectado por posição/duração e por tempo.
 */
let finishing = false;
function finishSong(reason) {
  if (!st || !st.current || st.current.endedAt || finishing) return;
  finishing = true;
  clearInterval(endWatch);
  if (reason) console.log('[player] encerrando:', reason);
  post('/api/song-ended')
    .then((r) => { st = r.state; showScore(); startCountdown(); })
    .catch(() => {})
    .finally(() => { finishing = false; });
}

let endWatch = null;
function watchEnd() {
  clearInterval(endWatch);
  endWatch = setInterval(() => {
    if (!st || !st.current || st.current.endedAt) return clearInterval(endWatch);
    if (!playerOpen || !ytReady || !yt) return;
    let dur = 0;
    let pos = 0;
    let state = -1;
    try {
      dur = yt.getDuration ? yt.getDuration() : 0;
      pos = yt.getCurrentTime ? yt.getCurrentTime() : 0;
      state = yt.getPlayerState ? yt.getPlayerState() : -1;
    } catch { return; }

    if (state === YT.PlayerState.ENDED) return finishSong('ENDED');
    // chegou ao fim (com folga de 1,5s)
    if (dur > 5 && pos > 1 && dur - pos <= 1.5) return finishSong('chegou ao fim');
    // ficou 40s sem tocar (buffer travado / embed bloqueado)
    if (state === -1 || state === 3 || state === 5) {
      endWatch.stuck = (endWatch.stuck || 0) + 2;
      if (endWatch.stuck >= 40) return finishSong('vídeo travado');
    } else {
      endWatch.stuck = 0;
    }
    // rede de segurança: rodada aberta há mais de 9 min
    const started = Date.parse(st.current.startedAt || '') || 0;
    if (started && Date.now() - started > 9 * 60 * 1000) return finishSong('tempo esgotado');
  }, 2000);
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
  if (!scoreShownAt) showScore(); // a nota precisa estar na tela antes de contar
  const shownAt = scoreShownAt || Date.now();

  clearInterval(countdownTimer);
  const tick = () => {
    // conta a partir de quando a nota apareceu (evita sumir na hora por relógio torto)
    const left = Math.max(0, Math.ceil((SCORE_SECONDS * 1000 - (Date.now() - shownAt)) / 1000));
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
  clearInterval(endWatch);
  $('#player').hidden = true;
  $('#queue-panel').hidden = true;
  hideScore();
  document.body.style.overflow = '';
  if (yt && ytReady) try { yt.stopVideo(); } catch {}
  refreshState();
}

// ---- tela de nota ----
let lastShownAvg = -1;
let scoreShownAt = 0; // relógio LOCAL: não depende do horário do servidor

function showScore() {
  if (!st || !st.current || !st.current.endedAt) return;
  const scr = $('#score-screen');
  if (scr.hidden) {
    scr.hidden = false;
    scoreShownAt = Date.now();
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
  scoreShownAt = 0;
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

// "Cantando agora" no painel lateral
// Hall da fama: melhores notas da noite (usa o histórico)
function renderHall() {
  const box = $('#hall-fama');
  if (!box) return;
  const top = (st.history || [])
    .filter((h) => typeof h.avg === 'number' && h.count)
    .sort((a, b) => b.avg - a.avg)
    .slice(0, 3);
  if (!top.length) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.innerHTML = `
    <h2>🏆 Hall da fama <span class="count">melhores notas da noite</span></h2>
    <div class="hall-row">
      ${top
        .map(
          (h, i) => `
        <div class="hall-card">
          <span class="hall-pos">${i + 1}º</span>
          <div class="hall-score">⭐ ${h.avg}</div>
          <div class="hall-singer">${esc(h.singer)}</div>
          <div class="hall-title">${esc(h.title)}</div>
          <div class="hall-votes">${h.count} voto(s)</div>
        </div>`
        )
        .join('')}
    </div>`;
}

function renderNowSection() {
  const sec = $('#sp-now-section');
  const box = $('#sp-now');
  if (!st.current) { sec.hidden = true; return; }
  sec.hidden = false;
  const c = st.current;
  const status = c.endedAt ? '⏳ votação encerrada' : '🔴 no ar · votando ao vivo';
  // votos chegando pelo celular durante a música
  const lv = $('#now-votes');
  if (lv) {
    const n = (st.votes && st.votes.count) || 0;
    const show = !c.endedAt && n > 0;
    lv.hidden = !show;
    if (show) lv.textContent = `⭐ ${n} voto${n > 1 ? 's' : ''} ao vivo`;
  }
  box.innerHTML = `
    <img src="${thumbOf(c.videoId)}" alt="">
    <div class="q-info">
      <div class="q-title">${esc(c.title)}</div>
      <div class="q-singer">🎤 ${esc(c.singer)} · ${status}</div>
    </div>`;
}

// "Já cantadas" no painel lateral
function renderHistory() {
  const list = $('#history-list');
  const h = (st.history || []).slice(0, 10);
  $('#history-empty').hidden = h.length > 0;
  list.innerHTML = h
    .map(
      (s) => `
      <li>
        <span class="q-pos">✓</span>
        <div class="q-info">
          <div class="q-title">${esc(s.title)}</div>
          <div class="q-singer">🎤 ${esc(s.singer)}</div>
        </div>
      </li>`
    )
    .join('');
}

async function queueAction(path, body, msg, method) {
  try {
    const r = method === 'DELETE' ? await api(path, { method: 'DELETE' }) : await post(path, body);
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
  if (e.key === '/') { e.preventDefault(); $('#search').focus(); return; }
  if ((e.key === 'e' || e.key === 'E') && playerOpen) { e.preventDefault(); finishSong('tecla E'); return; }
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
  // busca da vitrine (servidor, com debounce)
  $('#search').addEventListener('input', () => {
    lastSearch = $('#search').value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(doSearch, 180);
  });

  $('#btn-surpreenda').onclick = surprise;
  $('#hero-surpreenda').onclick = surprise;
  $('#btn-qr').onclick = openQr;
  $('#hero-qr').onclick = openQr;
  $('#sp-qr').onclick = openQr;
  $('#sp-add').onclick = () => openAdd(null);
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

  $('#qr-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('#qr-url').value);
      toast('Link copiado!');
    } catch { toast('Não foi possível copiar'); }
  };

  $$('.modal-x[data-close]').forEach((b) => (b.onclick = closeModals));
  $$('.modal').forEach((m) =>
    m.addEventListener('click', (e) => { if (e.target === m) closeModals(); })
  );

  let addTimer = null;
  $('#add-search').addEventListener('input', () => {
    clearTimeout(addTimer);
    addTimer = setTimeout(async () => {
      const q = $('#add-search').value.trim();
      try {
        const d = await api(`/api/songs?q=${encodeURIComponent(q)}&limit=30`);
        remember(d.songs);
        renderAddGrid(q ? d.songs : d.songs.slice(0, 30));
      } catch { /* ignora */ }
    }, 180);
  });

  $('#btn-sing-now').onclick = singNow;
  $('#btn-queue-add').onclick = queueAdd;

  // cliques em cartões (delegação — vitrine e modal)
  document.addEventListener('click', (e) => {
    // clicou fora do menu de opções? fecha
    if (!e.target.closest('.song-menu') && !e.target.closest('.more') && !e.target.closest('[data-more]')) {
      closeSongMenu();
    }
    const moreBtn = e.target.closest('.more') || e.target.closest('[data-more]');
    if (moreBtn) {
      e.stopPropagation();
      const card = moreBtn.closest('.card') || moreBtn.closest('.song-row');
      const song = card && getSong(card.dataset.id);
      if (song) openSongMenu(song);
      return;
    }
    const favBtn = e.target.closest('.fav');
    if (favBtn) {
      e.stopPropagation();
      const card = favBtn.closest('.card');
      post('/api/favorites', { videoId: card.dataset.id })
        .then((r) => {
          st = r.state;
          renderRows();
          if (!$('#search-section').hidden) doSearch();
        })
        .catch((err) => toast(err.message));
      return;
    }
    const card = e.target.closest('.card');
    if (!card) return;
    const song = getSong(card.dataset.id);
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
  $('#btn-finish').onclick = () => finishSong('botão');
  $('#btn-next').onclick = advance;
  $('#btn-queue-panel').onclick = toggleQueuePanel;
  $('#btn-full').onclick = toggleFullscreen;
  $('#btn-exit').onclick = closePlayer;
  $('#sp-close').onclick = () => ($('#queue-panel').hidden = true);
  $('#qr-float').onclick = openQr;
  $('#player').addEventListener('mousemove', showBarTemporarily);

  $('#queue-list').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.up) queueAction('/api/queue/move', { qid: b.dataset.up, dir: 'up' });
    else if (b.dataset.down) queueAction('/api/queue/move', { qid: b.dataset.down, dir: 'down' });
    else if (b.dataset.del) queueAction('/api/queue/' + b.dataset.del, null, 'Removido da fila', 'DELETE');
  });
  $('#btn-clear-queue').onclick = () => queueAction('/api/queue/clear', null, 'Fila limpa 🧹');
  $('#one-per').onchange = (e) =>
    queueAction('/api/settings', { onePerPerson: e.target.checked });
}

// ---------------------------------------------------------------- boot

async function boot() {
  wire();
  showLocalWarning();
  ensurePlayer();
  await refreshState();
  await loadHome();
  setInterval(refreshState, 2500);
}

document.addEventListener('DOMContentLoaded', boot);
