# Tincan: protocol

## From a QR to a direct line

```mermaid
sequenceDiagram
    autonumber
    actor A as Phone A
    participant R as Public relays (5)
    participant S as STUN servers
    actor B as Phone B

    rect rgba(128, 128, 128, 0.12)
    Note over A,B: Pair, once, in person
    A->>A: Make a key pair and a one-time secret
    A-->>B: QR on screen: public key + secret
    A->>R: Listen on a topic derived from the secret
    B->>R: Join: B's public key and name, sealed with the secret
    R->>A: Join
    Note over A: The first to join wins
    A->>R: Welcome: A's name, sealed with the shared key
    R->>B: Welcome
    Note over A,B: Both hold the same key, which never travelled
    end

    rect rgba(128, 128, 128, 0.12)
    Note over A,B: Meet, every time either app opens or its network changes
    A->>R: Hello on today's secret topic
    R->>B: Hello
    B->>R: Hello, and the last message number received
    R->>A: Hello
    end

    rect rgba(128, 128, 128, 0.12)
    Note over A,B: Connect, always started by the phone that showed the QR
    A->>S: What is my public address?
    S-->>A: IP and port
    A->>R: Offer: addresses and certificate fingerprint, sealed
    R->>B: Offer
    B->>S: What is my public address?
    S-->>B: IP and port
    B->>R: Answer, sealed
    R->>A: Answer
    par Both send at once, which opens both NATs
        A-->>B: UDP
    and
        B-->>A: UDP
    end
    end

    rect rgba(128, 128, 128, 0.12)
    Note over A,B: Talk, with no relay in the path
    A->>B: Message 7
    B->>A: Got everything up to 7
    loop Every 4 s
        A->>B: Ping
        B->>A: Pong
    end
    end
```

Everything a relay carries is encrypted and padded. Each post is signed by a new throwaway author.

## Which route is in use

```mermaid
stateDiagram-v2
    [*] --> Offline
    Offline --> Relays: heard a hello
    Relays --> Direct: an attempt succeeds
    Relays --> Relays: an attempt fails, try again after 2 s up to 2 min
    Direct --> Relays: 10 s of silence, or 2.5 s after a wake-up
    Relays --> Offline: goodbye, or 50 s of silence
    Direct --> Offline: goodbye

    note right of Direct
        Messages go phone to phone.
        Games need this route.
    end note
    note right of Relays
        Messages are stored on the relays, encrypted.
    end note
    note right of Offline
        Messages are still posted, for up to 7 days.
    end note
```

Messages are numbered and saved before sending. Whatever the route, the sender keeps each one until the other phone confirms its number.

## Messages between the phones

| Type | Carries | Relay | Direct |
|---|---|---|---|
| `hi` | Session, network counter, last number received | live | yes |
| `bye` | Session | live | yes |
| `offer` `answer` `cand` | WebRTC connection data | live | no |
| `msg` | Number and text, or group data | **stored** | yes |
| `ack` | Highest number received without gaps | live | yes |
| `app` | Game state, repeated until confirmed | live | yes |
| `ping` `pong` | Clock value | no | yes |
| audio lane | Voice, encrypted by WebRTC | no | yes |
| fast channel | Game data that may be lost | no | yes |

## Groups

```mermaid
sequenceDiagram
    autonumber
    participant B as Beto
    participant A as Ana, creator
    participant C as Caro
    Note over B,C: Ana knows both. Beto and Caro have never met.
    A->>B: Invitation: group id, name, Ana's key for this group
    A->>C: The same
    B->>B: Make a key pair for this group only
    B->>A: Join: Beto's public key
    A->>B: Member list 2: Ana, Beto
    C->>A: Join: Caro's public key
    A->>B: Member list 3: Ana, Beto, Caro
    A->>C: Member list 3: Ana, Beto, Caro
    Note over B,C: Each derives the Beto-Caro key from the other's public key. Ana cannot.
    B->>C: Hello, offer and answer, as between any two contacts
    B->>A: Message
    B->>C: The same message, sealed for Caro
```

### Joining with a code

