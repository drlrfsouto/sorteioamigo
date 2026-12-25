'use strict';
/* Teste rápido do parser do catálogo: node test.js */

const { parsePage, parseVideoSitemap, parseCaraokePage, parseKar4okePage, kar4okeArtistSlugs, sliceNovidades } = require('./sync');
const { judge, runVerify, setHttpClient } = require('./verify');
const { EventEmitter } = require('events');

const htmlDouble = `
<div><span>03:11</span>
<a href="https://www.tvkaraoke.com.br/teste-musica_abc123def.html" title="Artista Teste Música legal">
<img src="https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg" alt="Artista Teste Música legal"></a></div>
<div><span>02:05</span>
<a href="/outra-coisa_xyz987654.html"><img src="https://img.youtube.com/vi/ZYXWVUTSRQP/mqdefault.jpg" alt="Segunda Música - 12345"></a></div>
`;

const htmlSingle = `
<div><span>04:44</span>
<a href='https://www.tvkaraoke.com.br/terceira_letra123.html' title='Terceira Com Aspas Simples'>
<img src='https://i.ytimg.com/vi/MNOPLKJIHGF/mqdefault.jpg' alt='Terceira Com Aspas Simples'></a></div>
`;

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
<url>
<loc>https://www.tvkaraoke.com.br/minha-musica_abc123def.html</loc>
<lastmod>2026-03-28T12:10:41-03:00</lastmod>
<video:video>
<video:thumbnail_loc>https://i.ytimg.com/vi/gtdgbFEtpNA/hqdefault.jpg</video:thumbnail_loc>
<video:title>Minha Música Bonita</video:title>
<video:description>Conheça TVKaraoke New Edition: Clique e Desfrute...</video:description>
<video:duration>172</video:duration>
<video:player_loc>https://www.youtube.com/embed/gtdgbFEtpNA</video:player_loc>
</video:video>
</url>
<url>
<loc>https://www.tvkaraoke.com.br/outra_fa123bc456.html</loc>
<video:video>
<video:thumbnail_loc>https://i.ytimg.com/vi/AbCdEfGhIjK/hqdefault.jpg</video:thumbnail_loc>
<video:title><![CDATA[Outra Com Acentuação Ä]]></video:title>
<video:duration>65</video:duration>
<video:player_loc>https://www.youtube.com/embed/AbCdEfGhIjK</video:player_loc>
</video:video>
</url>
</urlset>`;

const a = parsePage(htmlDouble, 'nacionais');
const b = parsePage(htmlSingle, 'top');
const c = parseVideoSitemap(sitemapXml);

console.log('duplas :', JSON.stringify(a));
console.log('simples:', JSON.stringify(b));

function fail(msg) {
  console.error('FALHA:', msg);
  process.exit(1);
}

if (a.length !== 2) fail(`esperava 2, veio ${a.length}`);
if (a[0].title !== 'Artista Teste Música legal' || a[0].videoId !== 'abcdefghijk') fail('item1: ' + JSON.stringify(a[0]));
if (a[1].title !== 'Segunda Música') fail('item2 título: ' + JSON.stringify(a[1]));
if (a[1].videoId !== 'ZYXWVUTSRQP') fail('item2 videoId: ' + a[1].videoId);
if (!a[1].url.startsWith('https://www.tvkaraoke.com.br/')) fail('item2 url relativa: ' + a[1].url);
if (a[1].duration !== '02:05') fail('item2 duração: ' + a[1].duration);
if (a[0].duration !== '03:11') fail('item1 duração: ' + a[0].duration);
if (b.length !== 1 || b[0].title !== 'Terceira Com Aspas Simples' || b[0].duration !== '04:44') fail('aspas simples: ' + JSON.stringify(b));

console.log('sitemap:', JSON.stringify(c));
if (c.length !== 2) fail(`sitemap: esperava2, veio ${c.length}`);
if (c[0].videoId !== 'gtdgbFEtpNA' || c[0].title !== 'Minha Música Bonita') fail('sitemap item1: ' + JSON.stringify(c[0]));
if (c[0].duration !== '02:52') fail('sitemap duração172s → ' + c[0].duration);
if (c[1].duration !== '01:05') fail('sitemap duração65s → ' + c[1].duration);
if (c[1].title !== 'Outra Com Acentuação Ä') fail('sitemap CDATA: ' + c[1].title);
if (c[0].category !== 'catalogo') fail('sitemap categoria: ' + c[0].category);

// ---- caraoke.com.br (HTML) ----
const caraokeHtml = `
<div class="card">
  <img src="https://i.ytimg.com/vi/tfhwXKd1W_o/mqdefault.jpg" alt="Evidências - Chitãozinho e Xororó (Karaokê Version)">
  <h3>Evidências - Chitãozinho e Xororó (Karaokê Version)</h3>
  <span>Singer! Karaokê</span>
