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

## Caminho B — Tailscale Funnel (sem domínio)

1. Instale o Tailscale no ZimaOS (App Store do ZimaOS ou o `curl -fsSL https://tailscale.com/install.sh | sh`).
2. Ative o Funnel (expõe só a porta 3001 do próprio aparelho):

```
sudo tailscale funnel --bg 3001
```

3. O comando mostra o endereço fixo, tipo `https://zimaos.abc123.ts.net`.
   Esse endereço é seu para sempre (enquanto o Tailscale estiver ativo).

> Aqui não precisa de container de túnel: o Funnel aponta direto para a porta
> publicada do karaokê (`-p 3001:3001`).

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
