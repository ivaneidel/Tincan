# Tincan

Chat and games between phones, with no account and no server of ours. Two phones scan a code once, then find each other through public relays and talk directly over WebRTC.

**Open it:** https://ivaneidel.github.io/Tincan/

- **Chat** with one person or a group of up to 6. Messages wait up to 7 days for someone who is away.
- **Groups** open to anyone with their QR or link, also people who have never met.
- **Push to talk** in any chat or game, live between phones.
- **Games:** Truco for 2, 4 or 6, Doodle (one draws, the others guess), Pong with live latency, Generala, and Shapes (first to tap the right one).
- **Alone:** Truco and Generala against the machine, and Doodle against the clock, also without a connection.
- **Works offline** once opened, and can be installed on the home screen. In English and Spanish.

On an iPhone, add it to the home screen first and pair inside the installed app, because Safari and the installed app keep separate data.

## How it works

1. One phone shows a QR with a public key and a one-time secret; the other scans it. Both derive the same key.
2. They meet on public [Nostr](https://nostr.com) relays, on secret topics that change daily, and swap their addresses there, encrypted.
3. They connect directly. If their networks do not allow it, the same encrypted messages travel through the relays.

Diagrams are in [docs/02-protocol.md](docs/02-protocol.md), decisions and known limits in [docs/01-design.md](docs/01-design.md).

**What others can see:** relays and STUN servers see IP addresses and timing, never text or names. In direct connections, people you talk to can see your IP address. This is a hobby project, and its cryptography has not been audited.

## Development

```sh
npm install
npm run dev
npm test
```

Tests with real browsers and simulated mobile carriers are described in [docs/STATUS.md](docs/STATUS.md).
