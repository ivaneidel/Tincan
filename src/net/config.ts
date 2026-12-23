export interface NetConfig {
  relays: string[]
  stun: string[]
}

/** Public infrastructure nobody here runs. Checked with `node lab/probe.mjs` on 2026-12-23. */
const DEFAULTS: NetConfig = {
  relays: [
    'wss://nos.lol',
    'wss://relay.primal.net',
    'wss://nostr.mom',
    'wss://relay.snort.social',
    'wss://offchain.pub',
  ],
  stun: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'],
}

/** The test lab points the app at its own relay and STUN through localStorage. */
export function loadNetConfig(): NetConfig {
  try {
    const raw = localStorage.getItem('tincan.net')
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS
  } catch {
    return DEFAULTS
  }
}
