'use strict';

/**
 * Verificação "isto é karaokê?"
 *
 * Consulta o oEmbed público do YouTube (sem chave de API) e olha o TÍTULO e o
 * CANAL do vídeo. Muitos canais de karaokê não escrevem "karaokê" no título
 * (ex.: "TVKaraokeBox"), por isso o canal sempre entra na conta.
 *
 * Veredictos:
 *   ok      → tem termo de karaokê no título ou no canal  → fica
 *   bad     → parece clipe/vídeo cantado/oficial           → sai
 *   unknown → não deu para concluir                        → fica (conservador)
 *   gone    → vídeo removido/privado (404)                 → sai
 */

const GOOD_RE =
  /karaok|karafun|\bok[eê]\b|playback|instrumental|sem\s*voz|sem\s*vocal|backing\s*track|minus\s*one|sing\s*along|pista\s*de\s*karaok/i;

const BAD_RE =
  /clipe\s*oficial|v[ií]deo\s*oficial|official\s*(music\s*)?(video|live|audio)|lyric\s*video|visuali[sz]er|\bvevo\b|[aá]udio\s*oficial|\bao\s*vivo\b|\blive\s*(at|in|session)\b|\bshow\s*completo\b|\bdvd\s*completo\b/i;

/**
 * Canais que entregam gravação pronta, nunca karaokê. "- Topic" são as faixas
 * oficiais das gravadoras no YouTube Music; "Oficial" é o canal do artista/
 * produtora (mas "Karaokê ... Oficial" continua valendo, porque o teste de
 * karaokê vem antes).
 */
const BAD_AUTHOR_RE = /-\s*topic\b|\boficial\b|canal\s+das\s+marcantes|atra[çc][ãa]o\s+divulga/i;

/** Decide o que fazer com um vídeo a partir do título e do canal do YouTube. */
function judge(title, author) {
  const t = String(title || '');
  const a = String(author || '');
  if (GOOD_RE.test(`${t} ${a}`)) return 'ok';
  if (BAD_RE.test(t) || BAD_AUTHOR_RE.test(a)) return 'bad';
  return 'unknown';
}

/** Metadados públicos de um vídeo (título + canal), via oEmbed. */
function oembed(videoId, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const target = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const req = httpsGet(target, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        if (res.statusCode === 404) return reject(Object.assign(new Error('404'), { code: 404 }));
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try {
          const j = JSON.parse(data);
          resolve({ title: j.title || '', author: j.author_name || '' });
        } catch (e) {
          reject(e);
        }
      });
    });
    req.setTimeout(timeout, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

let httpsGet = (url, cb) =>
  require('https').get(url, { headers: { 'user-agent': 'karaoke-familia/1.0' } }, cb);

/** Troca o cliente HTTP (usado nos testes, sem tocar na rede). */
function setHttpClient(fn) {
  httpsGet = fn;
}

/**
 * Verifica uma lista de músicas em paralelo, guardando o resultado em `cache`
 * (objeto videoId → {v, t, a}). Músicas já verificadas são puladas.
 *
 * @returns {Promise<{checked:number, skipped:number}>}
 */
async function runVerify(songs, opts = {}) {
  const {
    cache = {},
    concurrency = 4,
    limit = Infinity,
    pause = 120,
    log = () => {},
    onResult = null,
  } = opts;

  const queue = (songs || []).filter((s) => s && s.videoId && !cache[s.videoId]).slice(0, limit);
  const skipped = (songs || []).length - queue.length;
  if (!queue.length) return { checked: 0, skipped };

  let next = 0;
  let checked = 0;
  const size = Math.max(1, Math.min(concurrency, queue.length));

  const worker = async () => {
    while (next < queue.length) {
      const song = queue[next++];
      try {
        const meta = await oembed(song.videoId);
        cache[song.videoId] = {
          v: judge(meta.title, meta.author),
          t: meta.title,
          a: meta.author,
        };
      } catch (e) {
        if (e && e.code === 404) cache[song.videoId] = { v: 'gone' };
        else cache[song.videoId] = { v: 'unknown', err: String((e && e.message) || e) };
      }
      checked++;
      if (onResult) onResult(song, cache[song.videoId]);
      if (checked % 100 === 0) log(`verify: ${checked}/${queue.length}`);
      if (pause) await new Promise((r) => setTimeout(r, pause));
    }
  };

  await Promise.all(Array.from({ length: size }, worker));
  return { checked, skipped };
}

module.exports = { judge, oembed, runVerify, setHttpClient, GOOD_RE, BAD_RE, BAD_AUTHOR_RE };
