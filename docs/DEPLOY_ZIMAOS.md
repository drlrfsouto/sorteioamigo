# 🏠 Como colocar o site no ar com o seu ZimaOS

## Primeiro: por que NÃO é no GitHub Pages?

O GitHub Pages só hospeda **sites estáticos** — ele serve arquivos, mas não
roda um servidor e **não consegue encaminhar ninguém para a sua casa**. Nosso
site precisa de um servidor (é ele que guarda os resultados e só mostra o seu
resultado para cada pessoa). Quem coloca o site no ar, então, é o **ZimaOS** —
e o GitHub entra só para guardar o **código** e a **imagem pronta** do site
(publicada automaticamente por uma Actions no repositório).

```
Celular da família → URL pública (túnel grátis da Cloudflare) → ZimaOS na sua casa
                                                        resultados ficam em casa 🏡
```

Vantagens do servidor caseiro:

- **Privacidade total**: os resultados nunca saem da sua casa.
- **Expiração de verdade**: depois do evento, um comando apaga tudo e os
  links morrem de vez.
- **Custo zero**: só a sua energia/luz.

---

## ❓ Perguntas rápidas

**"Testei abrir o ZimaOS de fora e não abre — preciso configurar o roteador?"**
Não, e nada precisa ser exposto. O painel do ZimaOS é interface de
administração e **não deve** ficar acessível fora de casa. Quem funciona de
fora é o **endereço do túnel** (`https://....trycloudflare.com`): o túnel
sai da sua casa até a Cloudflare, então não há porta para abrir, nenhuma
configuração no roteador e nem problema de CGNAT.

**"Qual endereço eu mando para a família?"**
Somente o do túnel (Passo 4). Nunca o IP local (`192.168.x.x:3000`) nem
`zimaos.local` — esses só funcionam dentro de casa.

**"Copiei o endereço do túnel e não abriu de fora"**
Confirme nos logs do container `sorteioamigo-tunnel` que a URL é a **atual**
(se o túnel reiniciar, ela muda). Depois teste com o celular nos **dados
móveis** (fora do Wi-Fi).

**"Criei o sorteio pelo IP local (`192.168.x.x`) e os links não abrem fora"**
O sorteio **não se perde** — só o endereço nos links está errado. Recuperação:

1. Pegue o endereço do túnel nos logs de `sorteioamigo-tunnel`.
2. Em casa, abra o painel pelo IP local (ele funciona), copie a URL do
   painel (termina em `/painel/...`).
3. Troque `http://192.168.x.x:3000` pelo endereço do túnel na barra de
   endereço e abra — o painel reabre e os links já saem com o endereço certo.
4. **Reenvie todos os links** (os antigos, com IP local, não abrem fora).
5. Teste no celular com **dados móveis** antes de reenviar.

Se não lembrar do link do painel, use o comando de recuperação na seção
"Se o endereço mudou" abaixo.

**"Como atualizo o site depois de uma atualização no GitHub?"**
⚠️ Só atualize **antes** de criar e enviar os links! O comando

```bash
docker compose pull && docker compose up -d
```

recria os containers — inclusive o túnel — e **o endereço trycloudflare
muda**, o que quebra todos os links já enviados. Depois de enviar os links,
**não atualize, reinstale nem reinicie** nada até o evento acabar. Se
precisar atualizar mesmo assim, terá que reenviar todos os links com o
endereço novo (Passos de recuperação acima).

---

## Caminho A — sem terminal (recomendado)

Você vai colar um arquivo de configuração na interface do ZimaOS. Em
qualquer navegador (inclusive no próprio ZimaOS), abra estas duas abas:

1. **O compose**: <https://raw.githubusercontent.com/drlrfsouto/sorteioamigo/arena/1d82748e-sorteioamigo/docker-compose.yml>
   (selecione todo o conteúdo e copie)
2. **Este guia**, para acompanhar: <https://github.com/drlrfsouto/sorteioamigo/blob/arena/1d82748e-sorteioamigo/docs/DEPLOY_ZIMAOS.md>

### Passo 1 — Importar o app no ZimaOS

1. Abra o painel do ZimaOS.
2. Clique no botão **+** (canto superior direito).
3. Escolha **Install a customized app**.
4. No pop-up, clique em **Import** (canto superior direito).
5. Vá na aba **Docker Compose**, cole o conteúdo copiado e clique em **Submit**.

### Passo 2 — Apontar a pasta de dados

Na tela de configuração:

1. Procure a pasta de volume chamada **`sorteio_data`** (aba do serviço `app`).
2. Clique no ícone de pasta e crie/alegna uma pasta, por exemplo:
   `AppData/sorteioamigo/data` no seu armazenamento principal.
3. Deixe as portas como estão (`3000:3000`).

