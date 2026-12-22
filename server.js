'use strict';

/**
 * Sorteio Amigo Secreto — servidor sem dependências externas.
 *
 * Princípios de privacidade:
 *  - O resultado do sorteio fica só no servidor (arquivo data/draws.json).
 *  - Cada participante tem um token próprio; /api/result/:token devolve
 *    APENAS o resultado daquele participante.
 *  - O painel do organizador (/api/panel/:panelToken) devolve apenas os
 *    links para enviar — nunca quem sorteou quem.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'draws.json');
const MAX_PARTICIPANTS = 100;
const MAX_BODY = 100 * 1024;
const STEP_LIMIT = 500000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

// ---------------------------------------------------------------- storage

function loadDraws() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveDraws(draws) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(draws, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

function makeToken(bytes = 18) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function cleanName(value) {
  return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').slice(0, 60);
}

function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Monta uma atribuição bijetiva (cada participante sorteia exatamente um
 * outro, ninguém si mesmo) respeitando restrições de exclusão.
 * items: [{ id, excludeIds: Set<id> }] -> returns assign[pos] = índice sorteado, ou null.
 */
function buildAssignment(items) {
  const n = items.length;
  const posOrder = shuffled(items.map((_, i) => i));
  const candOrder = items.map((_, i) => shuffled(items.map((_, j) => j)));
  const assign = new Array(n).fill(-1);
  const used = new Array(n).fill(false);
  let steps = 0;

  function bt(k) {
    if (k === n) return true;
    if (++steps > STEP_LIMIT) return false;
    const pos = posOrder[k];
    for (const cand of candOrder[pos]) {
      if (cand === pos || used[cand]) continue;
      if (items[pos].excludeIds.has(items[cand].id)) continue;
      assign[pos] = cand;
      used[cand] = true;
      if (bt(k + 1)) return true;
      used[cand] = false;
      assign[pos] = -1;
    }
    return false;
  }

  return bt(0) ? assign : null;
}

// ---------------------------------------------------------------- http utils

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
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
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

function htmlHeaders() {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': CSP,
  };
}

// ---------------------------------------------------------------- API

async function handleCreateDraw(req, res) {
  const body = await readJson(req);
  if (!body || typeof body !== 'object') {
    return json(res, 400, { error: 'Requisição inválida.' });
  }

  const title = cleanName(body.title) || 'Amigo Secreto Natal 2026';
  const value = cleanName(body.value).slice(0, 40);
  const organizerName = cleanName(body.organizerName);

  const rawParts = Array.isArray(body.participants) ? body.participants : [];
  const names = [];
  const seen = new Set();

  for (const p of rawParts) {
    const name = cleanName(p && p.name);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) {
      return json(res, 400, { error: `Nome duplicado: "${name}". Cada participante precisa de um nome único.` });
    }
    seen.add(key);
    names.push({
      name,
      exclude: Array.isArray(p.exclude) ? p.exclude.map(cleanName).filter(Boolean) : [],
    });
  }

  // Quem organiza e quer participar é incluído automaticamente.
  if (organizerName && !seen.has(organizerName.toLowerCase())) {
    names.push({ name: organizerName, exclude: [] });
    seen.add(organizerName.toLowerCase());
  }

  if (names.length < 2) {
    return json(res, 400, { error: 'Adicione pelo menos 2 participantes para sortear.' });
  }
  if (names.length > MAX_PARTICIPANTS) {
    return json(res, 400, { error: `Máximo de ${MAX_PARTICIPANTS} participantes.` });
  }

  const items = names.map((p, i) => ({
    id: `p${i}_${makeToken(3)}`,
    name: p.name,
    excludeIds: new Set(),
  }));

  const byName = new Map(items.map((it) => [it.name.toLowerCase(), it]));
  for (let i = 0; i < items.length; i++) {
    for (const ex of names[i].exclude) {
      const target = byName.get(ex.toLowerCase());
      if (!target) {
        return json(res, 400, { error: `Restrição inválida: "${ex}" não está na lista de participantes.` });
      }
      if (target.id !== items[i].id) items[i].excludeIds.add(target.id);
    }
  }

  const assign = buildAssignment(items);
  if (!assign) {
    return json(res, 400, {
      error: 'Não foi possível fazer o sorteio com essas restrições. Ajuste as restrições e tente novamente.',
    });
  }

  const participants = items.map((it, i) => ({
    id: it.id,
    name: it.name,
    token: makeToken(),
    draws: items[assign[i]].id, // segredo: nunca sai do servidor
  }));

  let organizerId = null;
  if (organizerName) {
    const me = participants.find((p) => p.name.toLowerCase() === organizerName.toLowerCase());
    if (me) organizerId = me.id;
  }

  const draw = {
    id: makeToken(8),
    panelToken: makeToken(),
    title,
    value,
    organizerId,
    createdAt: new Date().toISOString(),
    participants,
  };

  const draws = loadDraws();
  draws[draw.id] = draw;
  saveDraws(draws);

  console.log(`[sorteio] "${title}" criado com ${participants.length} participantes.`);
  return json(res, 200, { ok: true, panelToken: draw.panelToken });
}

