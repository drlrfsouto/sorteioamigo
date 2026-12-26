# 🌐 Endereço fixo para o karaokê (o QR nunca muda)

O túnel `trycloudflare` é ótimo para testar, mas o endereço muda toda vez que
o túnel reinicia. Com endereço fixo você pode **imprimir o QR** e colar na
parede: ele vale para sempre.

Escolha **um** dos dois caminhos:

| Caminho | Precisa de | Endereço fica | Dificuldade |
| --- | --- | --- | --- |
| **A. Cloudflare Tunnel nomeado** | um domínio no Cloudflare (grátis) | `https://karaoke.seusite.com` | média |
| **B. Tailscale Funnel** | conta Tailscale (grátis, sem domínio) | `https://zimaos.xxxx.ts.net` | fácil |

---

## Caminho A — Cloudflare Tunnel (domínio próprio)

### A1. No computador (não no celular), no painel da Cloudflare
1. Entre em **dash.cloudflare.com** → **Zero Trust** → **Networks** → **Tunnels**.
2. **Create a tunnel** → tipo **Cloudflared** → dê o nome `karaoke` → **Save**.
3. Copie o **token** que aparece (uma sequência longa, começa com `eyJ...`).
4. Vá em **Public Hostname** → **Add a public hostname**:
   - Subdomain: `karaoke`
   - Domain: seu domínio
   - Service: **Type** `HTTP`, **URL** `app:3001`
   - **Save**

> O `app:3001` é o apelido do container do karaokê dentro da rede Docker
> `custom__l0hi9p1o_karaoke` — é assim que o túnel acha o app.

### A2. No ZimaOS (terminal do celular, um comando por vez)

1. Suba o túnel fixo na mesma rede do app:

```
sudo docker run -d --name karaoke-tunnel-fixo --network custom__l0hi9p1o_karaoke --restart unless-stopped cloudflare/cloudflared:latest tunnel --no-autoupdate run --token COLE_O_TOKEN_AQUI
```

2. Confira os logs (procure `Registered tunnel connection`):

```
sudo docker logs karaoke-tunnel-fixo -n20
```

3. Abra `https://karaoke.seusite.com/f` no celular. Se abrir, **está pronto**.

4. Só então desligue o túnel aleatório do karaokê (o do sorteio **não** mexa):

```
sudo docker rm -f karaoke-tunnel
```

---

## Caminho B — Tailscale Funnel (sem domínio) ✅ recomendado

O Funnel publica a porta 3001 do próprio ZimaOS em um endereço fixo
`https://NOME-DA-MAQUINA.SEUTAILNET.ts.net`. Não precisa de container de
túnel nem de domínio próprio.

**Pré-requisitos** (o próprio comando avisa o que falta):

- Tailscale **1.38.3+** nos dois lados e a máquina online no tailnet;
- **MagicDNS** ligado;
- **HTTPS Certificates** ligado (admin console → **DNS** → *Enable HTTPS*);
- permissão **funnel** (o CLI abre a página de aprovação na primeira vez);
- a porta pública é sempre **443** (o serviço local pode estar em qualquer porta).

### Passo a passo (ZimaOS — Tailscale roda como container)

No ZimaOS o binário `tailscale` **não existe no shell**: ele roda no container
`tailscale` (imagem `tailscale/tailscale`). Use `sudo docker exec` em tudo.

1. Confirmar que o container está em modo host e logado:

```
sudo docker inspect tailscale --format '{{.HostConfig.NetworkMode}}'; sudo docker exec tailscale tailscale status | head -4
```

Esperado: `host` na primeira linha, e a máquina `zimaos` na lista.

2. Publicar (na primeira vez ele responde *"Funnel is not enabled on your
   tailnet"* e mostra um link `https://login.tailscale.com/f/funnel?node=...`):
   abra o link, aprove, e rode o comando de novo:

```
sudo docker exec tailscale tailscale funnel --bg 3001
```

3. Conferir o endereço fixo:

```
sudo docker exec tailscale tailscale funnel status
```

### Alternativa (Tailscale no próprio sistema, sem container)

```
tailscale version
```

```
tailscale status | head -5
```

2. Ligar MagicDNS + HTTPS (pelo navegador do celular):
   `login.tailscale.com/admin/dns` → **Enable MagicDNS** e **Enable HTTPS**.

3. Publicar a porta do karaokê, em background (sobrevive a reboot):

```
sudo tailscale funnel --bg 3001
```

Se aparecer um link `https://login.tailscale.com/f/funnel?...`, abra e aprove.

4. Conferir o endereço e o mapeamento:

```
sudo tailscale funnel status
```

Deve mostrar algo como `https://zimaos.alguma-coisa.ts.net` → `127.0.0.1:3001`.

5. Testar **com os dados móveis do celular** (fora do Wi-Fi e fora do
   Tailscale): abrir `https://zimaos.alguma-coisa.ts.net/f`.

### Cuidados

- Para desligar: `sudo tailscale funnel reset`
- Para religar do zero depois de um `reset`: repita o comando do passo 3.
- O Funnel **não tem login**: quem tiver o link entra. Por isso o `ADMIN_PIN`
  é importante (só as ações de dono pedem a senha; o público pede música e
  vota normalmente).
- Tráfego do Funnel passa pelos relays da Tailscale e tem limite de banda —
  suficiente para QR, fila e votos, mas não use para transmitir vídeo
  (o vídeo toca direto do YouTube na TV, não passa pelo Funnel).

---

## Depois de escolher o endereço fixo

1. Abra a TV, entre no palco e confira o QR (ele usa o endereço do navegador).
2. Imprima o QR em papel e cole na parede — **ele nunca mais muda**.
3. Se quiser o QR em alta resolução para imprimir:

```
curl -s "https://SEU-ENDERECO/api/qr?url=https%3A%2F%2FSEU-ENDERECO%2Ff" -o qr.svg
```

(`qr.svg` abre em qualquer navegador e imprime nítido em qualquer tamanho.)

## Cuidados

- Não apague o container `karaoke-tunnel-fixo` (`--restart unless-stopped` já
  sobe ele junto com o ZimaOS).
- Se trocar o token/domínio, o endereço muda — e o QR impresso morre.
- O app continua igual: pedir música, votar e a fila usam o mesmo volume
  `karaoke_data`.