### Passo 3 — Instalar

Clique em **Install**. O ZimaOS vai baixar as imagens (o site e o túnel) e
subir os dois containers.

### Passo 4 — Pegar o endereço público

1. Na lista de apps, abra o container **`sorteioamigo-tunnel`**.
2. Abra a aba de **Logs**.
3. Procure uma linha parecida com:
   `https://xxxx-xxxx-xxxx.trycloudflare.com`
4. Copie esse endereço — é o **endereço do seu site**.

> 💡 O endereço é do tipo `trycloudflare.com` e é **gratuito, sem cadastro**.
> Ele fica estável enquanto o túnel estiver rodando.

### Passo 5 — Teste de verdade

Com o **celular usando dados móveis (fora do Wi-Fi de casa)**, abra o
endereço. O site deve carregar. (Testar dentro de casa pode dar falsa
impressão — o roteador nem sempre "espelha" o endereço para dentro.)

### Passo 6 — Crie o sorteio e envie os links

Fluxo igual ao de sempre:

1. Preencha título, seu nome e os participantes → **Sortear agora 🎁**.
2. No painel, use **Copiar / WhatsApp / E-mail** para enviar cada link.
3. **Salve o link do painel** (o endereço terminado em `/painel/...`) —
   ele é a sua central de reenvio.

---

## ⚠️ Regras de ouro

1. **Crie o sorteio com o site aberto pelo endereço do túnel** (o
   `https://....trycloudflare.com`), nunca pelo IP local. Os links são
   montados com o endereço que está no navegador no momento da criação — se
   você criar pelo `192.168.x.x`, os links só abririam dentro de casa.
   O ideal: abra o endereço do túnel no computador, crie o sorteio por lá e
   só depois envie os links.
2. **Não reinicie o túnel depois de enviar os links.** O endereço
   `trycloudflare` muda quando o túnel reinicia (reboot do ZimaOS, queda de
   energia, atualização). Se mudar, os links antigos param de abrir — veja
   como recuperar abaixo.
3. **Anote o endereço do painel** num lugar seguro (o link já fica salvo no
   navegador do computador em que você criou o sorteio).
4. **Guarde o endereço do site** — é ele que você manda para a família.

### Se o endereço mudou (reboot, etc.)

O sorteio **não se perde** — continua guardado na sua casa. Só precisa
reenviar os links com o endereço novo:

1. Ative o terminal do ZimaOS: **Settings → General → ative o Developer Mode**
   e, no menu **View**, ative o **SSH Access**; abra o terminal web.
2. Rode:

   ```bash
   docker exec sorteioamigo node -e "const d=require('/app/data/draws.json'); for (const x of Object.values(d)) console.log(x.title+' | https://NOVO-ENDERECO/painel/'+x.panelToken)"
   ```

3. Troque `NOVO-ENDERECO` pelo endereço novo (o dos logs do túnel), abra o
   painel e reenvie os links.

---

## Caminho B — via terminal (alternativa)

Se preferir o terminal (Developer Mode → terminal web):

```bash
git clone -b arena/1d82748e-sorteioamigo https://github.com/drlrfsouto/sorteioamigo.git
cd sorteioamigo
docker compose up -d
```

O resto (Passos 4 a 6) é igual.

---

## 🎄 Depois do evento — apagar tudo de verdade

```bash
docker compose down -v
```

Ou, pela interface: pare o app `sorteioamigo` e apague a pasta
`AppData/sorteioamigo`. Com isso os resultados somem e **todos os links
param de abrir** — expiração real, do jeito que você queria.

---

## 🔒 Privacidade (resumo)

| Onde | O que existe |
|---|---|
| ZimaOS (sua casa) | os resultados do sorteio — nunca saem de lá |
| Seu painel | só nomes e botões de envio — **nenhum resultado** |
| Link de cada pessoa | **só o resultado dela** |
| GitHub (repositório público) | apenas o **código** do site — nenhum resultado |
| GitHub Pages | não é usado |

---

## 🌐 Quer um endereço fixo? (opcional)

O `trycloudflare` muda se o túnel reiniciar. Se quiser um endereço para a
vida toda (tipo `amigosecreto.seudominio.com`), as opções são:

- **Cloudflare Tunnel com domínio próprio** — conta gratuita + domínio
  (~R$ 40/ano). URL fixa e HTTPS bonito.
- **DuckDNS** — subdomínio grátis (`algo.duckdns.org`) + encaminhar a porta
  3000 no roteador (só funciona se a sua internet tiver IP público, sem CGNAT).
- **Tailscale Funnel** — conta gratuita, URL fixa, sem mexer no roteador.

Me diga qual dessas (ou se você já tem domínio) que eu preparo a configuração.
