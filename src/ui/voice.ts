import { Mic, MicOff } from 'lucide'
import type { Link } from '../net/link'
import { h, icon } from './dom'
import { t } from './i18n'

export const VOICE = 'voice'
const KEEP_MIC_MS = 20_000
const LONGEST_MS = 60_000
const REPEAT_MS = 1500

interface Person { id: string; name: string; link: Link | undefined }
interface Rooms { people(room: string): Person[] }

/**
 * Push to talk. The sound goes live over the direct lines only. It is heard while the listener has that
 * conversation, or a game in it, open: nobody's phone starts talking on its own from another screen.
 */
export class Voice {
  private room: string | null = null
  private sounds = new Map<string, HTMLAudioElement>()
  private mic: MediaStream | null = null
  private pressed = false
  private talking = false
  private release?: ReturnType<typeof setTimeout>
  private limit?: ReturnType<typeof setTimeout>
  private repeat?: ReturnType<typeof setInterval>
  private speakers = new Map<string, number>()
  private hint = ''
  private hintUntil = 0
  private buttons = new Set<HTMLButtonElement>()
  readonly pill = h('div', { className: 'talk', role: 'status', hidden: true })

  constructor(private rooms: Rooms) {
    // Phones only let a page make sound after a touch, so every touch retries what was refused.
    document.addEventListener('pointerdown', () => this.sounds.forEach(s => { if (s.paused) void s.play().catch(() => {}) }), true)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') this.up() })
    setInterval(() => this.draw(), 300)
  }

  /** The conversation on screen, or null. */
  enter(room: string | null) {
    this.up()
    this.room = room
    this.speakers.clear()
    this.hintUntil = 0
    this.buttons.clear()
    this.sounds.forEach((s, key) => { s.muted = !this.audible(key) })
    this.draw()
  }
  private audible(key: string) { return this.room !== null && key.startsWith(this.room + '|') && document.visibilityState === 'visible' }

  /** Someone's sound arrived, or was replaced by a new connection. Silent until they press the button. */
  heard(room: string, person: string, stream: MediaStream) {
    const key = `${room}|${person}`, sound = this.sounds.get(key) ?? h('audio', { autoplay: true })
    sound.setAttribute('playsinline', '')
    this.sounds.set(key, sound)
    sound.srcObject = stream
    sound.muted = !this.audible(key)
    void sound.play().catch(() => {})
  }

  /** "I am talking" notes, so that it also shows who cannot be heard. */
  note(room: string, person: string, data: unknown) {
    if (room !== this.room) return
    if ((data as { on?: unknown })?.on) this.speakers.set(person, Date.now() + REPEAT_MS * 2.5)
    else this.speakers.delete(person)
    this.sounds.forEach((s, key) => { s.muted = !this.audible(key) })
    this.draw()
  }

  button(className: string): HTMLButtonElement {
    const b = h('button', { type: 'button', className: className + ' mic', 'aria-label': t('holdToTalk'), title: t('holdToTalk'), 'aria-pressed': 'false' }, icon(Mic))
    b.addEventListener('pointerdown', e => {
      e.preventDefault()
      try { b.setPointerCapture(e.pointerId) } catch { /* a synthetic event */ }
      this.down()
    })
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(end, () => this.up())
    b.addEventListener('contextmenu', e => e.preventDefault())
    b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); this.down() } })
    b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') this.up() })
    b.addEventListener('blur', () => this.up())
    this.buttons.add(b)
    return b
  }

  private say(text: string, ms = 3500) { this.hint = text; this.hintUntil = Date.now() + ms; this.draw() }
  private around() { return this.room === null ? [] : this.rooms.people(this.room) }

  private async down() {
    if (this.pressed || this.room === null) return
    this.pressed = true
    const people = this.around()
    if (!people.some(p => p.link?.canHear)) { this.say(t(people.some(p => p.link?.route === 'direct') ? 'voiceOld' : 'voiceNoLine')); return }
    if (!this.mic) {
      if (!navigator.mediaDevices?.getUserMedia) { this.say(t('voiceNoMic')); return }
      const asked = Date.now()
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
        if (this.mic) mic.getTracks().forEach(x => x.stop()); else this.mic = mic
      } catch { this.say(t('voiceNoMic')); return }
      // The permission question ends the press, so the first time only opens the microphone.
      if (!this.pressed) { if (Date.now() - asked > 600) this.say(t('voiceReady')); this.letGo(); return }
    }
    clearTimeout(this.release)
    this.talking = true
    const track = this.mic!.getAudioTracks()[0]
    track.enabled = true
    for (const p of this.around()) p.link?.speak(track)
    this.tell(true)
    this.repeat = setInterval(() => this.tell(true), REPEAT_MS)
    this.limit = setTimeout(() => this.up(), LONGEST_MS)
    navigator.vibrate?.(12)
    this.draw()
  }

  private up() {
    this.pressed = false
    if (!this.talking) return
    this.talking = false
    clearInterval(this.repeat); clearTimeout(this.limit)
    this.mic?.getAudioTracks().forEach(x => { x.enabled = false })
    for (const p of this.around()) p.link?.speak(null)
    this.tell(false)
    this.letGo()
    this.draw()
  }
  /** Kept a little for the next press, then closed, so that the phone's microphone light goes off. */
  private letGo() {
    clearTimeout(this.release)
    this.release = setTimeout(() => { this.mic?.getTracks().forEach(x => x.stop()); this.mic = null }, KEEP_MIC_MS)
  }
  private tell(on: boolean) { for (const p of this.around()) p.link?.sendApp(VOICE, { on }) }

  private draw() {
    const now = Date.now(), people = this.around(), name = (id: string) => people.find(p => p.id === id)?.name ?? t('friend')
    for (const [id, until] of this.speakers) if (until < now) this.speakers.delete(id)
    const deaf = people.filter(p => p.link && p.link.route !== 'offline' && !p.link.canHear).map(p => p.name)
    const lines: string[] = []
    if (this.talking) lines.push(t('talking') + (deaf.length ? `. ${t('cannotHear').replace('{name}', deaf.join(', '))}` : ''))
    else if (now < this.hintUntil) lines.push(this.hint)
    for (const id of this.speakers.keys()) lines.push(t(people.find(p => p.id === id)?.link?.canHear ? 'theyTalk' : 'theyTalkFar').replace('{name}', name(id)))
    const text = lines.join('\n')
    if (this.pill.textContent !== text) this.pill.textContent = text
    this.pill.hidden = !text
    this.pill.classList.toggle('mine', this.talking)
    const usable = people.some(p => p.link?.canHear)
    for (const b of this.buttons) {
      b.classList.toggle('live', this.talking)
      b.setAttribute('aria-pressed', String(this.talking))
      const state = usable ? 'on' : 'off'
      if (b.dataset.state !== state) { b.dataset.state = state; b.replaceChildren(icon(usable ? Mic : MicOff)) }
    }
  }
}
