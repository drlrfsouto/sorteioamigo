'use strict';

/**
 * Sincronização do catálogo com:
 *  1) tvkaraoke.com.br — listagens + video-sitemaps (catálogo completo)
 *  2) caraoke.com.br — listas atuais (ranking diário), estilos e acervo
 *
 * Guardamos apenas metadados + ID do YouTube; os vídeos tocam via embed.
 */

const TVK = 'https://www.tvkaraoke.com.br';
const CARAOKE = 'https://caraoke.com.br';
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

// ---------------------------------------------------------------- tvkaraoke

const TVK_CATEGORIES = [
  'musicas_karaoke_online',
  'amostas_musicas_karaoke_nacionais',
  'portuguesas_espanholas_latinas',
  'musicas_karaoke_internacionais',
  'amostras_musicas_karaoke_internacionais',
  'karaoke_japonesas_koreanas_chinesas',
  'musicas_karaoke_gospel',
];

const TVK_CATEGORY_LABEL = {
  musicas_karaoke_online: 'varias',
  amostas_musicas_karaoke_nacionais: 'nacionais',
  portuguesas_espanholas_latinas: 'latinas',
  musicas_karaoke_internacionais: 'internacionais',
  amostras_musicas_karaoke_internacionais: 'internacionais',
  karaoke_japonesas_koreanas_chinesas: 'asiaticas',
  musicas_karaoke_gospel: 'gospel',
};

function tvkSources() {
  const list = [
    { url: '/', category: 'destaque' },
    { url: '/topvideos.html', category: 'top' },
    { url: '/newvideos.html', category: 'novas' },
  ];
  for (const c of TVK_CATEGORIES) {
    for (let p = 1; p <= 3; p++) {
      list.push({ url: `/browse-${c}-videos-${p}-date.html`, category: TVK_CATEGORY_LABEL[c] });
    }
  }
  return list;
}

// ---------------------------------------------------------------- caraoke.com.br

/** Estilos com página própria no caraoke.com.br */
const CARAOKE_STYLES = [
  'sertanejo',
  'pagode',
  'samba',
  'forro',
  'mpb',
  'rock',
  'pop',
  'gospel',
  'funk',
  'brega',
  'internacional',
  'anos80',
  'anos90',
  'infantil',
  'romantica',
];

/**
 * Fontes do caraoke.com.br, em ordem de prioridade (a primeira que achar
 * uma música define a categoria dela):
 *  - /ranking + /mais-cantadas/* → listas ATUALIZADAS todo dia
 *  - /catalogo?cat=estilo → estilos para as linhas da TV
 *  - /catalogo?page=N → acervo completo (preenche o resto)
 *  - seção Novidades da home do catálogo
 */
function caraokeSources() {
  const list = [];

  // Ranking geral + por estilo (listas atuais)
  list.push({ url: '/ranking', category: 'mais-cantadas', pageStart: 1, maxPages: 3 });
  for (const s of CARAOKE_STYLES) {
    list.push({ url: `/mais-cantadas/${s}`, category: s, pageStart: 1, maxPages: 4 });
  }

  // Estilos do acervo (paginados via pageStart/maxPages)
  for (const s of CARAOKE_STYLES) {
    list.push({
      url: `/catalogo?cat=${s}`,
      category: s,
      pageStart: 1,
      maxPages: 10,
      stopOnEmpty: true,
    });
  }

  // Acervo geral a partir da página2 (evita repetir o topo já pego acima)
  list.push({
    url: '/catalogo',
    category: 'caraoke',
    pageStart: 2,
    maxPages: 150,
    stopOnEmpty: true,
  });

  // Novidades (seção específica na home do catálogo)
  list.push({
    url: '/catalogo',
    category: 'novidades',
    section: 'novidades',
    pageStart: 1,
    maxPages: 1,
  });

  return list;
}

// ---------------------------------------------------------------- http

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

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------- parsers

