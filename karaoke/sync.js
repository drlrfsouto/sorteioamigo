'use strict';

/**
 * Sincronização do catálogo com:
 *  1) tvkaraoke.com.br — listagens + video-sitemaps (catálogo completo)
 *  2) caraoke.com.br — listas atuais (ranking diário), estilos e acervo
 *  3) kar4oke.com — listas públicas por estilo + artistas mais cantados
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

// ---------------------------------------------------------------- kar4oke.com

const KAR4OKE = 'https://kar4oke.com';

/**
 * Listas públicas do kar4oke.com (pt-br). O robots.txt deles permite `/`
 * (só bloqueia `/api/`, que NÃO usamos): pegamos as mesmas páginas que o
 * Google indexa. A home (índice 0) também fornece os artistas mais cantados.
 */
const K4_LISTS = [
  { url: '/pt-br/karaoke', category: 'mais-cantadas' },
  { url: '/pt-br/musicas-para-cantar-no-karaoke', category: 'mais-cantadas' },
  { url: '/pt-br/musicas-para-cantar-em-dupla', category: 'mais-cantadas' },
  { url: '/pt-br/karaoke-com-pontuacao', category: 'mais-cantadas' },
  { url: '/pt-br/karaoke-sertanejo', category: 'sertanejo' },
  { url: '/pt-br/karaoke-pagode', category: 'pagode' },
  { url: '/pt-br/karaoke-gospel', category: 'gospel' },
  { url: '/pt-br/karaoke-mpb', category: 'mpb' },
  { url: '/pt-br/karaoke-rock-nacional', category: 'rock' },
  { url: '/pt-br/karaoke-internacional', category: 'internacionais' },
  { url: '/pt-br/karaoke-forro', category: 'forro' },
  { url: '/pt-br/karaoke-infantil', category: 'infantil' },
  { url: '/pt-br/karaoke-anos-80', category: 'anos80' },
  { url: '/pt-br/karaoke-de-natal', category: 'natal' },
  { url: '/pt-br/musicas-de-ano-novo', category: 'natal' },
];

/** Teto de páginas de artista por sync (vêm dos artistas da home). */
const K4_MAX_ARTISTS = 80;

/** JSON-LD ItemList (as páginas publicam) → caminho → "Título – Artista". */
function parseKar4okeLd(html) {
  const map = new Map();
  const lists = [];
  const collect = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(collect);
    const t = node['@type'];
    if (t === 'ItemList' || (Array.isArray(t) && t.includes('ItemList'))) lists.push(node);
    for (const k of Object.keys(node)) collect(node[k]);
  };
  const scripts = html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of scripts) {
    try { collect(JSON.parse(m[1].trim())); } catch { /* json inválido — segue sem */ }
  }
  for (const list of lists) {
    for (const el of list.itemListElement || []) {
      const url = (el && (el.url || (el.item && el.item.url))) || '';
      const name = (el && (el.name || (el.item && el.item.name))) || '';
      if (!url || !name) continue;
      try {
        const path = new URL(url, KAR4OKE).pathname.replace(/\/+$/, '');
        map.set(path, decodeEntities(String(name)).trim());
      } catch { /* url inválida */ }
    }
  }
  return map;
}

/** Texto de item de lista: tira "N versões" e desgruda Maiúsculas coladas. */
function k4CleanText(s) {
  return decodeEntities(String(s || ''))
    .replace(/^[•·\s]+/, '')
    .replace(/\s*\d+\s*vers(ões|oes)?\s*$/i, '')
    .replace(/([a-zà-ú)\]?!]) ?([A-ZÀ-Ú])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Links de artista (1 segmento) numa página: /pt-br/karaoke/{artista}. */