```mermaid
sequenceDiagram
    participant C as Caro, new to everyone
    participant R as Public relays
    participant A as Ana, creator
    Note over A: The group's code: a public key and a secret, valid for 24 hours
    A-->>C: QR on screen, or a link sent by any other app
    C->>C: Make a key pair for this group only
    C->>R: Request, sealed with the secret: public key and name
    Note over R: Kept for whenever Ana opens the app
    R->>A: Request
    A->>A: Is there room, and is the code still on?
    A->>R: Welcome, which only Caro can open: group id, name, Ana's key
    R->>C: Welcome
    A->>C: Member list, as above, and to everyone else too
    Note over A,C: Caro and every member derive their own keys and connect
```

- The code lets in anyone who has it, so it ends after 24 hours, when the group is full, when it is turned off, or when someone is put out.
- Each request is honoured once. Old ones still on the relays let nobody back in.
- **Writing privately:** two members derive one more key from the same key pairs, and it becomes an ordinary contact on both phones. The creator is not involved.

### Rules

- A group of 6 is 15 ordinary links, 5 on each phone. Each has its own route, so some members may be direct while others use relays.
- Only the creator changes the list, and the highest version wins. If the creator leaves, the group goes on with a fixed list.
- Invitations, lists and goodbyes are numbered and confirmed like messages, so they also reach people who were away.
- Everyone needs to trust the creator to hand over the right keys. Comparing the safety code of a pair proves it.

## Ending a match early

Leaving a game only leaves the table: the match stays saved. To close it for good, everyone playing has to agree.

```mermaid
sequenceDiagram
    participant A as Ana
    participant T as Shared state, on every phone
    participant B as Beto
    A->>T: Question 1 about match 9, agreed by Ana
    T->>B: "Ana wants to end the match", over the title bar
    alt Beto agrees
        B->>T: Matches up to 9 are closed
        T->>A: The same
        Note over A,B: Both phones forget the match and go back to the chat
    else Beto refuses
        B->>T: Question 1 refused by Beto
        Note over A,B: The match goes on. Asking again is question 2
    end
```

- **Repeated like any state**, until every phone reports the same. The last one to agree keeps the screen for up to 6 s, so the others hear it.
- **Whoever is not there** does not count, but at least two must agree. Leaving withdraws one's own question.
- **Two asking at once** have both agreed.
- **An old copy never comes back:** each phone keeps the number of the last closed match and ignores anything up to it.
- **Older versions** do not know the question, so their players cannot answer it.

## Truco

What everyone may know is one shared state, sent complete each time like in Generala. Hands never enter it.

```mermaid
sequenceDiagram
    participant D as Dealer
    participant T as Shared state, on every phone
    participant P as Another player
    D->>D: Shuffle 40 cards
    D->>T: Deal 5 is on
    P->>D: I have no cards for deal 5
    D->>P: Your three cards, over the link of just these two
    Note over D,P: The same with each player. Only the dealer's phone knows them all.
    P->>T: Envido
    D->>T: Quiero
    P->>T: 29
    D->>T: Son buenas
    P->>T: Plays a card, now public
    Note over T: The hand ends
    P->>T: Shows the three cards
    Note over T: Every phone checks the 29 and the cards played, then adds the points
```

- **Kings:** the first half of the players to get a king form a team, and the first one deals.
- **Two answers at once** from one team get the same move number. A fixed rule picks one, the same on every phone.
- **Someone leaves:** with 4 or 6 the others can go on without them, or deal again if the missing phone had the cards. With 2 the game waits.

## Pong

There is no host. Only the player the ball is flying towards may decide what happens next, so the phones cannot disagree and nobody loses a point to lag.

```mermaid
sequenceDiagram
    participant A as Phone A
    participant B as Phone B
    Note over A,B: About 60 packets a second each way on the fast channel, each with the complete state
    A->>B: paddle, flight 12 (towards B), A's clock
    B->>A: paddle, flight 12, B's clock, echo of A's clock
    Note over A: Round trip = now - echoed clock - time B held it
    Note over B: The ball reaches B, and only B may judge it
    alt B's paddle is there
        B->>A: flight 13 (towards A)
    else it is not
        B->>A: flight 13 (new serve), A scores
    end
    B--xA: a lost packet
    B->>A: the next one repeats flight 13
    Note over A: The highest flight number wins
```

- **Clocks:** flights are timed on the QR phone's clock. The other phone estimates the difference from its quickest recent round trip.
- **Late news:** a hit is heard about half a round trip late, so the ball glides to where it already is instead of jumping.
- **Interruptions:** after 0.7 s without packets the game pauses. The point is served again and the score stays.
- **The outline** is your paddle as the other phone sent it back. How far it trails yours is one round trip.
