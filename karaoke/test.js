'use strict';
/* Teste rápido do parser do catálogo: node test.js */

const { parsePage } = require('./sync');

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

const a = parsePage(htmlDouble, 'nacionais');
const b = parsePage(htmlSingle, 'top');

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

console.log('✅ parser OK (aspas duplas, simples, relativo, duração, limpeza de código)');
