'use strict';

/**
 * Sincronização do catálogo com tvkaraoke.com.br
 *
 * Estratégia: baixa páginas públicas de listagem (home, top, novas e
 * categorias paginadas) e extrai, de cada cartão, o ID do vídeo do YouTube,
 * o título, o link da música e a duração. Guardamos apenas metadados — os
 * vídeos tocam via embed do YouTube.
 */

const BASE = 'https://www.tvkaraoke.com.br';
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const CATEGORIES = [
  'musicas_karaoke_online',
  'amostas_musicas_karaoke_nacionais',
  'portuguesas_espanholas_latinas',
  'musicas_karaoke_internacionais',
  'amostras_musicas_karaoke_internacionais',
  'karaoke_japonesas_koreanas_chinesas',
  'musicas_karaoke_gospel',
];

const CATEGORY_LABEL = {
  musicas_karaoke_online: 'varias',
  amostas_musicas_karaoke_nacionais: 'nacionais',
  portuguesas_espanholas_latinas: 'latinas',
  musicas_karaoke_internacionais: 'internacionais',
  amostras_musicas_karaoke_internacionais: 'internacionais',
  karaoke_japonesas_koreanas_chinesas: 'asiaticas',
  musicas_karaoke_gospel: 'gospel',
};

function sources() {
  const list = [
    { url: '/', category: 'destaque' },
    { url: '/topvideos.html', category: 'top' },
    { url: '/newvideos.html', category: 'novas' },
  ];
  for (const c of CATEGORIES) {
    for (let p = 1; p <= 3; p++) {
      list.push({ url: `/browse-${c}-videos-${p}-date.html`, category: CATEGORY_LABEL[c] });
    }
  }
  return list;
}

async function fetchText(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9' },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function titleFromSlug(url) {
  try {
    const seg = new URL(url).pathname.split('/').pop().replace(/\.html$/, '');
    const slug = seg.replace(/_[a-z0-9]{5,}$/, '');
    return slug
      .split('-')
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');
  } catch {
    return '';
  }
}