</div>
<div class="card">
  <img src='https://i.ytimg.com/vi/oPEsF8Rj0w8/mqdefault.jpg' alt='Tempo Perdido - Legião Urbana (Karaokê Version)'>
  <h3>Tempo Perdido - Legião Urbana (Karaokê Version)</h3>
</div>
<div class="card">
  <img src="https://i.ytimg.com/vi/d_A5_bEHt5k/mqdefault.jpg" alt="P do Pecado - Karaokê">
</div>
`;

const caraokeMd = `
![VESTIDO DE SEDA - Teodoro & Sampaio (KARAOKÊ VERSION)](https://i.ytimg.com/vi/O3yD86tBcjk/mqdefault.jpg)
### VESTIDO DE SEDA - Teodoro & Sampaio (KARAOKÊ VERSION)
`;

const d = parseCaraokePage(caraokeHtml, 'sertanejo');
const e = parseCaraokePage(caraokeMd, 'mais-cantadas');
const nov = sliceNovidades(
  '<div> topo </div><h2>Novidades</h2><img src="https://i.ytimg.com/vi/nYVgPrnzizA/mqdefault.jpg" alt="Vinculo Nenhum - Mc Davi (Karaokê Version)">'
);
const f = parseCaraokePage(nov, 'novidades');

console.log('caraoke html:', JSON.stringify(d));
console.log('caraoke md  :', JSON.stringify(e));
console.log('novidades   :', JSON.stringify(f));

if (d.length !== 3) fail(`caraoke html: esperava3, veio ${d.length}`);
if (d[0].videoId !== 'tfhwXKd1W_o' || !d[0].title.includes('Evidências')) fail('caraoke item1: ' + JSON.stringify(d[0]));
if (d[0].category !== 'sertanejo') fail('caraoke categoria: ' + d[0].category);
if (!d[0].url.includes('youtube.com/watch?v=tfhwXKd1W_o')) fail('caraoke url: ' + d[0].url);
if (d[2].title !== 'P do Pecado - Karaokê') fail('caraoke alt-only: ' + JSON.stringify(d[2]));
if (e.length !== 1 || e[0].videoId !== 'O3yD86tBcjk') fail('caraoke md: ' + JSON.stringify(e));
if (e[0].category !== 'mais-cantadas') fail('caraoke md categoria: ' + e[0].category);
if (f.length !== 1 || f[0].videoId !== 'nYVgPrnzizA' || f[0].category !== 'novidades') {
  fail('novidades: ' + JSON.stringify(f));
}


// ---------------------------------------------------------------- kar4oke.com

const k4Html = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"ItemList","name":"Sertanejo mais cantado","itemListElement":[{"position":1,"url":"https://kar4oke.com/pt-br/karaoke/simone-mendes/erro-gostoso","name":"Erro Gostoso – Simone Mendes"},{"position":2,"url":"https://kar4oke.com/pt-br/karaoke/chitaozinho-xororo/evidencias-com-solos-de-guitarra","name":"Evidências (com Solos De Guitarra) – Chitãozinho &amp; Xororó"}]}]}</script>
<ul>
<li><a href="https://kar4oke.com/pt-br/karaoke/simone-mendes/erro-gostoso"><img src="https://i.ytimg.com/vi/Mr1MinMxUec/mqdefault.jpg" alt="" loading="lazy"><span>Erro Gostoso</span><span>Simone Mendes</span><span>17 versões</span></a></li>
<li><a href="/pt-br/karaoke/chitaozinho-xororo/evidencias-com-solos-de-guitarra"><img src="https://i.ytimg.com/vi/CeVLAktQAPA/mqdefault.jpg" alt=""><span>Evidências (com Solos De Guitarra)</span><span>Chitãozinho &amp; Xororó</span><span>23 versões</span></a></li>
<li><a href="/pt-br/karaoke/legiao-urbana">Legião Urbana</a></li>
</ul>`;
const k4a = parseKar4okePage(k4Html, 'sertanejo');
if (k4a.length !== 2) fail(`kar4oke: esperava 2 (âncora sem img não conta), veio ${k4a.length}`);
if (k4a[0].videoId !== 'Mr1MinMxUec') fail(`kar4oke: videoId ${k4a[0].videoId}`);
if (k4a[0].title !== 'Erro Gostoso – Simone Mendes') fail(`kar4oke: título JSON-LD "${k4a[0].title}"`);
if (k4a[0].category !== 'sertanejo' || k4a[0].duration !== '') fail('kar4oke: category/duration');
if (!k4a[0].url.startsWith('https://kar4oke.com/pt-br/karaoke/simone-mendes/erro-gostoso')) fail(`kar4oke: url ${k4a[0].url}`);
if (k4a[1].title !== 'Evidências (com Solos De Guitarra) – Chitãozinho & Xororó') fail(`kar4oke: decodeEntities no JSON-LD "${k4a[1].title}"`);
if (!k4a[1].url.startsWith('https://kar4oke.com/')) fail(`kar4oke: url relativa não absoluta: ${k4a[1].url}`);

const k4Html2 = `<div>
<a href='https://kar4oke.com/pt-br/karaoke/xuxa/lua-de-cristal'><img src='https://i.ytimg.com/vi/ZHGOR0yn_jI/mqdefault.jpg' alt=''><span>Lua De Cristal</span><span>Xuxa</span><span>2 versões</span></a>
<a href="/pt-br/karaoke/balao-magico/superfantastico"><img src="https://i.ytimg.com/vi/9Bho-k7PGq0/mqdefault.jpg" alt="">SuperfantásticoBalao Magico2 versões</a>
</div>`;
const k4b = parseKar4okePage(k4Html2, 'infantil');
if (k4b.length !== 2) fail(`kar4oke s/ JSON-LD: esperava 2, veio ${k4b.length}`);
if (k4b[0].title !== 'Lua De Cristal Xuxa') fail(`kar4oke texto do link "${k4b[0].title}"`);
if (k4b[1].title !== 'Superfantástico Balao Magico') fail(`kar4oke desgruda maiúsculas "${k4b[1].title}"`);
if (k4b[1].videoId !== '9Bho-k7PGq0' || k4b[1].category !== 'infantil') fail('kar4oke: vídeo/categoria');

const k4Md = `- [![](https://i.ytimg.com/vi/3qz9hY3aW7g/mqdefault.jpg)BorboletasAvioes Do Forro3 versões](https://kar4oke.com/pt-br/karaoke/avioes-do-forro/borboletas)`;
const k4c = parseKar4okePage(k4Md, 'forro');
if (k4c.length !== 1) fail(`kar4oke markdown: esperava 1, veio ${k4c.length}`);
if (k4c[0].title !== 'Borboletas Avioes Do Forro') fail(`kar4oke markdown título "${k4c[0].title}"`);
if (k4c[0].url !== 'https://kar4oke.com/pt-br/karaoke/avioes-do-forro/borboletas') fail(`kar4oke markdown url ${k4c[0].url}`);

const k4Enc = `<a href="/pt-br/karaoke/ana-castela/solteiro-forcado"><img src="/_next/image?url=https%3A%2F%2Fi.ytimg.com%2Fvi%2FkQ2ZtX0aP4A%2Fmqdefault.jpg&w=96&q=75" alt=""><span>Solteiro Forçado</span><span>Ana Castela</span><span>4 versões</span></a>`;
const k4d = parseKar4okePage(k4Enc, 'sertanejo');
if (k4d.length !== 1 || k4d[0].videoId !== 'kQ2ZtX0aP4A') fail(`kar4oke url-encoded: ${JSON.stringify(k4d)}`);
if (k4d[0].title !== 'Solteiro Forçado Ana Castela') fail(`kar4oke url-encoded título "${k4d[0].title}"`);

const k4Slugs = kar4okeArtistSlugs(k4Html);
if (!k4Slugs.includes('legiao-urbana')) fail(`kar4oke artistas: ${JSON.stringify(k4Slugs)}`);


// ---------------------------------------------------- verificação (karaokê?)

if (judge('CHITÃOZINHO E XORORO - EVIDÊNCIAS ( KARAOKÊ )', 'Karaokê Club') !== 'ok')
  fail('verify: título com karaokê deveria ser ok');
if (judge('SANDY E JR - A LENDA', 'TVKaraokeBox') !== 'ok')
  fail('verify: canal com karaokê (sem título) deveria ser ok');
if (judge('Conde Do Forró Romance Desapegado', 'TV Karaoke') !== 'ok')
  fail('verify: canal "TV Karaoke" deveria ser ok');
if (judge('Evidências - Clipe Oficial', 'Chitãozinho & Xororó') !== 'bad')
  fail('verify: clipe oficial deveria ser bad');
if (judge('Evidências (Official Music Video)', 'ChitaozinhoVEVO') !== 'bad')
  fail('verify: VEVO/official deveria ser bad');
if (judge('Evidências (Ao Vivo)', 'Chitãozinho & Xororó') !== 'bad')
  fail('verify: ao vivo deveria ser bad');
if (judge('Traficante do Amor (Ao Vivo)', 'Wanderley Andrade - Topic') !== 'bad')
  fail('verify: canal "- Topic" deveria ser bad');
if (judge('Complicada', 'Banda Quero Mais - Topic') !== 'bad')
  fail('verify: canal "- Topic" (sem pista no título) deveria ser bad');
if (judge('SÃO AMORES 2', 'Banda Quero Mais Oficial') !== 'bad')
  fail('verify: canal "Oficial" deveria ser bad');
if (judge('Zap Zum (Official Live Performance)', 'Pabllo Vittar') !== 'bad')
  fail('verify: official live performance deveria ser bad');
if (judge('Tal Música', 'Karaokê Brasil Oficial') !== 'ok')
  fail('verify: canal de karaokê com "Oficial" deve continuar ok');
if (judge('Banda Calypso no Hangar - Dançando Calypso', 'Aleef Cardoso') !== 'unknown')
  fail('verify: show gravado sem pista fica unknown (blocklist resolve)');
if (judge('Evidências', 'Chitãozinho & Xororó') !== 'unknown')
  fail('verify: sem pista deveria ser unknown');
if (judge('Karaokê ao vivo na festa', 'Canal X') !== 'ok')
  fail('verify: karaokê ao vivo continua valendo (good vence bad)');

// cliente HTTP falso: 1 karaokê, 1 clipe, 1 vídeo removido
const fakeReq = () => {
  const req = new EventEmitter();
  req.setTimeout = () => {};
  req.destroy = () => {};
  return req;
};
setHttpClient((url, cb) => {
  const id = /v=([A-Za-z0-9_-]{11})/.exec(decodeURIComponent(url))[1];
  const req = fakeReq();
  process.nextTick(() => {
    const payloads = {
      AAAAAAAAAAA: { title: 'Clipe Oficial', author_name: 'Artista' },
      BBBBBBBBBBB: { title: 'Tal Música (Karaokê)', author_name: 'Canal X' },
    };
    if (!payloads[id]) {
      const res = new EventEmitter();
      res.statusCode = 404;
      res.setEncoding = () => {};
      cb(res);
      process.nextTick(() => res.emit('end'));
      return;
    }
    const res = new EventEmitter();
    res.statusCode = 200;
    res.setEncoding = () => {};
    cb(res);
    process.nextTick(() => {
      res.emit('data', JSON.stringify(payloads[id]));
      res.emit('end');
    });
  });
  return req;
});

(async () => {
  const cache = { CCCCCCCCCCC: { v: 'ok', t: 'já verificado', a: 'x' } };
  const songs = [
    { videoId: 'AAAAAAAAAAA', title: 'Clipe', category: 'top' },
    { videoId: 'BBBBBBBBBBB', title: 'Karaokê', category: 'top' },
    { videoId: 'DDDDDDDDDDD', title: 'Removida', category: 'top' },
    { videoId: 'CCCCCCCCCCC', title: 'Já verificado', category: 'top' },
  ];
  const r = await runVerify(songs, { cache, concurrency: 2, pause: 0 });
  if (r.checked !== 3 || r.skipped !== 1) fail(`verify runVerify: ${JSON.stringify(r)}`);
  if (cache.AAAAAAAAAAA.v !== 'bad') fail('verify: clipe não marcado como bad');
  if (cache.BBBBBBBBBBB.v !== 'ok') fail('verify: karaokê não marcado como ok');
  if (cache.DDDDDDDDDDD.v !== 'gone') fail('verify: 404 deveria virar gone');

  console.log('✅ verify OK');
})().catch((e) => fail('verify async: ' + (e && e.message)));

console.log('✅ parser OK (tvkaraoke + caraoke + kar4oke) · verify OK (judge + runVerify com HTTP falso)');
