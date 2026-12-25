'use strict';
/* Teste rápido do parser do catálogo: node test.js */

const { parsePage, parseVideoSitemap, parseCaraokePage, sliceNovidades } = require('./sync');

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

console.log('✅ parser OK (tvkaraoke listagem/sitemap + caraoke.com.br HTML/markdown/novidades)');
