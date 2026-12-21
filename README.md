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

## Privacidade

- A API de resultado devolve apenas `você → quem você sorteou`.
- O painel devolve apenas nomes + links para envio, nunca a atribuição.
- Tokens são aleatórios (crypto, 18 bytes).
