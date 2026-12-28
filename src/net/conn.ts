export interface PathInfo {
  family: 'IPv4' | 'IPv6' | ''
  /** Both ends used private addresses, i.e. the same local network. */
  local: boolean
}

interface Handlers {
  signal(msg: { t: 'offer' | 'answer'; sdp: string } | { t: 'cand'; list: RTCIceCandidateInit[] }): void
  open(): void
  closed(): void
  main(data: string): void
  fast(data: string): void
  /** The other side's sound. It exists from the start and stays silent until they talk. */
  sound(stream: MediaStream): void
}

/**
 * One attempt at a direct connection. It is never repaired: when it dies, a new one replaces it.
 * That keeps both sides free of half-negotiated states, which matter more here than saving a second.
 */
export class Conn {
  readonly pc: RTCPeerConnection
  readonly born = Date.now()
  readonly main: RTCDataChannel
  readonly fast: RTCDataChannel
  isOpen = false
  heard = Date.now()
  sentUpTo = 0
  private dead = false
  private described = false
  private pending: RTCIceCandidateInit[] = []
  private outbox: RTCIceCandidateInit[] = []
  private outTimer?: ReturnType<typeof setTimeout>
  private announced = false
  private audio: RTCRtpTransceiver | null = null

  constructor(readonly id: string, stun: string[], private h: Handlers) {
    this.pc = new RTCPeerConnection({ iceServers: stun.length ? [{ urls: stun }] : [], bundlePolicy: 'max-bundle' })
    // Fixed channel ids on both sides, so neither has to wait for the other to announce them.
    this.main = this.pc.createDataChannel('main', { negotiated: true, id: 0 })
    this.fast = this.pc.createDataChannel('fast', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 })
    this.main.onopen = () => { if (!this.dead) { this.isOpen = true; this.heard = Date.now(); h.open() } }
    this.main.onmessage = e => { this.heard = Date.now(); h.main(String(e.data)) }
    this.fast.onmessage = e => { this.heard = Date.now(); h.fast(String(e.data)) }
    this.main.onclose = () => this.close()
    this.pc.ontrack = e => h.sound(e.streams[0] ?? new MediaStream([e.track]))
    this.pc.onconnectionstatechange = () => { if (this.pc.connectionState === 'failed') this.close() }
    this.pc.onicecandidate = e => {
      if (!e.candidate?.candidate || !this.announced) return
      this.outbox.push(e.candidate.toJSON())
      this.outTimer ??= setTimeout(() => {
        this.outTimer = undefined
        if (!this.dead) h.signal({ t: 'cand', list: this.outbox.splice(0) })
      }, 200)
    }
  }

  /** Waits briefly so that most candidates travel inside the description, not as extra posts. */
  private async gathered() {
    if (this.pc.iceGatheringState !== 'complete') {
      await new Promise<void>(ok => {
        const t = setTimeout(ok, 700)
        this.pc.addEventListener('icegatheringstatechange', () => {
          if (this.pc.iceGatheringState === 'complete') { clearTimeout(t); ok() }
        })
      })
    }
    this.announced = true
    return this.pc.localDescription!.sdp
  }

  /** A silent audio lane is agreed on from the start, so that pressing "talk" needs no new negotiation. */
  private lane(tr: RTCRtpTransceiver | undefined) {
    if (!tr) return
    this.audio = tr
    try {
      const opus = RTCRtpReceiver.getCapabilities('audio')?.codecs.filter(c => /opus/i.test(c.mimeType))
      if (opus?.length) tr.setCodecPreferences(opus)
    } catch { /* only makes the offer shorter */ }
  }
  /** False with an older version of the app at the other end. */
  get canHear() { return this.isOpen && this.audio?.currentDirection === 'sendrecv' }
  speak(track: MediaStreamTrack | null) { this.audio?.sender.replaceTrack(track).catch(() => {}) }

  async offer() {
    this.lane(this.pc.addTransceiver('audio', { direction: 'sendrecv' }))
    await this.pc.setLocalDescription(await this.pc.createOffer())
    const sdp = await this.gathered()
    if (!this.dead) this.h.signal({ t: 'offer', sdp })
  }

  async answer(offer: string) {
    await this.describe({ type: 'offer', sdp: offer })
    const tr = this.pc.getTransceivers().find(x => x.receiver.track.kind === 'audio')
    if (tr) tr.direction = 'sendrecv'
    this.lane(tr)
    await this.pc.setLocalDescription(await this.pc.createAnswer())
    const sdp = await this.gathered()
    if (!this.dead) this.h.signal({ t: 'answer', sdp })
  }

  accept(answer: string) {
    return this.pc.signalingState === 'have-local-offer' ? this.describe({ type: 'answer', sdp: answer }) : Promise.resolve()
  }

  private async describe(d: RTCSessionDescriptionInit) {
    await this.pc.setRemoteDescription(d)
    this.described = true
    this.candidates(this.pending.splice(0))
  }

  candidates(list: RTCIceCandidateInit[]) {
    if (!this.described) { this.pending.push(...list); return }
    for (const c of list) this.pc.addIceCandidate(c).catch(() => {})
  }

  send(data: string): boolean {
    if (this.main.readyState !== 'open') return false
    try { this.main.send(data); return true } catch { return false }
  }

  sendFast(data: string): boolean {
    // Late game input is worthless: drop it instead of queueing behind older packets.
    if (this.fast.readyState !== 'open' || this.fast.bufferedAmount > 16_384) return false
    try { this.fast.send(data); return true } catch { return false }
  }

  async path(): Promise<PathInfo> {
    const none: PathInfo = { family: '', local: false }
    try {
      const stats = await this.pc.getStats()
      let pair: any
      stats.forEach((s: any) => { if (s.type === 'transport' && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId) })
      if (!pair) stats.forEach((s: any) => { if (s.type === 'candidate-pair' && (s.selected || (s.nominated && s.state === 'succeeded'))) pair = s })
      if (!pair) return none
      const a: any = stats.get(pair.localCandidateId), b: any = stats.get(pair.remoteCandidateId)
      const ip = String(b?.address ?? b?.ip ?? a?.address ?? a?.ip ?? '')
      return {
        family: ip.includes(':') ? 'IPv6' : /^\d+\./.test(ip) ? 'IPv4' : '',
        local: a?.candidateType === 'host' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|fe80|f[cd])|\.local$/i.test(ip),
      }
    } catch { return none }
  }

  close() {
    if (this.dead) return
    this.dead = true
    this.isOpen = false
    clearTimeout(this.outTimer)
    try { this.pc.close() } catch { /* already gone */ }
    this.h.closed()
  }
}
