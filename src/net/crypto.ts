import { x25519 } from '@noble/curves/ed25519.js'
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, concatBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js'

/** 0 showed the QR, 1 scanned it. Role 0 is always the one that starts a WebRTC attempt. */
export type Role = 0 | 1
export const other = (r: Role): Role => (r === 0 ? 1 : 0)

export const DAY = 86_400_000
export const dayOf = (ms: number) => Math.floor(ms / DAY)

export function b64(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}
export function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), c => c.charCodeAt(0))
}
const b64url = (b: Uint8Array) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = (s: string) => unb64(s.replace(/-/g, '+').replace(/_/g, '/'))

export const randomId = (n = 8) => bytesToHex(randomBytes(n))

export interface Invite { publicKey: Uint8Array; secret: Uint8Array; group?: boolean }
export interface OwnInvite extends Invite { privateKey: Uint8Array }

export function createInvite(): OwnInvite {
  const { secretKey, publicKey } = x25519.keygen()
  return { privateKey: secretKey, publicKey, secret: randomBytes(16) }
}

const PERSON = 1, GROUP = 2

export function encodeInvite(i: Invite): string {
  return b64url(concatBytes(Uint8Array.of(i.group ? GROUP : PERSON), i.publicKey, i.secret))
}

/** Accepts the bare code or any link carrying it as `#j=…`. */
export function decodeInvite(text: string): Invite | null {
  const code = /(?:#j=)?([A-Za-z0-9_-]{66})$/.exec(text.trim())?.[1]
  if (!code) return null
  const bytes = unb64url(code)
  if (bytes.length !== 49 || (bytes[0] !== PERSON && bytes[0] !== GROUP)) return null
  return { publicKey: bytes.slice(1, 33), secret: bytes.slice(33), ...(bytes[0] === GROUP ? { group: true } : {}) }
}

/** Key that lets the scanner say who it is. Anyone who saw the QR has it. */
export const pairingKey = (secret: Uint8Array) => hkdf(sha256, secret, undefined, utf8ToBytes('tincan/1/pairing'), 32)

/** The long-lived key of a pair. Needs one private key, so a photo of the QR is not enough. */
export function deriveRoot(privateKey: Uint8Array, theirPublic: Uint8Array, secret: Uint8Array): Uint8Array {
  return hkdf(sha256, x25519.getSharedSecret(privateKey, theirPublic), secret, utf8ToBytes('tincan/1/root'), 32)
}

const label = (key: Uint8Array, text: string) => hmac(sha256, key, utf8ToBytes(text))

/** Where `from` posts on a given day. Without the key, two days cannot be told to be the same pair. */
export const topicFor = (key: Uint8Array, from: Role, day: number) => bytesToHex(label(key, `topic/${from}/${day}`))

/** Stable local id for a pair; never sent. */
export const pairId = (root: Uint8Array) => bytesToHex(label(root, 'id')).slice(0, 16)

/** Both screens show the same digits unless someone else answered the QR first. */
export function safetyCode(root: Uint8Array): string {
  const b = label(root, 'safety')
  const n = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0
  return String(n % 1_000_000).padStart(6, '0')
}

const PAD = 256

/** Encrypts JSON, padded so that lengths only reveal a rough size. `from` is authenticated. */
export function seal(key: Uint8Array, from: Role, value: unknown): string {
  const body = utf8ToBytes(JSON.stringify(value))
  const padded = new Uint8Array(Math.ceil((body.length + 1) / PAD) * PAD).fill(0x20)
  padded.set(body)
  const nonce = randomBytes(24)
  return b64(concatBytes(nonce, xchacha20poly1305(key, nonce, Uint8Array.of(from)).encrypt(padded)))
}

export function open<T>(key: Uint8Array, from: Role, sealed: string): T | null {
  try {
    const raw = unb64(sealed)
    const plain = xchacha20poly1305(key, raw.slice(0, 24), Uint8Array.of(from)).decrypt(raw.slice(24))
    return JSON.parse(new TextDecoder().decode(plain)) as T
  } catch {
    return null
  }
}

// ── Groups ─────────────────────────────────────────────────

/** A key pair used in one group only, so nobody can tell that two groups share a member. */
export function memberKeys(): { pk: string; sk: Uint8Array } {
  const { secretKey, publicKey } = x25519.keygen()
  return { sk: secretKey, pk: b64(publicKey) }
}
/** Any two members derive their own key from the member list; whoever introduced them cannot. */
export function memberRoot(sk: Uint8Array, theirPk: string, group: string): Uint8Array {
  return hkdf(sha256, x25519.getSharedSecret(sk, unb64(theirPk)), utf8ToBytes(group), utf8ToBytes('tincan/1/group'), 32)
}
/** For two members who want to write to each other outside the group. Both can derive it without asking. */
export function privateRoot(sk: Uint8Array, theirPk: string, group: string): Uint8Array {
  return hkdf(sha256, x25519.getSharedSecret(sk, unb64(theirPk)), utf8ToBytes(group), utf8ToBytes('tincan/1/private'), 32)
}
