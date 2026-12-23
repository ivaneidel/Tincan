import type { Bus } from '../src/net/relay'

/** In-memory relays with the faults real ones have. Each phone gets its own view. */
export class Cloud {
  private views = new Set<View>()
  private kept: { topic: string; data: string }[] = []
  posts: string[] = []
  loss = 0
  duplicate = 0
  maxDelay = 5
  constructor(private random: () => number = Math.random) {}
  view() { const v = new View(this); this.views.add(v); return v }
  forget() { this.kept = [] }
  accept(topic: string, data: string, keep: boolean) {
    this.posts.push(data)
    if (keep) this.kept.push({ topic, data })
    for (const v of this.views) this.deliver(v, topic, data)
  }
  deliver(v: View, topic: string, data: string) {
    if (this.random() < this.loss) return
    const times = this.random() < this.duplicate ? 2 : 1
    for (let i = 0; i < times; i++) setTimeout(() => v.hear(topic, data, false), this.random() * this.maxDelay)
  }
  history(v: View) { for (const k of this.kept) setTimeout(() => v.hear(k.topic, k.data, true), this.random() * this.maxDelay) }
}

export class View implements Bus {
  up = true
  total = 1
  private subs = new Map<string, { live: string[]; stored: string[]; fn: (t: string, d: string) => void }>()
  private listeners = new Set<() => void>()
  constructor(private cloud: Cloud) {}
  get connected() { return this.up ? 1 : 0 }
  subscribe(key: string, live: string[], stored: string[], fn: (t: string, d: string) => void) {
    this.subs.set(key, { live, stored, fn }); if (this.up) this.cloud.history(this)
  }
  unsubscribe(key: string) { this.subs.delete(key) }
  async publish(topic: string, data: string, keep: boolean) { if (!this.up) return false; this.cloud.accept(topic, data, keep); return true }
  onStatus(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  wake() {}
  set(up: boolean) { this.up = up; if (up) this.cloud.history(this); this.listeners.forEach(f => f()) }
  hear(topic: string, data: string, old: boolean) {
    if (!this.up) return
    for (const s of this.subs.values()) if ((old ? s.stored : [...s.live, ...s.stored]).includes(topic)) s.fn(topic, data)
  }
}
