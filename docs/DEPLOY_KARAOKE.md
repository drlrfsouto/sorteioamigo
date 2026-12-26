# 🎤 Como colocar o Karaokê no ar (ZimaOS)

O karaokê é um **app separado do sorteio** — mesmo repositório, containers
próprios. **Instalar o karaokê NÃO mexe no sorteio** (nada é reiniciado,
os links do amigo secreto continuam valendo).

```
Celular da família → QR code → endereço do túnel do karaokê → ZimaOS
```

## Passo 0 — pré-requisito

O sorteio já está instalado e rodando (guia `DEPLOY_ZIMAOS.md`)? Ótimo.

> ⚠️ **Imagem velha em cache**: o karaokê usa a **mesma tag** de imagem do
> sorteio (`ghcr.io/drlrfsouto/sorteioamigo:latest`). Se o seu ZimaOS
> baixou essa tag **antes do karaokê existir**, o Docker não baixa de novo
> sozinho e o container falha com
> `Cannot find module '/app/karaoke/server.js'`.
>
> **Correção:** `docker pull ghcr.io/drlrfsouto/sorteioamigo:latest` e
> recrie o container do app `karaoke` (o compose novo tem
> `pull_policy: always`, então passa a baixar a imagem atualizada a cada
> start). **Não atualize o sorteio por causa disso** — siga a regra de não
> mexer no sorteio até o evento.

## Passo 1 — importar o compose do karaokê

