import { type Bus } from './relay'
import {
  type Invite, type OwnInvite, type Role, createInvite, deriveRoot, open, pairId, pairingKey, seal, topicFor, unb64, b64,
} from './crypto'

export interface Paired { id: string; root: Uint8Array; role: Role; peerName: string }

const cleanName = (n: unknown) => String(n ?? '').trim().slice(0, 40)

interface Join { pk: string; name: string }
interface Welcome { name: string }

/**
 * The side showing the QR. The first scanner wins and later ones are ignored.
 * `stop()` ends it; after a success it keeps answering a little longer, in case the reply got lost.
 */
export function hostInvite(bus: Bus, name: string, onPaired: (p: Paired) => void) {
  const invite: OwnInvite = createInvite()
  const key = pairingKey(invite.secret)
  const sub = 'pair-' + topicFor(key, 0, 0).slice(0, 8)
  let guest: string | null = null
  let ended = false
  const end = () => { ended = true; bus.unsubscribe(sub) }

  bus.subscribe(sub, [topicFor(key, 1, 0)], [], (_topic, data) => {
    if (ended) return
    const join = open<Join>(key, 1, data)
    if (!join || typeof join.pk !== 'string') return
    if (guest && guest !== join.pk) return
    let root: Uint8Array
    try { root = deriveRoot(invite.privateKey, unb64(join.pk), invite.secret) } catch { return }
    void bus.publish(topicFor(key, 0, 0), seal(root, 0, { name } satisfies Welcome), false)
    if (guest) return
    guest = join.pk
    setTimeout(end, 60_000)
    onPaired({ id: pairId(root), root, role: 0, peerName: cleanName(join.name) })
  })
  return { invite: invite as Invite, stop: () => { if (!guest) end() } }
}

/** The side that scanned. Rejects with `timeout` if nobody answers, `aborted` if cancelled. */
export function joinInvite(bus: Bus, invite: Invite, name: string, signal?: AbortSignal, patience = 30_000): Promise<Paired> {
  const mine = createInvite()
  const key = pairingKey(invite.secret)
  return new Promise((resolve, reject) => {
    let root: Uint8Array
    try { root = deriveRoot(mine.privateKey, invite.publicKey, invite.secret) } catch { return reject(new Error('timeout')) }
    const sub = 'join-' + topicFor(key, 1, 0).slice(0, 8)
    const knock = () => void bus.publish(topicFor(key, 1, 0), seal(key, 1, { pk: b64(mine.publicKey), name } satisfies Join), false)
    const finish = (done: () => void) => {
      clearInterval(again); clearTimeout(limit); stopStatus(); bus.unsubscribe(sub)
      signal?.removeEventListener('abort', abort)
      done()
    }
    const abort = () => finish(() => reject(new Error('aborted')))
    signal?.addEventListener('abort', abort)
    // Only the holder of the QR's private key can seal with `root`, so this also proves who answered.
    bus.subscribe(sub, [topicFor(key, 0, 0)], [], (_topic, data) => {
      const welcome = open<Welcome>(root, 0, data)
      if (welcome) finish(() => resolve({ id: pairId(root), root, role: 1, peerName: cleanName(welcome.name) }))
    })
    const stopStatus = bus.onStatus(knock)
    const again = setInterval(knock, 1500)
    const limit = setTimeout(() => finish(() => reject(new Error('timeout'))), patience)
    knock()
  })
}
