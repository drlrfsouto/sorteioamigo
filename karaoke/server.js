'use strict';

/**
 * Karaokê da Família — servidor (sem dependência de banco)
 *
 * - Serve o app da TV/PC e a página do celular (/f)
 * - Fila compartilhada, favoritos e nota da plateia (polling simples)
 * - Catálogo: sincroniza com tvkaraoke.com.br (metadados + IDs do YouTube)
 * - QR code da fila para os convidados pedirem pelo celular
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { syncCatalog } = require('./sync');
const { runVerify } = require('./verify');

const PORT = Number(process.env.PORT || 3001);
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const CATALOG_FILE = path.join(DATA, 'catalog.json');
const STATE_FILE = path.join(DATA, 'state.json');
const SEED_FILE = path.join(ROOT, 'seed.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://www.youtube.com https://www.s-ytimg.com https://www.google.com",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data: https://i.ytimg.com https://img.youtube.com",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "connect-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

// ---------------------------------------------------------------- storage

function loadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function saveJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

function makeQid() {
  return 'q' + Math.random().toString(36).slice(2, 10);
}

function loadParaense() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'paraense.json'), 'utf8'));
  } catch {
    return null;
  }
}

// Curadoria 🇧🇷 Bregas do Pará: sobrescreve category dos IDs seed para a linha dedicada
/** Playlists curadas à mão (karaoke/playlists.json), cada uma com sua linha. */
function loadPlaylists() {
  const raw = loadJson(path.join(ROOT, 'playlists.json'));
  const lists = raw && Array.isArray(raw.playlists) ? raw.playlists : [];
  return lists.filter((p) => p && p.category && Array.isArray(p.songs) && p.songs.length);
}

/**
 * Mescla a curadoria (paraense.json + playlists.json) no catálogo, forçando a
 * categoria de cada lista. Curadoria vence o que veio das fontes.
 */
function mergeCuradoria(cat) {
  const paraense = loadParaense();
  const listas = [];
  if (paraense && Array.isArray(paraense.songs) && paraense.songs.length) {
    listas.push({ category: 'paraense', songs: paraense.songs });
  }
  for (const p of loadPlaylists()) listas.push({ category: p.category, songs: p.songs });
  if (!listas.length) return cat;

  const byId = new Map((cat.songs || []).map((s) => [s.videoId, s]));
  const aplicados = new Set(); // a 1ª lista que traz a música fica com ela
  let total = 0;
  for (const lista of listas) {
    for (const s of lista.songs) {
      if (!s || !s.videoId || aplicados.has(s.videoId)) continue;
      aplicados.add(s.videoId);
      byId.set(s.videoId, {
        videoId: s.videoId,
        title: s.title || s.videoId,
        category: lista.category,
        duration: s.duration || '',
        url: `https://www.youtube.com/watch?v=${s.videoId}`,
      });
      total++;
    }
  }
  if (total) {
    cat.songs = [...byId.values()];
    if (!cat.source) cat.source = 'curadoria';
  }
  return cat;
}

/** compatibilidade com o nome antigo */
const mergeParaense = mergeCuradoria;

// ---- verificação: "isto é karaokê de verdade?"
// Guarda o veredicto por videoId em data/verify.json (sobrevive ao sync) e
// tira do catálogo clipes/vídeos cantados e vídeos removidos do YouTube.
const VERIFY_FILE = path.join(DATA, 'verify.json');
const BLOCK_FILE = path.join(ROOT, 'blocklist.json');

// lista de bloqueio versionada (correções pontuais, valem para sempre)
const blocklist = new Set();
(function carregaBlocklist() {
  const raw = loadJson(BLOCK_FILE);
  const ids = Array.isArray(raw) ? raw : (raw && raw.videoIds) || [];
  for (const id of ids) if (typeof id === 'string' && id.trim()) blocklist.add(id.trim());
  if (blocklist.size) console.log(`[verify] ${blocklist.size} vídeo(s) na lista de bloqueio`);
})();

const verified = loadJson(VERIFY_FILE) || {};
verified.cache = verified.cache || {};

