# 🎄 Sorteio Amigo Secreto

Site para organizar o amigo secreto da família no Natal — **sem que ninguém
(incluindo quem organiza) veja o resultado dos outros participantes**.

## Como funciona

1. **Crie o sorteio** em `/`: título, valor do presente (opcional), seu nome
   (você participa) e a lista de participantes. Opcionalmente marque
   restrições (ex.: casais que não podem se sortear).
2. **Sorteie**: o servidor monta a atribuição (ninguém si mesmo, respeitando
   as restrições) e gera um **link secreto único** para cada pessoa.
3. **Envie os links**: no painel do organizador há botões de *Copiar*,
   *WhatsApp* e *E-mail* para cada participante. O painel **não mostra
   resultados** — nem para você.

Cada pessoa abre o seu link (`/resultado/<token>`) e vê **só o próprio
resultado**.

## Rodando

```bash
node server.js        # ou: npm start
```

- Porta: `PORT` (padrão 3000)
- Dados: `data/draws.json` (resultados nunca saem do servidor)

## 🎤 Karaokê da Família

O repositório também contém um **karaokê** completo (`karaoke/`):

- Catálogo sincronizado com tvkaraoke.com.br, caraoke.com.br e kar4oke.com (vídeos via embed do YouTube)
- Visual tipo streaming na TV: busca, favoritos, 🎲 Me surpreenda
- **Só karaokê**: cada vídeo é checado no YouTube (título/canal) e clipes/vídeos cantados saem do catálogo
- **Linhas curadas** (`paraense.json` + `playlists.json`): bregas do Pará e playlists de karaokê escolhidas à mão
- **Fila ao vivo com QR code** — os convidados pedem pelo celular
- **Nota da plateia** no celular com animação na TV
- **Votação ao vivo**: abre com a música, fecha no fim e a nota fica 10s no telão
- **QR grande** flutuando no canto do vídeo (estilo TV digital) + cópia no painel
- **Busca por artista** e sem acento, com remoção de versões repetidas
- **Cada convidado cancela o próprio pedido** e vê quanto falta para a vez
- **⋮ ocultar música** que não é karaokê (some do catálogo para todos)
- **PIN do dono** opcional (`ADMIN_PIN`) para limpar fila / encerrar / ocultar
- **PWA**: dá para instalar o `/f` na tela inicial do celular
- **Hall da fama** na vitrine com as melhores notas da noite
- Atalhos: `Espaço`, `N`, `F`, `A`, `Q`, `R`, `S`

```bash
node karaoke/server.js   # porta 3001 (ou PORT=3001)
```

Deploy no ZimaOS (não mexe no sorteio): guia
**[docs/DEPLOY_KARAOKE.md](docs/DEPLOY_KARAOKE.md)** — importe o
`docker-compose.karaoke.yml` como um app novo.

## Publicar (servidor caseiro ZimaOS)

O **GitHub Pages não serve para este site** (é estático e não roda o
servidor). O caminho é rodar no seu ZimaOS + túnel gratuito — passo a passo
completo em **[docs/DEPLOY_ZIMAOS.md](docs/DEPLOY_ZIMAOS.md)**.

```bash
git clone -b arena/1d82748e-sorteioamigo https://github.com/drlrfsouto/sorteioamigo.git
cd sorteioamigo && docker compose up -d
```

Ou importe o `docker-compose.yml` na interface do ZimaOS
(*Install a customized app → Import*).

## Privacidade

- A API de resultado devolve apenas `você → quem você sorteou`.
- O painel devolve apenas nomes + links para envio, nunca a atribuição.
- Tokens são aleatórios (crypto, 18 bytes).
