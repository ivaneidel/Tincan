# Status

Start with `01-design.md` and `02-protocol.md` (diagrams), then this.

| Part | State |
|---|---|
| Pairing, relays, direct link, delivery | Built. Tried on real phones over Wi-Fi and 4G, desktop and iPhone Safari |
| Pong with live latency | Built, tested in Chrome and the lab |
| Generala and Shapes, 2 to 6 players | Built, bots play whole games in Chrome and the lab |
| Truco for 2, 4 or 6 | Built, bots play whole games in Chrome and over relays alone. Not yet played by people |
| Truco and Generala against the machine | Built, tested offline in Chrome. In tests it beat a rule-of-thumb truco player in 9 of 10 matches |
| Doodle for 2 to 6, and alone against the clock | Built, bots play whole games in Chrome with 2 and 4, and with 3 over relays alone. Not yet on real phones, where the keyboard over the drawing matters most |
| Ending a match early, when everyone playing agrees | Built, all five games tested in Chrome, Generala also over relays alone. Not yet on real phones |
| Push to talk | Built, sound measured between Chromes with a fake microphone. Not yet tried on real phones |
| Joining a group by QR or link, writing privately to a member | Built, tested in Chrome, also with the two never online together. Not yet on real phones |
| Truco signs between partners | Built, tested in Chrome |
| Groups of up to 6 | Built, tested in Chrome (6 phones) and the lab (4, one behind a strict NAT). Not yet on real phones |
| Installable app on GitHub Pages | Deployed by `.github/workflows/pages.yml` on every push to `main` |
| Four-wall Pong, push alerts | Not started |

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Unit tests: crypto, relays, delivery, groups and games on a bad network |
| `npm run build && npm run e2e` | Two Chromes; one scans the other's screen. `-- --public` uses the real relays |
| `npm run build && npm run games` | Bots play Generala and Shapes to the end |
| `npm run build && npm run groups` | Six phones in one group |
| `npm run build && npm run truco` | Bots play Truco. `-- 4` or `-- 6` for more players |
| `npm run build && npm run solo` | Truco against the machine with no network. `-- generala` for the other |
| `npm run build && npm run doodle` | Bots draw and guess. `-- 4` for a group, `-- relay` with no direct line, `-- solo` alone |
| `npm run build && npm run end` | One asks to end a match, the others refuse or agree. `-- 3` for a group, `-- relay` with no direct line |
| `npm run build && npm run voice` | Push to talk between three phones. With the folder of an older build, checks both versions still talk to each other |
| `npm run build && npm run invite` | New people join a group by camera and by link |
| `docker build -t tincan-lab lab` | Once, before the lab |
| `npm run build && npm run lab` | Phones behind simulated carriers. `-- strict group` picks scenarios |
| `node lab/live.mjs <url>` | Checks a deployed copy as an installable app, through the public relays |
| `node lab/probe.mjs` | Which public relays and STUN servers work today |

The browser tests use Google Chrome and `ffmpeg`, and test `dist`: build first, or they test the old version.

## Lab scenarios

`easy` both NATs reuse ports · `strict` neither does · `mixed` one does · `noudp` UDP blocked · `handover` new address mid-chat · `tunnel` signal lost for 14 s · `norelay` relay dies while direct · `closed` messages to a closed app · `pong` the game on a line with known lag and loss · `group` four phones, one strict, three of them strangers

## Traps

- **Relays ban chatty clients by IP**, and carrier NAT shares IPs. One popular relay banned us during testing, so it is not in the list. Do not loop the tests that use public relays.
- Two browsers on one computer connect locally. Only the lab says anything about NAT.
- The lab's "easy" NAT filters by address and port, so easy + strict falls back to relays. Real carriers that filter less may connect there.
- One tab per browser holds the line (Web Locks). To try two people on one computer, use a private window.
- On an iPhone the installed app and Safari keep separate data. Install first, then pair inside the installed app.
- Browsers allow the live camera only over HTTPS, and some in-app browsers never do. The scan screen then offers a photo of the code.