const verifyStatus = {
  running: false,
  total: 0,
  checked: 0,
  startedAt: null,
  finishedAt: null,
  lastError: null,
};

function verifyCounts() {
  const c = { ok: 0, bad: 0, unknown: 0, gone: 0 };
  for (const v of Object.values(verified.cache)) c[v.v] = (c[v.v] || 0) + 1;
  return c;
}

function isRejected(videoId) {
  if (blocklist.has(videoId)) return true;
  const v = verified.cache[videoId];
  return !!v && (v.v === 'bad' || v.v === 'gone');
}

/** Tira do catálogo o que não é karaokê (ou virou vídeo privado). */
function applyVerified(cat) {
  if (!cat || !Array.isArray(cat.songs)) return cat;
  const before = cat.songs.length;
  cat.songs = cat.songs.filter((s) => !isRejected(s.videoId));
  const removed = before - cat.songs.length;
  if (removed) console.log(`[verify] ${removed} música(s) fora do catálogo (não é karaokê ou vídeo removido)`);
  return cat;
}

function saveVerified() {
  verified.updatedAt = new Date().toISOString();
  saveJson(VERIFY_FILE, verified);
}

/** Passa o catálogo inteiro (ou os N primeiros) pelo oEmbed do YouTube. */
async function runVerifyNow(limit = Infinity) {
  if (verifyStatus.running) return false;
  verifyStatus.running = true;
  verifyStatus.startedAt = new Date().toISOString();
  verifyStatus.finishedAt = null;
  verifyStatus.checked = 0;
  verifyStatus.lastError = null;
  try {
    //1º o que o público vê (fila, destaques) e depois o resto
    const priority = ['paraense', 'caraoke', 'mais-cantadas', 'novidades', 'top', 'novas', 'destaque'];
    const pending = (catalog.songs || [])
      .filter((s) => !verified.cache[s.videoId])
      .sort((a, b) => {
        const ia = priority.indexOf(a.category);
        const ib = priority.indexOf(b.category);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
    verifyStatus.total = Number.isFinite(limit) ? Math.min(pending.length, limit) : pending.length;
    console.log(`[verify] conferindo ${verifyStatus.total} vídeo(s) no YouTube…`);
    let sinceSave = 0;
    await runVerify(pending, {
      cache: verified.cache,
      concurrency: 4,
      limit: verifyStatus.total,
      log: (m) => console.log(`[verify] ${m}`),
      onResult: (song, res) => {
        verifyStatus.checked++;
        if (++sinceSave >= 200) {
          sinceSave = 0;
          saveVerified();
        }
        if (res.v === 'bad') console.log(`[verify] fora: ${song.title} → ${res.t} (${res.a})`);
        else if (res.v === 'gone') console.log(`[verify] fora: ${song.title} → vídeo removido`);
      },
    });
    saveVerified();
    applyVerified(catalog);
    saveJson(CATALOG_FILE, catalog);
    console.log(`[verify] concluído ${JSON.stringify(verifyCounts())} · catálogo com ${catalog.songs.length}`);
  } catch (e) {
    verifyStatus.lastError = String((e && e.message) || e);
    saveVerified();
    console.log(`[verify] falhou: ${verifyStatus.lastError}`);
  } finally {
    verifyStatus.running = false;
    verifyStatus.finishedAt = new Date().toISOString();
  }
  return true;
}

// músicas ocultadas pelo usuário (não são karaokê de verdade) — ficam fora do catálogo
const HIDDEN_FILE = path.join(DATA, 'hidden.json');
let hidden = new Set((loadJson(HIDDEN_FILE) || []).filter((v) => typeof v === 'string' && v));
function applyHidden(cat) {
  if (!cat || !Array.isArray(cat.songs)) return cat;
  const before = cat.songs.length;
  cat.songs = cat.songs.filter((song) => !hidden.has(song.videoId));
  if (before !== cat.songs.length && typeof cat.count === 'number') cat.count = cat.songs.length;
  return cat;
}

const normalize = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const clean = (s, max = 80) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, max);

// índice de texto: título + artista derivado ("Título - Artista")
let textIndex = new Map();

function artistOf(title) {
  const parts = String(title || '').split(/\s+[-–]\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function indexCatalog(cat) {
  textIndex = new Map();
  for (const song of cat.songs || []) {
    textIndex.set(song.videoId, { t: normalize(song.title), a: normalize(artistOf(song.title)) });
  }
  return cat;
}

function buildCatalog() {
  return indexCatalog(
    applyHidden(
      applyVerified(mergeParaense(loadJson(CATALOG_FILE) || loadJson(SEED_FILE) || { songs: [], source: 'vazio', syncedAt: null }))
    )
  );
}
let catalog = buildCatalog();

const defaultState = () => ({
  current: null, // {qid, videoId, title, singer, startedAt, endedAt}
  queue: [], // [{qid, videoId, title, singer, addedAt}]
  votes: [], // [{voter, value}] — rodada atual (só com endedAt)
  favorites: [], // [{videoId, title}]
  settings: { onePerPerson: false },
  lastRound: null, // {title, singer, avg, count, at}
  history: [], // [{videoId, title, singer, at}] — já cantadas (mais recente primeiro)
});

let state = loadJson(STATE_FILE) || defaultState();
// saneamento básico ao carregar arquivo antigo
state.current = state.current || null;
state.queue = Array.isArray(state.queue) ? state.queue : [];
state.votes = Array.isArray(state.votes) ? state.votes : [];
state.favorites = Array.isArray(state.favorites) ? state.favorites : [];
state.settings = Object.assign({ onePerPerson: false }, state.settings || {});
state.history = Array.isArray(state.history) ? state.history : [];

function persist() {
  saveJson(STATE_FILE, state);
}

// Move a música que terminou (ou foi interrompida) para o histórico "Já cantadas".
function pushHistory(song, extra) {
  if (!song || !song.videoId) return;
  const votes = votesSummary();
  state.history.unshift({
    videoId: song.videoId,
    title: song.title,
    singer: song.singer,
    avg: votes.count ? votes.avg : null,
    count: votes.count || 0,
    ...(extra || {}),
    at: new Date().toISOString(),
  });
  if (state.history.length > 20) state.history.length = 20;
}

function findSong(videoId) {
  return (catalog.songs || []).find((s) => s.videoId === videoId) || null;
}

function votesSummary() {
  // open = votação acontecendo agora (música no ar, sem endedAt)
  const live = Boolean(state.current && !state.current.endedAt);
  if (!state.current || !state.votes.length) {
    return { count: 0, avg: 0, open: live };
  }
  const sum = state.votes.reduce((a, v) => a + v.value, 0);
  return {
    count: state.votes.length,
    avg: Math.round(sum / state.votes.length),
    open: live,
  };
}

function publicState() {
  return {
    current: state.current,
    queue: state.queue,
    history: state.history,
    votes: votesSummary(),
    myVotes: state.votes.map((v) => v.voter), // ids que já votaram (sem o valor individual na TV)
    favorites: state.favorites,
    settings: state.settings,
    lastRound: state.lastRound,
    catalog: {
      count: (catalog.songs || []).length,
      source: catalog.source || '?',
      syncedAt: catalog.syncedAt || null,
    },
  };
}

// ---------------------------------------------------------------- sync

const syncStatus = { running: false, last: null, lastError: null, lastTriedAt: null };

async function runSync() {
  if (syncStatus.running) return false;
  syncStatus.running = true;
  syncStatus.lastTriedAt = new Date().toISOString();
  try {
    const cat = applyVerified(mergeParaense(await syncCatalog((m) => console.log(m))));
    saveJson(CATALOG_FILE, cat);
    catalog = indexCatalog(applyHidden(cat));
    // reconta porCategory com paraense incluído
    const byCategory = {};
    for (const s of cat.songs) {
      const k = s.category || 'sem';
      byCategory[k] = (byCategory[k] || 0) + 1;
    }
    syncStatus.last = {
      at: cat.syncedAt,
      count: cat.songs.length,
      pagesOk: cat.pagesOk,
      pagesFail: cat.pagesFail,
      sources: cat.sources || [cat.source],
      byCategory,
    };
    syncStatus.lastError = null;
    console.log(`[sync] catálogo atualizado: ${cat.songs.length} músicas (${(cat.sources || [cat.source]).join(' + ')})`);
    // confere no YouTube os vídeos novos (em background, sem travar nada)
    if (!verifyStatus.running) {
      setImmediate(() => runVerifyNow(800).catch(() => {}));
    }
  } catch (err) {
    syncStatus.lastError = String((err && err.message) || err);
    console.log(`[sync] falhou (segue o catálogo atual): ${syncStatus.lastError}`);
  } finally {
    syncStatus.running = false;
  }
  return true;
}

function maybeSyncAtStartup() {
  const syncedAt = catalog.syncedAt ? Date.parse(catalog.syncedAt) : 0;
  const stale = Date.now() - syncedAt > 24 * 3600 * 1000;
  if (!catalog.syncedAt || stale) {
    setTimeout(() => runSync(), 4000); // não bloqueia a subida
  }
}
setInterval(() => runSync(), 12 * 3600 * 1000);

// ---------------------------------------------------------------- http utils

// Ações de dono (limpar fila, ocultar música, encerrar, próximo) podem ser
// protegidas com ADMIN_PIN. Sem a variável, tudo continua liberado.
const ADMIN_PIN = String(process.env.ADMIN_PIN || '').trim();
const PIN_REQUIRED = ADMIN_PIN.length > 0;

function isAdmin(req) {
  if (!PIN_REQUIRED) return true;
  const sent = String(req.headers['x-admin-pin'] || '').trim();
  return sent === ADMIN_PIN;
}

function denyAdmin(res) {
  return json(res, 401, { error: 'PIN do dono necessário.', needPin: true });
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

// ---------------------------------------------------------------- API

async function handleApi(req, res, pathname, url) {
  // ---- leitura
  if (req.method === 'GET' && pathname === '/api/state') {
    return json(res, 200, publicState());
  }

  if (req.method === 'GET' && pathname === '/api/songs') {
    const q = normalize(url.searchParams.get('q') || '');
    const cat = url.searchParams.get('category') || '';
    const videoId = clean(url.searchParams.get('videoId') || '', 20);
    const limit = Math.min(Number(url.searchParams.get('limit')) || 400, 800);
    let songs = catalog.songs || [];
    if (videoId) {
      songs = songs.filter((s) => s.videoId === videoId);
    } else {
      if (cat) songs = songs.filter((s) => s.category === cat);
      if (q) {
        const terms = q.split(/\s+/).filter(Boolean);
        const scored = [];
        for (const song of songs) {
          const idx = textIndex.get(song.videoId) || { t: normalize(song.title), a: '' };
          const hay = idx.t + ' ' + idx.a;
          if (!terms.every((term) => hay.includes(term))) continue;
          // relevância: título começa com o termo > alguma palavra começa > contém
          let score = 0;
          if (idx.t.startsWith(q)) score = 3;
          else if (new RegExp('(^|\\s)' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(idx.t)) score = 2;
          else if (idx.a.includes(q)) score = 1;
          scored.push({ song, score });
        }
        scored.sort((a, b) => b.score - a.score);
        songs = scored.map((x) => x.song);
      }
    }
    // remove versões repetidas da mesma música (mantém a de melhor posição)
    if (!url.searchParams.get('raw')) {
      const seen = new Set();
      songs = songs.filter((song) => {
        const key = (textIndex.get(song.videoId) || {}).t || normalize(song.title);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    if (url.searchParams.get('random') === '1' && songs.length) {
      const pick = songs[Math.floor(Math.random() * songs.length)];
      return json(res, 200, { count: 1, songs: [pick] });
    }
    return json(res, 200, { count: songs.length, songs: songs.slice(0, limit) });
  }

  if (req.method === 'GET' && pathname === '/api/sync') {
    return json(res, 200, { ...syncStatus, catalog: publicState().catalog });
  }

  if (req.method === 'GET' && pathname === '/api/verify') {
    const bad = [];
    for (const [videoId, v] of Object.entries(verified.cache)) {
      if (v.v !== 'bad') continue;
      if (bad.length < 40) bad.push({ videoId, title: v.t, author: v.a });
    }
    return json(res, 200, {
      ...verifyStatus,
      counts: verifyCounts(),
      blocked: blocklist.size,
      catalog: (catalog.songs || []).length,
      samples: bad,
    });
  }

  if (req.method === 'POST' && pathname === '/api/verify') {
    if (!isAdmin(req)) return denyAdmin(res);
    if (verifyStatus.running) return json(res, 409, { error: 'Verificação já em andamento.' });
    const raw = Number(url.searchParams.get('limit'));
    runVerifyNow(Number.isFinite(raw) && raw > 0 ? raw : Infinity);
    return json(res, 202, { started: true });
  }

  if (req.method === 'GET' && pathname === '/api/qr') {
    const target = url.searchParams.get('url') || '';
    if (!/^https?:\/\/[^/]+\/f\/?(\?.*)?$/.test(target)) {
      return json(res, 400, { error: 'URL inválida (esperado o endereço da página /f).' });
    }
    try {
      const svg = await QRCode.toString(target, {
        type: 'svg',
        margin: 1,
        width: 320,
        color: { dark: '#0b0b12', light: '#ffffff' },
      });
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(svg);
    } catch (e) {
      return json(res, 500, { error: 'Não foi possível gerar o QR.' });
    }
  }

  // ---- síncrono do catálogo
  if (req.method === 'POST' && pathname === '/api/sync') {
    if (!isAdmin(req)) return denyAdmin(res);
    if (syncStatus.running) return json(res, 409, { error: 'Sincronização já em andamento.' });
    runSync(); // em background
    return json(res, 202, { started: true });
  }

  // ---- fila
  if (req.method === 'POST' && pathname === '/api/queue') {
    const body = (await readJson(req)) || {};
    const videoId = clean(body.videoId, 20);
    const singer = clean(body.singer, 60);
    const song = findSong(videoId);
    if (!song) return json(res, 404, { error: 'Música fora do catálogo.' });
    if (!singer) return json(res, 400, { error: 'Diga quem vai cantar.' });
    if (state.queue.length >= 60) return json(res, 409, { error: 'Fila cheia (máx. 60).' });
    if (
      state.settings.onePerPerson &&
      state.queue.some((q) => normalize(q.singer) === normalize(singer))
    ) {
      return json(res, 409, {
        error: `${singer} já tem uma música na fila (modo "uma música por pessoa").`,
      });
    }
    const device = clean(body.device, 40);
    const item = {
      qid: makeQid(),
      videoId,
      title: song.title,
      singer,
      duration: song.duration || null,
      device,
      addedAt: new Date().toISOString(),
    };
    state.queue.push(item);
    persist();
    return json(res, 200, { ok: true, item, state: publicState() });
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/queue/')) {
    const qid = pathname.slice('/api/queue/'.length);
    const device = clean(url.searchParams.get('device') || '', 40);
    const item = state.queue.find((q) => q.qid === qid);
    if (item && !isAdmin(req) && !(device && item.device && item.device === device)) {
      return json(res, 403, { error: 'Só quem pediu (ou o dono) pode remover.' });
    }
    const i = state.queue.findIndex((q) => q.qid === qid);
    if (i >= 0) state.queue.splice(i, 1);
    persist();
    return json(res, 200, { ok: true, state: publicState() });
  }

  if (req.method === 'POST' && pathname === '/api/queue/move') {
    if (!isAdmin(req)) return denyAdmin(res);
    const body = (await readJson(req)) || {};
    const i = state.queue.findIndex((q) => q.qid === body.qid);
    if (i < 0) return json(res, 404, { error: 'Item não encontrado.' });
    const j = body.dir === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= state.queue.length) return json(res, 200, { ok: true, state: publicState() });
    [state.queue[i], state.queue[j]] = [state.queue[j], state.queue[i]];
    persist();
    return json(res, 200, { ok: true, state: publicState() });
  }

  if (req.method === 'POST' && pathname === '/api/queue/clear') {
    if (!isAdmin(req)) return denyAdmin(res);
    state.queue = [];
    persist();
    return json(res, 200, { ok: true, state: publicState() });
  }

  // ---- tocar / próxima / fim
  if (req.method === 'POST' && pathname === '/api/play') {
    if (!isAdmin(req)) return denyAdmin(res);
    const body = (await readJson(req)) || {};
    let song = null;
    let singer = clean(body.singer, 60);
    if (body.qid) {
      const i = state.queue.findIndex((q) => q.qid === body.qid);
      if (i < 0) return json(res, 404, { error: 'Item não está na fila.' });
      song = state.queue[i];
      singer = song.singer;
      state.queue.splice(i, 1);
    } else if (body.videoId) {
      const found = findSong(clean(body.videoId, 20));
      if (!found) return json(res, 404, { error: 'Música fora do catálogo.' });
      if (!singer) singer = 'Cantor(a)';
      song = { videoId: found.videoId, title: found.title, qid: null };
    }
    if (!song) return json(res, 400, { error: 'Nada para tocar.' });
    pushHistory(state.current); // a que estava tocando (se houver) vai p/ "Já cantadas"
    state.current = {
      qid: makeQid(),
      videoId: song.videoId,
      title: song.title,
      singer,
      startedAt: new Date().toISOString(),
      endedAt: null,
    };
    state.votes = [];
    persist();
    return json(res, 200, { ok: true, state: publicState() });
  }

  if (req.method === 'POST' && pathname === '/api/song-ended') {
    if (!isAdmin(req)) return denyAdmin(res);
    if (!state.current) return json(res, 409, { error: 'Nada tocando.' });
    if (!state.current.endedAt) {
      state.current.endedAt = new Date().toISOString();
      persist();
    }
    return json(res, 200, { ok: true, state: publicState() });
  }

  if (req.method === 'POST' && pathname === '/api/next') {
    if (!isAdmin(req)) return denyAdmin(res);
    const body = (await readJson(req)) || {};
    // Proteção contra duas TVs avançarem duas vezes a mesma rodada.
    if (body.fromQid && (!state.current || state.current.qid !== body.fromQid)) {
      return json(res, 409, { error: 'Já avançou.', state: publicState() });
    }
    if (state.current && state.current.endedAt && state.votes.length) {
      const sum = state.votes.reduce((a, v) => a + v.value, 0);
      state.lastRound = {
        title: state.current.title,
        singer: state.current.singer,
        avg: Math.round(sum / state.votes.length),
        count: state.votes.length,
        at: new Date().toISOString(),
      };
    }
    const next = state.queue.shift() || null;
    pushHistory(state.current); // a rodada anterior vai p/ "Já cantadas"
    state.current = next
      ? {
          qid: makeQid(),
          videoId: next.videoId,
          title: next.title,
          singer: next.singer,
          startedAt: new Date().toISOString(),
          endedAt: null,
        }
      : null;
    state.votes = [];
    persist();
    return json(res, 200, { ok: true, state: publicState() });
  }

  // ---- nota da plateia
  if (req.method === 'POST' && pathname === '/api/vote') {
    const body = (await readJson(req)) || {};
    const voter = clean(body.voter, 40);
    const value = Math.max(0, Math.min(100, Math.round(Number(body.value))));
    // votação AO VIVO: vale enquanto a música toca; fecha quando ela termina
    if (!state.current) {
      return json(res, 409, { error: 'Ninguém está cantando agora.' });
    }
    if (state.current.endedAt) {
      return json(res, 409, { error: 'A votação já fechou — a nota está no telão.' });
    }
    if (!voter) return json(res, 400, { error: 'Identificação ausente.' });
    if (!Number.isFinite(value)) return json(res, 400, { error: 'Nota inválida.' });
    const existing = state.votes.find((v) => v.voter === voter);
    if (existing) existing.value = value;
    else state.votes.push({ voter, value });
    persist();
    return json(res, 200, { ok: true, votes: votesSummary(), state: publicState() });
  }

  // ---- ocultar música do catálogo (não é karaokê de verdade)
  if (pathname === '/api/hide' && (req.method === 'GET' || req.method === 'POST')) {
    if (req.method === 'GET') {
      return json(res, 200, { ok: true, hidden: [...hidden] });
    }
    if (!isAdmin(req)) return denyAdmin(res);
    const body = (await readJson(req)) || {};
    const videoId = clean(body.videoId, 20);
    if (!videoId) return json(res, 400, { error: 'Música não informada.' });
    const hide = body.hide !== false;
    if (hide) {
      hidden.add(videoId);
      catalog.songs = (catalog.songs || []).filter((song) => song.videoId !== videoId);
      state.queue = state.queue.filter((q) => q.videoId !== videoId);
      state.favorites = state.favorites.filter((f) => f.videoId !== videoId);
      persist();
    } else {
      hidden.delete(videoId);
      saveJson(HIDDEN_FILE, [...hidden]);
      // recarrega da fonte para a música voltar ao catálogo
      catalog = buildCatalog();
      return json(res, 200, { ok: true, hidden: [...hidden], state: publicState() });
    }
    saveJson(HIDDEN_FILE, [...hidden]);
    return json(res, 200, { ok: true, hidden: [...hidden], state: publicState() });
  }

  // ---- favoritos
  if (req.method === 'POST' && pathname === '/api/favorites') {
    const body = (await readJson(req)) || {};
    const videoId = clean(body.videoId, 20);
    const song = findSong(videoId);
    if (!song) return json(res, 404, { error: 'Música fora do catálogo.' });
    const i = state.favorites.findIndex((f) => f.videoId === videoId);
    let added;
    if (i >= 0) {
      state.favorites.splice(i, 1);
      added = false;
    } else {
      state.favorites.push({ videoId, title: song.title });
      added = true;
    }
    persist();
    return json(res, 200, { ok: true, added, state: publicState() });
  }

  // ---- ajustes
  if (req.method === 'POST' && pathname === '/api/settings') {
    if (!isAdmin(req)) return denyAdmin(res);
    const body = (await readJson(req)) || {};
    if (typeof body.onePerPerson === 'boolean') state.settings.onePerPerson = body.onePerPerson;
    persist();
    return json(res, 200, { ok: true, state: publicState() });
  }

  return json(res, 404, { error: 'Rota não encontrada.' });
}

// ---------------------------------------------------------------- estáticos

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Não encontrado.');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // app local: nunca cachear, senão TV/celular ficam presos na versão antiga
      'Cache-Control': 'no-store, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
    };
    if (ext === '.html') headers['Content-Security-Policy'] = CSP;
    res.writeHead(200, headers);
    res.end(data);
  });
}

function serveHtml(res, name) {
  fs.readFile(path.join(PUBLIC, name), (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Erro interno.');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': CSP,
    });
    res.end(data);
  });
}

// ---------------------------------------------------------------- servidor

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);

  try {
    if (pathname.startsWith('/api/')) {
      return await handleApi(req, res, pathname, url);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json(res, 405, { error: 'Método não permitido.' });
    }

    if (pathname === '/' || pathname === '/index.html') return serveHtml(res, 'index.html');
    if (pathname === '/f' || pathname === '/f/') return serveHtml(res, 'phone.html');

    const safe = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(PUBLIC, safe);
    if (safe !== '.' && filePath.startsWith(PUBLIC) && path.extname(safe)) {
      return serveFile(res, filePath);
    }
    return serveHtml(res, 'index.html');
  } catch (err) {
    console.error('[erro]', err);
    return json(res, 500, { error: 'Erro interno do servidor.' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Karaokê da Família rodando em http://0.0.0.0:${PORT}`);
  console.log(`Catálogo: ${(catalog.songs || []).length} músicas (${catalog.source || '?'})`);
  maybeSyncAtStartup();
});