const THUMB_RE = /(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([A-Za-z0-9_-]{11})\//gi;
const HREF_RE = /href=["']((?:https?:\/\/www\.tvkaraoke\.com\.br)?\/[a-z0-9-]+_[a-z0-9]{5,}\.html)["']/gi;

/** Lê um atributo tolerando aspas duplas ou simples. */
function attr(str, name) {
  const m =
    str.match(new RegExp('\\b' + name + '="([^"]{3,160})"', 'i')) ||
    str.match(new RegExp("\\b" + name + "='([^']{3,160})'", 'i'));
  return m ? m[1] : null;
}

/** Extrai as músicas de uma página HTML de listagem. */
function parsePage(html, category) {
  const songs = [];
  const seen = new Set();
  let m;
  THUMB_RE.lastIndex = 0;
  while ((m = THUMB_RE.exec(html))) {
    const videoId = m[1];
    if (seen.has(videoId)) continue;
    const idx = m.index;

    // Janela antes da miniatura: procurar o link da página da música.
    const before = html.slice(Math.max(0, idx - 1200), idx);
    let href = null;
    let hm;
    HREF_RE.lastIndex = 0;
    while ((hm = HREF_RE.exec(before))) href = hm[1];
    if (!href) continue; // miniatura sem página associada (anúncio etc.)
    if (href.startsWith('/')) href = BASE + href;

    // Título: alt da própria <img> ou title do link que a contém.
    const tagStart = html.lastIndexOf('<', idx);
    const tagEnd = html.indexOf('>', idx);
    const imgTag = tagStart >= 0 && tagEnd > tagStart ? html.slice(tagStart, tagEnd + 1) : '';
    let title = null;
    let t = attr(imgTag, 'alt');
    if (!t) {
      const aStart = html.lastIndexOf('<a', tagStart);
      const anchor = aStart >= 0 ? html.slice(aStart, tagStart) : '';
      t = attr(anchor, 'title');
    }
    if (t) {
      title = decodeEntities(t)
        .replace(/\s*-\s*\d{3,6}\s*$/, '')
        .trim();
    }
    if (!title) title = titleFromSlug(href);
    if (!title) continue;

    // Duração: último "mm:ss" antes da miniatura (sem cortar o zero).
    const dms = [...before.matchAll(/(?<![\d:])(\d{1,2}:\d{2})/g)];
    seen.add(videoId);
    songs.push({
      videoId,
      title,
      url: href,
      duration: dms.length ? dms[dms.length - 1][1] : '',
      category,
    });
  }
  return songs;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const stripCdata = (s) => s.replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim();

/**
 * Catálogo COMPLETO a partir dos video-sitemaps do Google (5 arquivos com
 * milhares de entradas cada: loc, título, miniatura, duração, player).
 */
function parseVideoSitemap(xml) {
  const songs = [];
  const seen = new Set();
  const blocks = xml.split('<url>').slice(1);
  for (const block of blocks) {
    const locM = block.match(/<loc>([\s\S]*?)<\/loc>/);
    const titleM =
      block.match(/<video:title>([\s\S]*?)<\/video:title>/) ||
      block.match(/<video:title>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/video:title>/);
    const thumbM = block.match(/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([A-Za-z0-9_-]{11})\//);
    const embedM = block.match(/youtube\.com\/embed\/([A-Za-z0-9_-]{11})/);
    const durM = block.match(/<video:duration>(\d+)<\/video:duration>/);

    const videoId = (thumbM && thumbM[1]) || (embedM && embedM[1]);
    let loc = locM ? decodeEntities(locM[1].trim()) : '';
    if (!videoId || !loc) continue;
    if (loc.startsWith('/')) loc = BASE + loc;
    if (!loc.includes('tvkaraoke.com.br/')) continue;
    if (seen.has(videoId)) continue;

    let title = titleM ? decodeEntities(stripCdata(titleM[1])).trim() : '';
    if (!title) title = titleFromSlug(loc);
    if (!title) continue;

    const sec = durM ? Number(durM[1]) : 0;
    const duration = sec
      ? String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0')
      : '';

    seen.add(videoId);
    songs.push({ videoId, title, url: loc, duration, category: 'catalogo' });
  }
  return songs;
}

/**
 * Busca todas as fontes e devolve o catálogo consolidado:
 *  1) páginas de listagem (top, novas, categorias) — ganham categorias;
 *  2) video-sitemaps — preenchem o resto = catálogo inteiro do site.
 */
async function syncCatalog(log = console.log) {
  const pages = sources();
  const byId = new Map();
  let ok = 0;
  let fail = 0;

  //1) listagens
  for (let i = 0; i < pages.length; i += 3) {
    const batch = pages.slice(i, i + 3);
    const results = await Promise.allSettled(
      batch.map(async (s) => {
        const html = await fetchText(BASE + s.url);
        return { songs: parsePage(html, s.category), url: s.url };
      })
    );
    results.forEach((r, j) => {
      if (r.status === 'fulfilled') {
        ok++;
        for (const song of r.value.songs) {
          if (!byId.has(song.videoId)) byId.set(song.videoId, song);
        }
        log(`sync: ${r.value.url} → ${r.value.songs.length} músicas`);
      } else {
        fail++;
        log(`sync: falhou ${batch[j].url}: ${r.reason && r.reason.message}`);
      }
    });
    await sleep(300);
  }
  const listed = byId.size;

  //2) video-sitemaps (catálogo completo; arquivos grandes, um por vez)
  try {
    const idx = await fetchText(BASE + '/video-sitemap-index.xml', 30000);
    const files = [...idx.matchAll(/<loc>([^<]*video-sitemap-\d+\.xml)<\/loc>/g)].map((m) =>
      m[1].startsWith('/') ? BASE + m[1] : m[1]
    );
    log(`sync: ${files.length} video-sitemap(s) no índice`);
    for (const f of files) {
      try {
        const xml = await fetchText(f, 90000);
        const songs = parseVideoSitemap(xml);
        for (const s of songs) if (!byId.has(s.videoId)) byId.set(s.videoId, s);
        ok++;
        log(`sync: ${f.split('/').pop()} → ${songs.length} entradas`);
      } catch (e) {
        fail++;
        log(`sync: falhou ${f}: ${e && e.message}`);
      }
      await sleep(300);
    }
  } catch (e) {
    log(`sync: índice de video-sitemap indisponível: ${e && e.message}`);
  }

  const songs = [...byId.values()];
  if (!songs.length) throw new Error(`nenhuma música encontrada (ok=${ok}, fail=${fail})`);
  return {
    source: 'tvkaraoke.com.br',
    syncedAt: new Date().toISOString(),
    pagesOk: ok,
    pagesFail: fail,
    listed,
    songs,
  };
}

module.exports = { syncCatalog, parsePage, parseVideoSitemap, sources };