1. Copie o conteúdo de
   [`docker-compose.karaoke.yml`](https://raw.githubusercontent.com/drlrfsouto/sorteioamigo/arena/1d82748e-sorteioamigo/docker-compose.karaoke.yml)
2. No ZimaOS: **+ → Install a customized app → Import → Docker Compose**
3. Cole, **Submit**.
4. Na tela de configuração, aponte o volume **`karaoke_data`** para uma
   pasta, ex.: `AppData/karaoke/data`.
5. **Install**.

## Passo 2 — pegar o endereço público

1. Abra o container **`karaoke-tunnel`** → **Logs**.
2. Procure a caixinha com o endereço:
   `https://palavras.trycloudflare.com`
3. **Guarde esse endereço** — é o site do karaokê (o QR code da festa).

## Passo 3 — testar

1. Com o celular nos **dados móveis**, abra o endereço do túnel.
2. Na TV/notebook, abra o mesmo endereço (o QR aparece no botão
   **📱 Fila no celular**).
3. Escaneie o QR: a página **/f** abre no celular de todo mundo —
   sem instalar nada.

## Como funciona a noite

| Onde | O que fazer |
|---|---|
| **TV** (navegador, tela grande) | Escolha músicas, gerencie a fila, tela cheia |

### Ocultar música que não é karaokê

Nos cartões (TV e celular) há um botão **⋮** com a opção
**"Não é karaokê — ocultar do catálogo"**. A música sai do catálogo para todo
mundo e fica registrada em `karaoke/data/hidden.json` (dentro do volume
`karaoke_data`, sobrevive a deploy).

- Para ver a lista: `curl -s http://localhost:3001/api/hide`
- Para desfazer: `curl -s -X POST http://localhost:3001/api/hide -H 'Content-Type: application/json' -d '{"videoId":"ID","hide":false}'`

| **Celular de cada convidado** | QR → busca → **Pedir** → vê a fila → **vota ao vivo** durante a música (a votação fecha no fim e a nota vai para o telão) |
| **Quem organiza** | Pode usar a TV; ninguém vê “segredo” aqui — é karaokê 😄 |

Recursos: busca, favoritos (❤), fila com “quem canta”, ordenar/remover,
**uma música por pessoa** (opcional), 🎲 **Me surpreenda**, nota da plateia
com animação e confete, atalhos de teclado
(`Espaço`, `N`, `F`, `A`, `Q`, `R`, `S`).

## Linhas curadas (playlists)

Duas formas de trazer repertório escolhido à mão, ambas versionadas no repo:

- `karaoke/paraense.json` → linha **🇧🇷 Bregas do Pará** (categoria `paraense`)
- `karaoke/playlists.json` → uma linha por playlist (categoria própria). Já vem
  com **🔥 Marcantes** (`category: "marcantes"`, 39 karaokês da playlist
  "Karaokê melody marcantes").

Para acrescentar outra playlist: copie o bloco, troque `id`/`name`/`category`,
liste `{ videoId, title }` e inclua a linha em `CAT_ROWS` (`karaoke/public/app.js`).
A curadoria vence as fontes e não é sobrescrita pelo sync.

## Só karaokê (verificação dos vídeos)

As fontes às vezes entregam **vídeo cantado** (clipe, ao vivo, VEVO) em vez de
karaokê. O app confere cada vídeo pelo *oEmbed* público do YouTube (título +
canal, sem chave de API) e classifica:

| veredicto | regra | destino |
|-----------|-------|---------|
| `ok` | título ou canal tem karaokê/playback/instrumental/sem voz… | fica |
| `bad` | clipe/oficial/VEVO/ao vivo, **canal `- Topic`** (faixa de gravadora) ou canal "Oficial" | **sai** |
| `gone` | vídeo removido/privado (404 no YouTube) | **sai** |
| `unknown` | nada indica nem um nem outro (ex.: show gravado) | fica — resolva pela blocklist |

Os veredictos ficam em `karaoke/data/verify.json` (cache: cada vídeo é
conferido uma vez). Depois de cada sync o app confere sozinho os vídeos novos.

```bash
# conferir o catálogo inteiro (roda em background; ~15 min para 26 mil)
curl -X POST http://localhost:3001/api/verify

# progresso / quantos saíram / amostra dos removidos
curl -s http://localhost:3001/api/verify
```

**Correção pontual:** se um vídeo específico passou pela peneira, coloque o ID
em `karaoke/blocklist.json` → `videoIds` e publique. O boot e o sync filtram.

## Catálogo

- No primeiro boot, o servidor tenta **sincronizar com tvkaraoke.com.br,
  caraoke.com.br e kar4oke.com** (listas, estilos e artistas). Isso roda **no seu ZimaOS**, de madrugada
  e a cada 12h.
- Se a sincronização falhar, o app usa o **catálogo local** (amostra) — e o
  rodapé avisa.
- Botão/endpoint manual: `POST /api/sync` (ou reinicie o container).
- Guardamos apenas **título, link e ID do YouTube** — os vídeos tocam pelo
  embed oficial do YouTube.

## PIN do dono (protege a festa)

Sem isso, qualquer convidado com o link do `/f` podia limpar a fila ou ocultar
músicas. Basta definir a variável **`ADMIN_PIN`** no container:

```bash
sudo docker run -d --name karaoke-app \
  --network custom__l0hi9p1o_karaoke --network-alias app \
  -e PORT=3001 -e ADMIN_PIN=1234 \
  -v karaoke_data:/app/karaoke/data -p 3001:3001 \
  ghcr.io/drlrfsouto/sorteioamigo:latest node karaoke/server.js
```

- O **público pede música normalmente** (não precisa de PIN).
- Ações de dono (próxima, encerrar, limpar fila, ocultar música, sincronizar)
  pedem o PIN **uma vez** — a TV e o seu celular guardam e não pedem de novo.
- Trocar o PIN: recrie o container com outro valor (e limpe o PIN salvo no
  navegador, se quiser que peça de novo).
- Sem `ADMIN_PIN`, tudo funciona liberado (compatível com quem já usava).

## Celular: app na tela inicial (PWA)

O `/f` agora é instalável: no Chrome do Android use **⋮ → Adicionar à tela
inicial**; no iPhone, **Compartilhar → Adicionar à Tela de Início**. Abre em
tela cheia, com ícone de microfone.

## Backup (2 minutos, 1x por mês)

```bash
sudo docker run --rm -v karaoke_data:/d -v "$PWD":/b alpine tar czf /b/karaoke-$(date +%F).tgz -C /d .
```

Guardar o arquivo `karaoke-AAAA-MM-DD.tgz` fora do ZimaOS (Drive, pendrive).
Para restaurar: mesmo comando com `tar xzf` no lugar de `tar czf`.

## Endereço fixo (ATIVO — Tailscale Funnel)

O karaokê está publicado em **https://zimaos.tail2443a2.ts.net** (não muda mais).

- QR pronto para imprimir: `docs/qr/placa.html` (A4) · `qr-karaoke.svg` · `qr-karaoke.png`
- Conferir: `sudo docker exec tailscale tailscale funnel status`
- Refazer depois de um reboot: o `--bg` já persiste; se precisar, repita
  `sudo docker exec tailscale tailscale funnel --bg 3001`

## Alternativa: Cloudflare Tunnel (se um dia mudar de túnel)

O `trycloudflare` muda de endereço a cada reinício do túnel — e aí todo QR já
espalhado morre. Com um **túnel nomeado** (grátis) o endereço é sempre o mesmo,
ex.: `karaoke.suacasa.com`. Guia completo: `docs/DOMINIO_FIXO.md`.

## Regras de ouro (igual ao sorteio)

1. **Não reinicie o túnel do karaokê depois de espalhar o QR** — o endereço
   muda e o QR antigo para de abrir.
2. Se mudar: pegue o endereço novo nos logs e **gere um QR novo** (a fila e
   os favoritos continuam lá — tudo salvo no volume `karaoke_data`).
3. Acessando por IP local, o site mostra um **aviso vermelho** — use sempre
   o endereço do túnel para a festa.

## Depois da festa

```bash
docker compose -p karaoke down -v
```

Ou pare/apague o app `karaoke` pela interface do ZimaOS. (O sorteio não é
afetado.)

## Alternativa: terminal

```bash
cd sorteioamigo
docker compose -f docker-compose.karaoke.yml up -d
docker logs -f karaoke-tunnel   # procure o endereço trycloudflare
```
