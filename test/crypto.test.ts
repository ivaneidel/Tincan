import { expect, test } from 'vitest'
import { createInvite, decodeInvite, deriveRoot, encodeInvite, open, safetyCode, seal, topicFor, unb64 } from '../src/net/crypto'

test('an invite survives the QR, bare or as a link', () => {
  for (let i = 0; i < 50; i++) {
    const inv = createInvite(), code = encodeInvite(inv)
    for (const text of [code, `https://example.org/app/#j=${code}`, ` ${code}\n`]) {
      expect(decodeInvite(text)).toEqual({ publicKey: inv.publicKey, secret: inv.secret })
    }
  }
})
test('other QR codes are rejected', () => {
  for (const t of ['', 'https://example.org', 'WIFI:S:home;;', 'A'.repeat(66), 'A'.repeat(300)]) expect(decodeInvite(t)).toBeNull()
})
test('both sides derive one key; someone with only the QR does not', () => {
  const a = createInvite(), b = createInvite(), thief = createInvite()
  const root = deriveRoot(a.privateKey, b.publicKey, a.secret)
  expect(deriveRoot(b.privateKey, a.publicKey, a.secret)).toEqual(root)
  expect(deriveRoot(thief.privateKey, a.publicKey, a.secret)).not.toEqual(root)
  expect(safetyCode(root)).toMatch(/^\d{6}$/)
})
test('sealed data opens only with the right key, sender and bytes', () => {
  const key = createInvite().privateKey, sealed = seal(key, 0, { hi: 'ñandú' })
  expect(open(key, 0, sealed)).toEqual({ hi: 'ñandú' })
  expect(open(key, 1, sealed)).toBeNull()
  expect(open(createInvite().privateKey, 0, sealed)).toBeNull()
  expect(open(key, 0, sealed.slice(0, -8) + 'AAAAAAA=')).toBeNull()
  expect(open(key, 0, 'not base64!')).toBeNull()
})
test('short messages are the same length on the wire', () => {
  const key = createInvite().privateKey
  expect(unb64(seal(key, 0, 'a')).length).toBe(unb64(seal(key, 0, 'a'.repeat(200))).length)
})
test('topics differ by day and direction', () => {
  const key = createInvite().privateKey
  expect(new Set([topicFor(key, 0, 1), topicFor(key, 0, 2), topicFor(key, 1, 1)]).size).toBe(3)
})