/** Extrai as músicas de uma página de listagem do tvkaraoke. */
function parsePage(html, category) {
  const songs = [];
  const seen = new Set();
  let m;
  THUMB_RE.lastIndex = 0;
  while ((m = THUMB_RE.exec(html))) {
    const videoId = m[1];
    if (seen.has(videoId)) continue;
    const idx = m.index;

    const before = html.slice(Math.max(0, idx - 1200), idx);
    let href = null;
    let hm;
    HREF_RE.lastIndex = 0;
    while ((hm = HREF_RE.exec(before))) href = hm[1];
    if (!href) continue;
    if (href.startsWith('/')) href = TVK + href;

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

const stripCdata = (s) => s.replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim();

/** Catálogo tvkaraoke a partir dos video-sitemaps. */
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
    if (loc.startsWith('/')) loc = TVK + loc;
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
 * Extrai músicas de uma página do caraoke.com.br.
 * Formato: miniatura do YouTube + título (alt do img ou heading próximo).
 * Aceita HTML cru ou markdown (fetch de teste).
 */
function parseCaraokePage(html, category) {
  const songs = [];
  const seen = new Set();

  // HTML: <img src=".../vi/ID/..." alt="Título">
  const IMG_RE =
    /<img[^>]+src=["']((?:https?:)?\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([A-Za-z0-9_-]{11})\/[^"']+)["'][^>]*>/gi;
  // Markdown: ![Título](https://i.ytimg.com/vi/ID/mqdefault.jpg)
  const MD_RE =
    /!\[([^\]]*)\]\((https?:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([A-Za-z0-9_-]{11})\/[^)]+)\)/g;

  let m;
  IMG_RE.lastIndex = 0;
  while ((m = IMG_RE.exec(html))) {
    const videoId = m[2];
    if (seen.has(videoId)) continue;
    const tag = m[0];
    let title = (attr(tag, 'alt') || '').trim();
    if (!title || title.length < 2) {
      const after = html.slice(m.index, m.index + 600);
      const h = after.match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i);
      if (h) title = stripTags(h[1]);
    }
    if (!title || title.length < 2) continue;
    // ignora lixo de UI ("Procurando músicas...", etc.)
    if (/^(procurando|nenhuma|carregando|todas as|músicas)/i.test(title)) continue;
    seen.add(videoId);
    songs.push({
      videoId,
      title: title.replace(/\s+/g, ' ').trim().slice(0, 160),
      url: `https://www.youtube.com/watch?v=${videoId}`,
      duration: '',
      category,
    });
  }

  if (!songs.length) {
    MD_RE.lastIndex = 0;
    while ((m = MD_RE.exec(html))) {
      const videoId = m[3];
      if (seen.has(videoId)) continue;
      let title = (m[1] || '').trim();
      if (!title || title.length < 2) continue;
      if (/^(procurando|nenhuma|carregando)/i.test(title)) continue;
      seen.add(videoId);
      songs.push({
        videoId,
        title: title.replace(/\s+/g, ' ').trim().slice(0, 160),
        url: `https://www.youtube.com/watch?v=${videoId}`,
        duration: '',
        category,
      });
    }
  }

  return songs;
}

/** Recorta só a seção "Novidades" da home do catálogo (quando existir). */
function sliceNovidades(html) {
  const idx = html.search(/>\s*Novidades\s*</i) >= 0
    ? html.search(/>\s*Novidades\s*</i)
    : html.search(/chegaram por último/i);
  if (idx < 0) return html;
  return html.slice(idx, idx + 8000);
}

// ---------------------------------------------------------------- sync

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchSeries(base, source, log, byId, stats) {
  const pageStart = source.pageStart || 1;
  const maxPages = source.maxPages || 1;
  const stopOnEmpty = Boolean(source.stopOnEmpty);
  let emptyRun = 0;

  for (let p = pageStart; p < pageStart + maxPages; p++) {
    let url;
    if (source.section === 'novidades') {
      url = base + source.url;
    } else {
      const clean = source.url.replace(/[?&]page=\d+/, '').replace(/\?$/, '');
      const sep = clean.includes('?') ? '&' : '?';
      url = base + clean + sep + 'page=' + p;
    }

    try {
      let html = await fetchText(url, 20000);
      if (source.section === 'novidades') html = sliceNovidades(html);
      const songs = parseCaraokePage(html, source.category);
      let added = 0;
      for (const s of songs) {
        if (!byId.has(s.videoId)) {
          byId.set(s.videoId, s);
          added++;
        }
      }
      stats.ok++;
      if (songs.length) {
        log(`sync: caraoke ${url.replace(base, '')} → ${songs.length} (${added} novas)`);
      }
      if (stopOnEmpty && added === 0) {
        emptyRun++;
        if (emptyRun >= 2) break;
      } else if (added > 0) {
        emptyRun = 0;
      }
      if (stopOnEmpty && !songs.length) break;
    } catch (e) {
      stats.fail++;
      if (p === pageStart) log(`sync: caraoke falhou ${url.replace(base, '')}: ${e && e.message}`);
      if (stopOnEmpty) break;
    }
    await sleep(280);
  }
}

