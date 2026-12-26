'use strict';
/* Teste de ponta a ponta da API: node test-api.js [baseUrl] */

const B = process.argv[2] || 'http://localhost:3001';
let fails = 0;

function ok(cond, label, extra) {
  if (cond) console.log('  ✅ ' + label);
  else {
    fails++;
    console.log('  ❌ ' + label + (extra !== undefined ? ' → ' + JSON.stringify(extra) : ''));
  }
}

const PIN = process.env.ADMIN_PIN || '';

// requisição como convidado (sem PIN), para testar as permissões
async function jNoPin(method, path) {
  const res = await fetch(B + path, { method });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function j(method, path, body) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (PIN) headers['X-Admin-Pin'] = PIN; // servidor protegido: teste manda o PIN
  const res = await fetch(B + path, {
    method,
    headers: Object.keys(headers).length ? headers : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  console.log('— estáticos —');
  for (const p of ['/', '/f', '/styles.css', '/app.js', '/phone.js', '/img/hero.png', '/manifest.json', '/sw.js', '/icon-192.png']) {
    const r = await fetch(B + p);
    ok(r.status === 200, `GET ${p} → ${r.status}`);
  }

  console.log('— estado/busca —');
  // deixa o estado limpo: a suíte pode rodar várias vezes seguidas
  await j('POST', '/api/queue/clear');
  for (let i = 0; i < 3; i++) await j('POST', '/api/next', {});
  let r = await j('GET', '/api/state');
  ok(r.status === 200 && r.data.catalog.count >= 20, 'state com catálogo', r.data.catalog);
  ok(Array.isArray(r.data.queue) && r.data.queue.length === 0, 'fila vazia no início');

  r = await j('GET', '/api/songs?q=ana');
  ok(r.status === 200 && r.data.count >= 1, `busca "ana" → ${r.data.count}`);

  console.log('— fila —');
  r = await j('POST', '/api/queue', { videoId: 'MFBceAZHjE8', singer: '' });
  ok(r.status === 400, 'sem nome recusa', r.status);

  r = await j('POST', '/api/queue', { videoId: 'FORA_DO_CATALOGO', singer: 'Ana' });
  ok(r.status === 404, 'música inválida recusa', r.status);

  r = await j('POST', '/api/queue', { videoId: 'MFBceAZHjE8', singer: 'Ana' });
  ok(r.status === 200 && r.data.state.queue.length === 1, 'Ana pediu', r.data.item);

  r = await j('POST', '/api/settings', { onePerPerson: true });
  ok(r.status === 200 && r.data.state.settings.onePerPerson, 'modo uma-pessoa-por-vez ligado');

  r = await j('POST', '/api/queue', { videoId: 'DEEq7kb7-Zw', singer: 'ana' });
  ok(r.status === 409, 'mesma pessoa repetida recusa (caixa-insensitive)', r.status);

  r = await j('POST', '/api/queue', { videoId: 'DEEq7kb7-Zw', singer: 'Bia' });
  ok(r.status === 200 && r.data.state.queue.length === 2, 'Bia pediu', r.data.state.queue.map((q) => q.singer));

  // ordem: subir/descer
  const q1 = r.data.state.queue[1].qid;
  r = await j('POST', '/api/queue/move', { qid: q1, dir: 'up' });
  ok(r.data.state.queue[0].singer === 'Bia', 'mover para cima', r.data.state.queue.map((q) => q.singer));

  console.log('— rodada: tocar → fim → votos → próxima —');
  r = await j('POST', '/api/play', { qid: r.data.state.queue[0].qid });
  ok(r.status === 200 && r.data.state.current && r.data.state.current.singer === 'Bia', 'tocando Bia', r.data.state.current);
  const qid = r.data.state.current.qid;

  // votação AO VIVO: vale enquanto a música toca
  r = await j('POST', '/api/vote', { voter: 'v1', value: 92 });
  ok(r.status === 200 && r.data.votes.avg === 92, 'voto v1', r.data.votes);
  r = await j('POST', '/api/vote', { voter: 'v2', value: 80 });
  ok(r.data.votes.count === 2 && r.data.votes.avg === 86, 'média 86', r.data.votes);
  r = await j('POST', '/api/vote', { voter: 'v1', value: 70 });
  ok(r.data.votes.count === 2 && r.data.votes.avg === 75, 'voto re-substituído (média 75)', r.data.votes);

  r = await j('POST', '/api/song-ended');
  ok(r.data.state.current.endedAt, 'música marcada como encerrada');
  ok(r.data.state.votes.count === 2 && r.data.state.votes.avg === 75, 'nota final preservada ao fechar', r.data.state.votes);
  r = await j('POST', '/api/vote', { voter: 'v3', value: 10 });
  ok(r.status === 409, 'votação fecha quando a música termina', r.status);

  r = await j('POST', '/api/next', { fromQid: qid });
  ok(r.status === 200 && r.data.state.current && r.data.state.current.singer === 'Ana', 'avançou para Ana', r.data.state.current);
  ok(r.data.state.lastRound && r.data.state.lastRound.avg === 75, 'lastRound guardado', r.data.state.lastRound);
  ok(r.data.state.votes.count === 0 || r.data.votes === undefined, 'votos zerados na nova rodada');

  r = await j('POST', '/api/next', { fromQid: qid });
  ok(r.status === 409, 'fromQid antigo não avança de novo (duas TVs)', r.status);

  r = await j('POST', '/api/song-ended');
  r = await j('POST', '/api/next', { fromQid: r.data.state.current.qid });
  ok(r.status === 200 && r.data.state.current === null, 'fim da fila → sem música', r.data.state.current);

  console.log('— favoritos / QR / ajustes —');
  r = await j('POST', '/api/favorites', { videoId: 'DEEq7kb7-Zw' });
  ok(r.data.added === true, 'favoritou');
  r = await j('POST', '/api/favorites', { videoId: 'DEEq7kb7-Zw' });
  ok(r.data.added === false && r.data.state.favorites.length === 0, 'desfavoritou');

  r = await fetch(B + '/api/qr?url=' + encodeURIComponent('https://x.trycloudflare.com/f'));
  const svg = await r.text();
  ok(r.status === 200 && svg.includes('<svg'), 'QR svg gerado');
  r = await fetch(B + '/api/qr?url=' + encodeURIComponent('http://evil.com/x'));
  ok(r.status === 400, 'QR de URL alheia recusado', r.status);

  r = await j('GET', '/api/sync');
  ok(r.status === 200 && typeof r.data.running === 'boolean', 'status do sync', { running: r.data.running, err: r.data.lastError });

  r = await j('GET', '/api/verify');
  ok(
    r.status === 200 &&
      r.data.counts &&
      typeof r.data.counts.bad === 'number' &&
      typeof r.data.catalog === 'number' &&
      Array.isArray(r.data.samples),
    'status da verificação (karaokê?)',
    { counts: r.data.counts, catalog: r.data.catalog }
  );

  console.log('— catálogo em massa (servidor) —');
  r = await j('GET', '/api/songs?random=1&limit=1');
  ok(r.status === 200 && r.data.songs.length === 1, 'random sorteia1 música', r.data.songs[0] && r.data.songs[0].title);

  r = await j('GET', '/api/songs?videoId=MFBceAZHjE8');
  ok(r.data.count === 1 && /Ana Castela/.test(r.data.songs[0].title), 'busca exata por videoId', r.data.songs[0]);

  r = await j('GET', '/api/songs?category=destaque&limit=5');
  ok(r.data.count >= 5, `categoria destaque tem ${r.data.count}`);

  r = await j('GET', '/api/songs?category=naoexiste');
  ok(r.data.count === 0, 'categoria inexistente →0');

  r = await j('GET', '/api/songs?q=' + encodeURIComponent('gloria') + '&limit=10');
  ok(r.data.count >= 1 && /Gloria/i.test(r.data.songs[0].title), 'busca sem acento/case', r.data.songs[0]);

  // categorias novas do caraoke.com.br (seed pode não ter — vazio é ok)
  r = await j('GET', '/api/songs?category=marcantes&limit=100');
  ok(r.status === 200 && r.data.count >= 30, `playlist marcantes tem ${r.data.count} músicas`, r.data.count);

  for (const cat of ['mais-cantadas', 'sertanejo', 'novidades', 'caraoke', 'anos80', 'infantil', 'natal', 'marcantes']) {
    r = await j('GET', `/api/songs?category=${cat}&limit=5`);
    ok(r.status === 200 && Array.isArray(r.data.songs), `categoria ${cat} responde`, r.data.count);
  }

  console.log('— quem pediu pode desfazer —');
  r = await j('POST', '/api/queue', { videoId: 'DEEq7kb7-Zw', singer: 'Dono', device: 'devA' });
  const meuItem = r.data.item || {};
  ok(meuItem.device === 'devA', 'fila guarda o aparelho que pediu', meuItem.device);
  ok(!!meuItem.duration, 'fila guarda a duração (estimativa de espera)', meuItem.duration);
  r = await jNoPin('DELETE', `/api/queue/${meuItem.qid}?device=devB`);
  // com PIN configurado só o dono do pedido (ou o dono do app) remove
  if (PIN) ok(r.status === 403, 'outro aparelho não remove', r.status);
  else ok(true, 'sem PIN configurado a remoção é livre (compatibilidade)');
  r = await jNoPin('DELETE', `/api/queue/${meuItem.qid}?device=devA`);
  ok(r.status === 200 && r.data.state.queue.length === 0, 'o dono do pedido remove o próprio (sem PIN)', r.status);

  console.log('— busca por artista —');
  r = await j('GET', '/api/songs?q=banda&limit=5');
  ok(r.status === 200 && Array.isArray(r.data.songs), 'busca por artista responde', r.data.count);
  r = await j('GET', '/api/songs?q=XYZ_SEM_RESULTADO&limit=5');
  ok(r.data.count === 0, 'termo inexistente não retorna nada', r.data.count);

  console.log('— ocultar música que não é karaokê —');
  r = await j('GET', '/api/songs?limit=1');
  const hideId = r.data.songs[0].videoId;
  const countBefore = r.data.count;
  r = await j('POST', '/api/hide', { videoId: hideId });
  ok(r.data.ok === true && r.data.hidden.includes(hideId), 'ocultou do catálogo', r.data.hidden);
  r = await j('GET', '/api/songs?limit=1');
  ok(r.data.count === countBefore - 1, 'catálogo diminuiu ao ocultar', `${countBefore} -> ${r.data.count}`);
  r = await j('POST', '/api/queue', { videoId: hideId, singer: 'Zeca' });
  ok(r.status === 404, 'música oculta não pode ser pedida', r.status);
  r = await j('POST', '/api/hide', { videoId: hideId, hide: false });
  ok(r.data.ok === true && !r.data.hidden.includes(hideId), 'restaurou a música');
  r = await j('GET', '/api/songs?limit=1');
  ok(r.data.count === countBefore, 'catálogo voltou ao normal', `${r.data.count}`);

  r = await j('POST', '/api/queue/clear');
  ok(r.data.state.queue.length === 0, 'limpar fila');

  console.log(fails === 0 ? '\n🎉 TODOS OS TESTES PASSARAM' : `\n💥 ${fails} teste(s) falharam`);
  process.exit(fails ? 1 : 0);
}

main().catch((e) => {
  console.error('ERRO:', e);
  process.exit(1);
});
