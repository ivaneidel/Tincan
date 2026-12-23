// Reads the shipped relay and STUN lists, so tests use exactly what the app uses.
import fs from 'node:fs'
export function loadDefaults() {
  const src = fs.readFileSync(new URL('../src/net/config.ts', import.meta.url), 'utf8')
  return { relays: src.match(/wss:\/\/[^']+/g), stun: src.match(/stun:[\w.-]+:\d+/g) }
}
