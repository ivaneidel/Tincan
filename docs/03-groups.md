# Groups: evaluation

Written before building it. **Steps 1 and 2 are now built, using way A.** One change: members use a separate key per group, so the creator only passes public keys around.

**Verdict: feasible with no server of ours, and worth doing for up to about 6 people.** Text, Generala and Shapes carry over well. Pong only does as a different game, and only when everyone has a direct line.

## The main obstacle: introductions

Today each pair shares a key made by a QR. In a group, B and C may never have met, and asking everyone to scan everyone is hopeless (6 people = 15 scans).

A knows both, so A can pass each one's public key to the other over the existing encrypted links. B and C then derive their own key. No new scans, and A does not learn that key.

The price is trust: a dishonest A could hand over false keys and sit in the middle. The safety code between B and C still exposes that.

## Two ways to carry group messages

| | A. A normal link per pair | B. One shared group log |
|---|---|---|
| How | Send a copy to each member | Post once to a group topic; members pass on what others miss |
| New code | Little: reuses `Link`, delivery and tests | A lot: group key, signatures, log syncing |
| Relay posts per message, 6 people, none direct | 5 | 1 |
| Reaches someone who was away | Yes, from the relays or when the author returns | Yes, from the relays or any member |
| Removing someone | Stop sending to them | New group key for everyone |
| Sensible size | Up to about 6 | Larger |

**A first.** B only pays off beyond that size, and A's introductions are needed for it anyway.

## What the network allows

In the lab, two phones behind ordinary NATs connect directly, and any pair with a strict NAT does not. So one strict member is on relays with **everybody**, and passing through a friend does not help, because they have no direct line to any friend.

Chance that a whole group is direct, by share of people behind strict NATs. These shares are assumptions, not measurements:

| Strict share | 2 people | 3 | 4 | 6 |
|---|---|---|---|---|
| 10% | 81% | 73% | 66% | 53% |
| 20% | 64% | 51% | 41% | 26% |
| 30% | 49% | 34% | 24% | 12% |

So a group feature must treat mixed routes as normal. Text, Generala and Shapes already work on relays alone.

## Games

| Game | In a group | Work |
|---|---|---|
| **Generala** | Natural: still only the player in turn changes the state | Small. Cards and turns for N, and a way to skip someone who left |
| **Shapes** | Best fit: each phone writes only its own column of times, so N columns behave like 2 | Small. Decide when to stop waiting for someone who left |
| **Pong** | Four players, one wall each. "Only the player the ball flies towards decides" still holds | Medium. All must be direct and share one clock |

Pong data: a packet is 246 bytes, about 330 with overhead (estimated). At 60 a second that is about 1.2 MB a minute sent to each opponent, so about 7 MB a minute per phone with 4 players, both directions. Sending 20 a second would cut it to a third.

## Problems to expect

- **Relay limits.** An app with no direct line greets each contact every 20 s. With 5 absent members that is 15 posts a minute per relay, for nothing. Greetings to absent people must slow down. This already matters for someone with many contacts.
- **Order.** Two members may see near-simultaneous messages in a different order. Acceptable in a chat; games do not depend on it.
- **Different member lists** while someone is being added or removed. Simplest rule: only the creator edits the list, and the highest version wins.
- **Battery and iPhone.** 5 WebRTC connections at once on a phone is untested here.

## Proposed order

1. Introductions, group text (way A), slower greetings. Lab: 4 phones, one of them strict, one leaving and returning.
2. Generala and Shapes for N players.
3. Four-wall Pong, only if 1 and 2 feel good on real phones.