async function syncCaraoke(log, byId, stats) {
  const sources = caraokeSources();
  log(`sync: caraoke.com.br — ${sources.length} fontes (ranking + estilos + acervo)`);
  for (const src of sources) {
    await fetchSeries(CARAOKE, src, log, byId, stats);
  }
}

/**
 * Catálogo consolidado:
 *  1) listagens tvkaraoke (categorias do site)
 *  2) caraoke.com.br (listas atuais + estilos + acervo)
 *  3) video-sitemaps tvkaraoke (preenchem o resto)
 */
async function syncCatalog(log = console.log) {
  const byId = new Map();
  const stats = { ok: 0, fail: 0 };

  //1) listagens tvkaraoke
  const pages = tvkSources();
  for (let i = 0; i < pages.length; i += 3) {
    const batch = pages.slice(i, i + 3);
    const results = await Promise.allSettled(
      batch.map(async (s) => {
        const html = await fetchText(TVK + s.url);
        return { songs: parsePage(html, s.category), url: s.url };
      })
    );
    results.forEach((r, j) => {
      if (r.status === 'fulfilled') {
        stats.ok++;
        for (const song of r.value.songs) {
          if (!byId.has(song.videoId)) byId.set(song.videoId, song);
        }
        log(`sync: ${r.value.url} → ${r.value.songs.length} músicas`);
      } else {
        stats.fail++;
        log(`sync: falhou ${batch[j].url}: ${r.reason && r.reason.message}`);
      }
    });
    await sleep(300);
  }
  const listed = byId.size;

  //2) caraoke.com.br (listas atuais + estilos + acervo)
  try {
    await syncCaraoke(log, byId, stats);
  } catch (e) {
    log(`sync: caraoke.com.br indisponível: ${e && e.message}`);
  }
  const afterCaraoke = byId.size;

  //3) video-sitemaps tvkaraoke (catálogo completo; arquivos grandes)
  try {
    const idx = await fetchText(TVK + '/video-sitemap-index.xml', 30000);
    const files = [...idx.matchAll(/<loc>([^<]*video-sitemap-\d+\.xml)<\/loc>/g)].map((m) =>
      m[1].startsWith('/') ? TVK + m[1] : m[1]
    );
    log(`sync: ${files.length} video-sitemap(s) no índice`);
    for (const f of files) {
      try {
        const xml = await fetchText(f, 90000);
        const songs = parseVideoSitemap(xml);
        for (const s of songs) if (!byId.has(s.videoId)) byId.set(s.videoId, s);
        stats.ok++;
        log(`sync: ${f.split('/').pop()} → ${songs.length} entradas`);
      } catch (e) {
        stats.fail++;
        log(`sync: falhou ${f}: ${e && e.message}`);
      }
      await sleep(300);
    }
  } catch (e) {
    log(`sync: índice de video-sitemap indisponível: ${e && e.message}`);
  }

  const songs = [...byId.values()];
  if (!songs.length) throw new Error(`nenhuma música encontrada (ok=${stats.ok}, fail=${stats.fail})`);

  const bySource = {};
  for (const s of songs) {
    const k = s.category || 'sem';
    bySource[k] = (bySource[k] || 0) + 1;
  }

  return {
    source: 'tvkaraoke.com.br+caraoke.com.br',
    sources: ['tvkaraoke.com.br', 'caraoke.com.br'],
    syncedAt: new Date().toISOString(),
    pagesOk: stats.ok,
    pagesFail: stats.fail,
    listed,
    afterCaraoke,
    byCategory: bySource,
    songs,
  };
}

module.exports = {
  syncCatalog,
  parsePage,
  parseVideoSitemap,
  parseCaraokePage,
  sliceNovidades,
  sources: tvkSources,
  caraokeSources,
  CARAOKE_STYLES,
};