function kar4okeArtistSlugs(html) {
  const re = /\/pt-br\/karaoke\/([^/"'?#]+)\/?["'#?)\s>]/g;
  const out = [];
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

/**
 * Extrai músicas de uma página do kar4oke.com (home, lista ou artista).
 * Aceita HTML cru (produção) ou markdown (fetch de teste): cada item tem
 * miniatura do YouTube perto de um link /pt-br/karaoke/{artista}/{musica}.
 * Título: JSON-LD → texto do link → alt → slug da URL.
 */
function parseKar4okePage(html, category) {
  const songs = [];
  const seen = new Set();
  const ld = parseKar4okeLd(html);
  const abs = (u) => { try { return new URL(u, KAR4OKE).href; } catch { return ''; } };
  const isSongUrl = (u) => {
    try { return /^\/pt-br\/karaoke\/[^/]+\/[^/]+\/?$/.test(new URL(u, KAR4OKE).pathname); }
    catch { return false; }
  };
  const pathOf = (u) => { try { return new URL(u).pathname.replace(/\/+$/, ''); } catch { return ''; } };

  // Miniatura/ID do YouTube em várias formas: URL normal, URL-encoded
  // (Next.js `/_next/image?url=...`), embed, watch e youtu.be.
  const THUMB =
    /(?:i\.ytimg\.com|img\.youtube\.com)(?:\/|%2F|\\\\\/)(?:vi|vi_webp)(?:\/|%2F|\\\\\/)([A-Za-z0-9_-]{11})|(?:youtube(?:-nocookie)?\.com)(?:\/|%2F)(?:embed|watch)(?:\/|%2F|%3Fv%3D|\?v=)([A-Za-z0-9_-]{11})|youtu\.be(?:\/|%2F)([A-Za-z0-9_-]{11})/g;
  const HREF = /href=["']((?:https?:\/\/kar4oke\.com)?\/pt-br\/karaoke\/[^"'\s]+\/[^"'\s]+)["']/g;

  let m;
  THUMB.lastIndex = 0;
  while ((m = THUMB.exec(html))) {
    const videoId = m[1] || m[2] || m[3];
    if (!videoId) continue;
    if (seen.has(videoId)) continue;
    const thumbEnd = m.index + m[0].length;

    let songUrl = null;
    let text = '';

    // markdown: ![](thumb)TEXTO](url) — o ")" fecha a imagem
    const imgEnd = html.indexOf(')', thumbEnd);
    if (imgEnd > 0 && imgEnd - thumbEnd < 300) {
      const br = html.indexOf('](', imgEnd);
      if (br > 0 && br - imgEnd < 600) {
        const uEnd = html.indexOf(')', br + 2);
        if (uEnd > br && isSongUrl(html.slice(br + 2, uEnd))) {
          songUrl = html.slice(br + 2, uEnd);
          text = html.slice(imgEnd + 1, br);
        }
      }
    }

    if (!songUrl) {
      // HTML: a âncora envolve a img (href antes) — senão, o link mais próximo depois
      const before = html.slice(Math.max(0, m.index - 900), m.index);
      HREF.lastIndex = 0;
      let b;
      let last = null;
      while ((b = HREF.exec(before))) last = b;
      const after = html.slice(thumbEnd, thumbEnd + 300);
      HREF.lastIndex = 0;
      const a = HREF.exec(after);
      const cand = (last && last[1]) || (a && a[1]);
      if (cand && isSongUrl(cand)) songUrl = cand;
      const gt = html.indexOf('>', thumbEnd);
      if (gt > 0 && gt - thumbEnd < 400) {
        let end = html.indexOf('</a>', gt);
        if (end < 0 || end - gt > 600) end = gt + 600;
        text = stripTags(html.slice(gt + 1, end));
      }
    }

    if (!songUrl) continue;
    const url = abs(songUrl);
    const path = pathOf(url);
    let title = (path && ld.get(path)) || '';
    if (!title) {
      title = k4CleanText(text);
      if (/^(cantar agora|grátis com|ver todas|todas as|baixe o app)/i.test(title)) title = '';
    }
    if (!title) {
      const ts = html.lastIndexOf('<', m.index);
      const te = html.indexOf('>', thumbEnd);
      if (ts >= 0 && te > ts && te - ts < 400) {
        const al = attr(html.slice(ts, te + 1), 'alt');
        if (al) title = decodeEntities(al).trim();
      }
    }
    if (!title) title = titleFromSlug(url);
    if (!title || title.length < 2) continue;

    seen.add(videoId);
    songs.push({ videoId, title: title.slice(0, 160), url, duration: '', category });
  }
  return songs;
}

/**
 * kar4oke.com: listas públicas (gênero/ocasião) + páginas dos artistas
 * mais cantados da home. Só HTML público — a API deles está bloqueada
 * no robots.txt e não é usada.
 */
async function syncKar4oke(log, byId, stats) {
  const merge = (songs) => {
    let added = 0;
    for (const s of songs) {
      if (!byId.has(s.videoId)) { byId.set(s.videoId, s); added++; }
    }
    return added;
  };

  log(`sync: kar4oke.com — ${K4_LISTS.length} listas + artistas (top ${K4_MAX_ARTISTS})`);
  let slugs = [];
  let total = 0;

  for (let i = 0; i < K4_LISTS.length; i++) {
    const src = K4_LISTS[i];
    try {
      const html = await fetchText(KAR4OKE + src.url, 20000);
      stats.ok++;
      const songs = parseKar4okePage(html, src.category);
      const added = merge(songs);
      total += added;
      if (songs.length) log(`sync: kar4oke ${src.url} → ${songs.length} (${added} novas)`);
      if (i === 0) slugs = [...new Set(kar4okeArtistSlugs(html))].slice(0, K4_MAX_ARTISTS);
    } catch (e) {
      stats.fail++;
      log(`sync: kar4oke falhou ${src.url}: ${e && e.message}`);
    }
    await sleep(280);
  }

  if (slugs.length) {
    log(`sync: kar4oke artistas: ${slugs.length} páginas`);
    for (let i = 0; i < slugs.length; i++) {
      try {
        const html = await fetchText(`${KAR4OKE}/pt-br/karaoke/${slugs[i]}`, 20000);
        stats.ok++;
        total += merge(parseKar4okePage(html, 'mais-cantadas'));
      } catch (e) {
        stats.fail++;
        if (i === 0) log(`sync: kar4oke artista falhou: ${e && e.message}`);
      }
      if ((i + 1) % 20 === 0) log(`sync: kar4oke artistas ${i + 1}/${slugs.length}`);
      await sleep(280);
    }
    log(`sync: kar4oke artistas concluídos: ${slugs.length}`);
  }

  if (!total) {
    log(
      'sync: kar4oke — 0 músicas reconhecidas (o HTML pode ter mudado; ' +
        'abra uma das listas no navegador para conferir)'
    );
  }
  log(`sync: kar4oke.com → ${total} novas`);
}

/**
 * Catálogo consolidado:
 *  1) listagens tvkaraoke (categorias do site)
 *  2) caraoke.com.br (listas atuais + estilos + acervo)
 *  3) kar4oke.com (listas por estilo + artistas mais cantados)
 *  4) video-sitemaps tvkaraoke (preenchem o resto)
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

  //3) kar4oke.com (listas + artistas) — depois do caroke e antes dos
  //    video-sitemaps: não disputa as categorias que eles já preenchem.
  try {
    await syncKar4oke(log, byId, stats);
  } catch (e) {
    log(`sync: kar4oke.com indisponível: ${e && e.message}`);
  }

  //4) video-sitemaps tvkaraoke (catálogo completo; arquivos grandes)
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
    source: 'tvkaraoke.com.br+caraoke.com.br+kar4oke.com',
    sources: ['tvkaraoke.com.br', 'caraoke.com.br', 'kar4oke.com'],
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
  parseKar4okePage,
  kar4okeArtistSlugs,
  sliceNovidades,
  sources: tvkSources,
  caraokeSources,
  CARAOKE_STYLES,
};
