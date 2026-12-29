# Tincan: design

Chat between two phones on cellular, with no server of ours. Text first; games can use the same link.

## How two phones find and reach each other

Diagrams: `02-protocol.md`.

1. **Pair once.** Phone A shows a QR with a public key and a one-time secret. B scans it and answers through a relay. Both derive the same long-lived key. The first scanner wins.
2. **Meet.** From that key both derive secret topics that change daily, and post encrypted greetings there on several public Nostr relays.
3. **Connect.** They exchange WebRTC offers over those topics, learn their public addresses from STUN, and send to each other at once to open both NATs.
4. **Talk.** Messages go straight between the phones. If no direct path exists, the same encrypted messages go through the relays.
5. **Reconnect.** After sleep, a network change or silence, steps 2 to 4 repeat by themselves.

## Decisions

| Decision | Why |
|---|---|
| One QR scan, not two | A relay is needed on cellular anyway, so it can carry the answer |
| Several public relays | None is essential; any one that both phones reach will do |
| A new author key per post | Relays cannot group posts by author |
| Each WebRTC attempt is new | Replacing a dead connection is simpler and safer than repairing it |
| Only the phone that showed the QR sends offers | No collisions between simultaneous offers |
| Messages are numbered, saved, and resent until confirmed | In order and once, across any mix of routes and restarts |
| No TURN | It would be our server, and relays already cover text |

## What others can see

- **Relays:** IP addresses, timing, rough sizes, and which topics one connection listens to. A phone subscribes to a week of topics at once, so a relay can link those days together. Never text or names.
- **STUN servers:** IP address and time.
- **The contact:** your IP address, as in any direct connection.

## Groups

Up to 6 people. `src/net/groups.ts` holds the member list and makes an ordinary `Link` for every pair, so delivery, routes and reconnection are the same code as between two contacts. Protocol in `02-protocol.md`, reasoning in `03-groups.md`.

Each person uses a separate key per group, so keys do not reveal that two groups share a member.

## Push to talk

- Live sound over the direct lines only, one copy to each person. Relays never carry voice, so whoever has no direct line does not hear it, and both sides are told.
- A silent audio lane is agreed on when two phones connect, so pressing the button needs no negotiation. With an older version of the app the lane is refused and everything else still works.
- It is heard only by people who have that conversation, or a game in it, open.
- The microphone closes 20 seconds after the last use, and one press lasts a minute at most.

## Known limits

- No forward secrecy for messages stored on relays: someone who later gets a phone's key and kept the ciphertext could read them.
- The key and history are stored unencrypted in the browser's storage.
- The relays decide how long they really keep messages; 7 days is a request. The sender keeps unconfirmed ones and resends when both are online.
- A clock wrong by more than about a day stops the phones from meeting.
- With both apps closed nothing arrives, and there are no push alerts.
- A phone that is away is greeted less and less often, down to once every 5 minutes. It greets everyone itself when it returns.
- All apps on one web origin share browser storage. On GitHub Pages that means every site of the same account.
- With no internet at all, pairing does not work (that would need two scans).

## Games

`Link` offers two channels to any feature:

- `sendApp(channel, data)`: ordered while direct, relays as fallback. Fits the turn-based `state`/`ack` pattern in html-games.
- `sendFast(channel, data)`: direct only, unordered, may be lost.

Games live in `src/games` and get a small `Table` interface (`screen.ts`), never the link itself. Add one in `src/games/index.ts`.

| Game | Channel | Who decides |
|---|---|---|
| Pong, two players | fast | The player the ball flies towards |
| Truco, 2, 4 or 6 | reliable | Whoever the rules let act; the dealer's phone deals |
| Generala | reliable | The player in turn; rules as in generala-v4 of html-games, but Double needs a Generala really scored |
| Doodle, 2 to 6 | reliable | The drawer's phone, the only one that knows the word. See `04-doodle.md` |
| Shapes | reliable | Each phone times its own player; the lowest time wins |

- **Shapes and lag:** the first message to arrive would favour the better line. Instead each phone counts from the moment it showed the board, and both build the same board from a shared number.
- **`sync.ts`** keeps a small state equal on both phones: it sends the complete state and repeats it until the other side reports the same digest. On relays it groups quick changes and sends less often.
- **Truco rules:** Argentine, no flor, to 30. Players say their envido points themselves; the winner's cards are shown at the end of the hand, and a false claim pays the other team. An accepted falta envido in malas wins the game, otherwise it is worth what the leaders need. With 6, pica pica takes turns with normal hands from 5 points until a team reaches 25. Folding before any call gives 1 point. Up to two envidos and one real envido can be called in a row.
- **Truco never hints:** buttons follow from what the rules allow at that moment, never from the cards, so an impossible claim can be made and is caught later.
- **Truco signs:** the phone makes the traditional signs for the cards still in hand and sends them only to the partners' phones, over the private links. A wrinkled nose means 27 or more for envido, while it can still be called; closed eyes mean nothing worth a sign. There are none in pica pica, where everyone plays alone.
- **End of a game:** only the winners can start another. If they have all left, anyone can.
- **Playing alone** (`machine.ts`): the opponent sits at the table as an ordinary second player and gets only the messages another phone would, so it never sees your cards.
  - Generala: the exact best expected total for every set of open rows, about 160 points a game.
  - Truco: imagines a couple of hundred hands you could hold, given what you played and said, and compares moves by the chance of winning the match. It never lies about its points.
- **Trust:** the phone that deals knows every card, though the app never shows them. A modified app could cheat at dice or times. These games are for people who know each other.