function handlePanel(res, panelToken) {
  const draws = loadDraws();
  const draw = Object.values(draws).find((d) => d.panelToken === panelToken);
  if (!draw) return json(res, 404, { error: 'Painel não encontrado.' });

  const organizer = draw.organizerId
    ? draw.participants.find((p) => p.id === draw.organizerId)
    : null;

  return json(res, 200, {
    ok: true,
    title: draw.title,
    value: draw.value,
    createdAt: draw.createdAt,
    participants: draw.participants.map((p) => ({ name: p.name, token: p.token })),
    organizer: organizer ? { name: organizer.name, token: organizer.token } : null,
  });
}

function handleResult(res, token) {
  const draws = loadDraws();
  for (const draw of Object.values(draws)) {
    const me = draw.participants.find((p) => p.token === token);
    if (!me) continue;
    const drawn = draw.participants.find((p) => p.id === me.draws);
    if (!drawn) return json(res, 500, { error: 'Resultado indisponível.' });
    return json(res, 200, {
      ok: true,
      title: draw.title,
      value: draw.value,
      name: me.name,
      drawnName: drawn.name,
      createdAt: draw.createdAt,
    });
  }
  return json(res, 404, { error: 'Link inválido. Peça um novo link para quem organizou o sorteio.' });
}

// ---------------------------------------------------------------- static

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Não encontrado.');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
}

function serveSpa(res) {
  fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Erro interno.');
      return;
    }
    res.writeHead(200, htmlHeaders());
    res.end(data);
  });
}

// ---------------------------------------------------------------- server

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);
  console.log(`${new Date().toISOString()} ${req.method} ${pathname} host=${req.headers.host || '-'} ref=${req.headers.referer || '-'}`);

  try {
    if (req.method === 'POST' && pathname === '/api/draws') {
      return await handleCreateDraw(req, res);
    }
    if (req.method === 'GET' && pathname.startsWith('/api/panel/')) {
      return handlePanel(res, pathname.slice('/api/panel/'.length));
    }
    if (req.method === 'GET' && pathname.startsWith('/api/result/')) {
      return handleResult(res, pathname.slice('/api/result/'.length));
    }
    if (pathname.startsWith('/api/')) {
      return json(res, 404, { error: 'Rota não encontrada.' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json(res, 405, { error: 'Método não permitido.' });
    }

    // Arquivos estáticos; todo o resto é a SPA (painel e resultado).
    const safe = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(PUBLIC_DIR, safe);
    if (safe !== '.' && filePath.startsWith(PUBLIC_DIR) && path.extname(safe)) {
      return serveFile(res, filePath);
    }
    return serveSpa(res);
  } catch (err) {
    console.error('[erro]', err);
    return json(res, 500, { error: 'Erro interno do servidor.' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Sorteio Amigo Secreto rodando em http://0.0.0.0:${PORT}`);
});
