import { Play, Smile } from 'lucide'
import { h, icon, iconButton } from '../ui/dom'
import { t, type Key } from '../ui/i18n'
import { drawCard, matches } from './cards'
import { endingFor, endVote } from './ending'
import { endModal, fill, gameBar, type GameScreen, type Table } from './screen'
import { drawSigns } from './signs'
import { nextGame, Synced } from './sync'
import {
  allowed, answering, CLAIMS, dealHands, dealKey, move, nextDealer, nextIsDuel, nextTruco, noTruco, redeal, secureRandom, SIGNS, signsFor, speaker, teamOf, throwKings, trucoRules,
  type Call, type Move, type Said, type Sign, type Truco,
} from './truco-core'

/** Kept on this phone only: my cards for a deal and, if this phone dealt, everyone's. */
interface Secret { key: string; cards: number[] | null; deck: number[][] | null }
/** Travels apart from the shared state, straight between two phones. */
type Private = { p: 'want'; key: string } | { p: 'cards'; key: string; cards: number[] } | { p: 'signs'; key: string; signs: Sign[] }

const KING_MS = 300
const SIGN_MS = 4000
const isHand = (c: unknown): c is number[] => Array.isArray(c) && c.length === 3 && new Set(c).size === 3 && c.every(x => Number.isInteger(x) && x >= 0 && x < 40)

export function trucoScreen(o: Table): GameScreen {
  const now = () => performance.now()
  const stored = o.load() as { s?: unknown; secret?: Secret } | null
  let secret: Secret = stored?.secret && typeof stored.secret.key === 'string' ? stored.secret : { key: '', cards: null, deck: null }
  const save = () => o.save({ s: sync.state, secret })
  const sync = new Synced<Truco>(trucoRules.read(stored?.s) ?? noTruco, trucoRules,
    { others: o.others, relayed: o.relayed, send: (to, m) => void o.send(to, m) }, () => { save(); render() },
    endingFor(o, noTruco, s => ({ g: s.g, players: s.players, over: s.phase === 'over' })))
  const set = (s: Truco) => { if (s !== sync.state) { lifted = null; sync.set(s, now()) } }
  const act = (m: Move) => set(move(sync.state, seat(), m))
  const seat = () => sync.state.players.indexOf(o.me)
  const name = (i: number) => { const id = sync.state.players[i]; return id === o.me ? t('you') : o.nameOf(id) }
  const here = (i: number) => sync.state.players[i] === o.me || sync.present(sync.state.players[i], now())
  const myCards = () => (secret.key === dealKey(sync.state) ? secret.cards : null)

  // ── Dealing ──────────────────────────────────────────────
  function dealt(s: Truco): Truco {
    if (s === sync.state || s.k === sync.state.k) return s
    const deck = dealHands(s.players.length, secureRandom)
    secret = { key: dealKey(s), cards: deck[seat()], deck }
    save()
    return s
  }
  const goOn = () => set(dealt(move(sync.state, seat(), { a: 'next' })))
  let asked = 0
  function private_(from: string, m: Private) {
    const s = sync.state
    if (m.p === 'want' && m.key === secret.key && secret.deck) {
      const at = s.players.indexOf(from)
      if (at >= 0 && dealKey(s) === m.key) o.send(from, { p: 'cards', key: m.key, cards: secret.deck[at] } satisfies Private)
    } else if (m.p === 'cards' && m.key === dealKey(s) && from === s.players[s.by] && secret.key !== m.key && isHand(m.cards)) {
      secret = { key: m.key, cards: m.cards, deck: null }
      save(); render()
    } else if (m.p === 'signs' && m.key === dealKey(s) && mates(s, seat()).includes(s.players.indexOf(from)) && Array.isArray(m.signs)) {
      showSigns(s.players.indexOf(from), m.signs.filter(x => SIGNS.includes(x)).slice(0, 4))
    }
  }

  // ── Signs ────────────────────────────────────────────────
  // Sent only to the partners' phones, one by one. The others never receive anything.
  const signs = new Map<number, { list: Sign[]; until: number }>()
  const mates = (s: Truco, me: number) => (me < 0 || !s.hand || s.kind === 'pica' ? [] : s.hand.seats.filter(i => i !== me && teamOf(i) === teamOf(me)))
  const canSign = (s: Truco, me: number) => s.phase === 'play' && !!myCards() && !s.hand!.folded.includes(me) && mates(s, me).length > 0
  function showSigns(at: number, list: Sign[]) {
    signs.set(at, { list, until: now() + SIGN_MS })
    render()
  }
  function sign() {
    const s = sync.state, me = seat(), cards = myCards()
    if (!cards || !canSign(s, me)) return
    const h = s.hand!, open = h.envido.won < 0 && h.tricks.length === 1 && h.truco.level === 0
    const list = signsFor(cards, cards.filter(c => !h.tricks.some(x => x.plays.some(p => p.card === c))), open)
    for (const i of mates(s, me)) o.send(s.players[i], { p: 'signs', key: dealKey(s), signs: list } satisfies Private)
    showSigns(me, list)
  }

  // ── Fixed parts ──────────────────────────────────────────
  const bar = gameBar(o, 'Truco'), end = endModal(o, () => startWith(sync.state.players)), vote = endVote(o, sync, bar.el)
  const tally = h('div', { className: 'tally' }), felt = h('div', { className: 'felt' }), say = h('p', { className: 'turn', role: 'status' })
  const middle = h('div', { className: 'middle' }), hand = h('div', { className: 'mano' }), calls = h('div', { className: 'calls' })
  const signButton = iconButton(Smile, t('sign'), sign, 'sign')
  signButton.hidden = true
  let lifted: number | null = null, kingsFrom = 0, kingsGame = 0
  const chosen = new Set<string>()
  let choosing = false

  // ── Dealing, as seen ─────────────────────────────────────
  // Only for show: the real cards are already in place and usable while they seem to fly in.
  let feltDealt = dealKey(sync.state), handDealt = feltDealt, dealtAt = 0
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  function flyIn(cards: HTMLElement[], at: number, s: Truco, flip: boolean) {
    const N = s.players.length, from = felt.children[s.dealer]?.querySelector('.chip')?.getBoundingClientRect()
    if (!from || calm.matches) return
    const each = N === 2 ? 120 : N === 4 ? 80 : 58, turn = (at - s.dealer - 1 + N) % N
    cards.forEach((card, round) => {
      const to = card.getBoundingClientRect(), x = from.x + from.width / 2 - to.x - to.width / 2, y = from.y + from.height / 2 - to.y - to.height / 2
      // My cards may come a moment after the others were drawn; then they catch up.
      const delay = Math.max(round * 90, (round * N + turn) * each - (now() - dealtAt)), spin = (round - 1) * 50 + 140
      card.animate([{ transform: `translate(${x}px, ${y}px) rotate(${spin}deg) scale(.45)`, opacity: 0 }, { opacity: 1, offset: 0.15 }, { transform: 'none', opacity: 1 }],
        { duration: 340, delay, easing: 'cubic-bezier(.2, .7, .3, 1)', fill: 'backwards' })
      if (!flip) return
      card.classList.add('covered')
      card.animate([{ transform: 'none' }, { transform: 'rotateY(90deg)' }], { duration: 110, delay: delay + 340, easing: 'ease-in' }).onfinish = () => {
        card.classList.remove('covered')
        card.animate([{ transform: 'rotateY(90deg)' }, { transform: 'none' }], { duration: 130, easing: 'ease-out' })
      }
    })
  }
  function showDeal(s: Truco) {
    const key = dealKey(s)
    if (s.phase !== 'play' || s.k === 0) return
    const fresh = s.duel === 0 && s.hand!.tricks[0].plays.length === 0
    if (feltDealt !== key) {
      feltDealt = key; dealtAt = now()
      if (fresh) s.players.forEach((_, i) => flyIn([...felt.children[i].querySelectorAll<HTMLElement>('.plays .naipe')], i, s, false))
    }
    if (handDealt !== key && hand.children.length) {
      handDealt = key
      if (fresh) flyIn([...hand.children] as HTMLElement[], seat(), s, true)
    }
  }

  /** Redraws a part only when what it shows has changed, so taps and animations are not interrupted. */
  const drawn = new Map<HTMLElement, string>()
  const put = (el: HTMLElement, key: unknown, make: () => (Node | false | null)[]) => {
    const k = JSON.stringify(key)
    if (drawn.get(el) === k) return
    drawn.set(el, k)
    el.replaceChildren(...make().filter((x): x is Node => !!x))
  }
  const button = (text: string, onclick: () => void, kind = '', act = '') => { const b = h('button', { type: 'button', className: 'btn ' + kind, onclick }, text); b.dataset.act = act; return b }

  // ── Who plays ────────────────────────────────────────────
  function startWith(players: string[]) {
    choosing = false
    const present = players.filter(p => p === o.me || sync.present(p, now()))
    if (![2, 4, 6].includes(present.length)) { choosing = o.group; return render() }
    // Draw order at random too, or the same person would always get the first card.
    const order = present.map(p => ({ p, r: secureRandom() })).sort((a, b) => a.r - b.r).map(x => x.p)
    set(throwKings(nextGame(sync.last), order, secureRandom))
  }
  const canStart = () => {
    const s = sync.state, around = sync.here(now())
    if (choosing) return true
    return o.group && around.length > 0 && (s.g === 0 || (s.phase !== 'over' && !s.players.some(p => p !== o.me && around.includes(p))))
  }
  function lobby() {
    const all = [o.me, ...sync.here(now())]
    for (const id of [...chosen]) if (!all.includes(id)) chosen.delete(id)
    if (!lobbySeen) { all.slice(0, all.length - (all.length % 2)).forEach(p => chosen.add(p)); lobbySeen = all.length > 1 }
    const enough = [2, 4, 6].includes(chosen.size)
    say.textContent = all.length < 2 ? fill(t('gameWaitingAny'), '') : t('whoPlays')
    put(tally, 0, () => []); put(hand, 0, () => []); put(felt, ['lobby', all, [...chosen]], () => [h('div', { className: 'ticks lobby' }, ...all.map(id => {
      const box = h('input', { type: 'checkbox', checked: chosen.has(id), onchange: () => { if (box.checked) chosen.add(id); else chosen.delete(id); render() } })
      return h('label', { className: 'tick' }, box, h('span', {}, id === o.me ? t('you') : o.nameOf(id)))
    }))])
    put(calls, ['lobby', enough], () => { const b = h('button', { type: 'button', className: 'btn primary wide', disabled: !enough, onclick: () => startWith([...chosen]) }, icon(Play, 18), t('throwKings')); b.dataset.act = 'start'; return [b] })
  }
  let lobbySeen = false

  // ── Drawing ──────────────────────────────────────────────
  const WORDS: Partial<Record<Said['what'], Key>> = { envido: 'envido', real: 'real', falta: 'falta', truco: 'trucoCall', retruco: 'retruco', vale4: 'vale4', quiero: 'quiero', no: 'noQuiero', buenas: 'buenas', mazo: 'mazo' }
  const word = (x: Said) => (x.what === 'points' ? String(x.v) : t(WORDS[x.what] ?? 'quiero'))

  function render() {
    bar.refresh()
    const s = sync.state, n = now()
    if (s.phase !== 'over') end.hide()
    if (canStart()) return lobby()
    if (s.g === 0) { say.textContent = fill(t('gameWaiting'), o.peer, 'Truco'); return }
    for (const [i, x] of signs) if (x.until < n || s.phase !== 'play') signs.delete(i)
    signButton.hidden = !canSign(s, seat())
    const me = seat(), view = Math.max(0, me), N = s.players.length, us = teamOf(view), hd = s.hand
    put(tally, [s.score, us], () => [us, 1 - us].map((team, i) => h('div', { className: i ? 'them' : 'us' }, h('span', {}, N === 2 ? name(team) : t(i ? 'them' : 'us')), matches(s.score[team]), h('b', {}, String(s.score[team])))))

    // Throwing kings runs on this phone's own clock, from when it first saw the draw.
    if (s.phase === 'kings' && kingsGame !== s.g) { kingsGame = s.g; kingsFrom = n }
    const thrown = s.phase === 'kings' ? Math.min(s.kings.length, Math.floor((n - kingsFrom) / KING_MS)) : 0, kingsOver = thrown >= s.kings.length
    const playedBy = (i: number) => hd?.tricks.flatMap((x, k) => x.plays.filter(p => p.seat === i).map(p => ({ card: p.card, won: x.winner === i, k }))) ?? []
    const last = (i: number) => hd?.said.findLast(x => x.seat === i)
    put(felt, [s.g, s.k, s.duel, s.phase, thrown, hd?.tricks, hd?.folded, hd?.said.length, hd?.turn, s.note, s.players.map((_, i) => here(i)), view, [...signs].map(([i, x]) => [i, x.list])], () => [...s.players.keys()].map(i => {
      const place = (i - view + N) % N, up = playedBy(i), inHand = hd && hd.seats.includes(i) && s.phase === 'play' ? 3 - up.length : 0
      const cards = s.phase === 'kings' ? s.kings.slice(0, thrown).filter(k => k.seat === i).slice(-3).map(k => drawCard(k.card)) : up.map(p => { const c = drawCard(p.card); c.classList.toggle('won', p.won); return c })
      const bubble = s.phase === 'kings' ? undefined : last(i), turn = s.phase === 'play' && hd?.turn === i && answering(hd) === null && speaker(hd) === null
      return h('div', { className: `seat p${place} of${N} ${teamOf(i) === us ? 'ours' : 'theirs'}${turn ? ' on' : ''}${here(i) ? '' : ' off'}${hd?.folded.includes(i) || (hd && !hd.seats.includes(i)) ? ' out' : ''}` },
        h('span', { className: 'chip' }, i === s.dealer && s.k > 0 && h('i', { className: 'dealer', title: t('deal') }), name(i)),
        h('div', { className: 'plays' }, ...(cards.length ? cards : i === me || !inHand ? [] : Array.from({ length: inHand }, () => drawCard(null)))),
        signs.has(i) ? drawSigns(signs.get(i)!.list) : bubble && h('span', { className: 'bubble' }, word(bubble)))
    }).concat(middle))

    const note = s.note
    put(middle, [note, s.phase, s.kind, s.duel, kingsOver && s.phase === 'kings'], () => {
      const who = (team: number) => t(team === us ? 'us' : 'them').toLowerCase()
      const line = (what: string, x: { team: number; points: number }) => h('p', {}, t('plus').replace('{what}', what).replace('{n}', '+' + x.points).replace('{who}', who(x.team)))
      if (s.phase === 'kings' && kingsOver) return [h('p', {}, N === 2 ? (me === 0 ? t('kingsMe') : fill(t('kingsTwo'), name(0))) : fill(t('kingsDone'), [...s.players.keys()].filter(i => !(i % 2)).map(name).join(', ')))]
      if (s.phase === 'play' && s.kind === 'pica') return [h('p', { className: 'small' }, t('duel').replace('{n}', String(s.duel + 1)))]
      if (!note || (s.phase !== 'end' && s.phase !== 'over')) return []
      return [note.envido && line('Envido', note.envido), note.truco && line('Truco', note.truco),
        note.envido && !note.envido.honest && h('p', { className: 'bad' }, fill(t('lied'), name(note.envido.seat)).replace('{v}', String(note.envido.v))),
        note.cards.length > 0 && h('div', { className: 'shown' }, ...note.cards.map(c => drawCard(c)))]
    })

    // My hand and what the rules let me do. Never a hint about what the cards are worth.
    const can = allowed(s, me), cards = myCards(), mine = me >= 0 && s.k > 0 && (s.phase === 'play' || s.phase === 'show') && hd!.seats.concat(s.kind === 'pica' ? [...s.players.keys()] : []).includes(me)
    const left = mine && cards ? cards.filter(c => !hd!.tricks.some(x => x.plays.some(p => p.card === c)) || !hd!.seats.includes(me)) : []
    const duelDone = s.kind === 'pica' && me >= 0 && !hd?.seats.includes(me) && duelOf(me, s) < s.duel
    if (lifted !== null && (!left.includes(lifted) || !can.has('play'))) lifted = null
    put(hand, [left, lifted, can.has('play'), duelDone, hd?.folded.includes(me)], () => (duelDone || hd?.folded.includes(me) ? [] : left.map(c => {
      const el = drawCard(c, 'button') as HTMLButtonElement
      el.classList.toggle('up', c === lifted)
      el.classList.toggle('still', !can.has('play'))
      el.onclick = () => { if (!allowed(sync.state, seat()).has('play')) return; if (lifted === c) act({ a: 'play', card: c }); else { lifted = c; render() } }
      return el
    })))
    showDeal(s)
    say.textContent = status(s, me, can, kingsOver, mine && !cards)
    say.classList.toggle('mine', can.size > 0 && (can.has('play') || can.has('quiero') || can.has('points')))
    put(calls, [[...can], hd && nextTruco(hd), s.phase, nextDealer(s), nextIsDuel(s), kingsOver, me, !!cards, substitute(s, me)?.text, s.k, hd?.envido.claims.length], () => buttons(s, me, can, kingsOver))

    if (s.phase === 'over') {
      const order = [0, 1].sort((a, b) => s.score[b] - s.score[a]), team = (x: number) => s.players.filter((_, i) => teamOf(i) === x), names = (x: number) => team(x).map(p => (p === o.me ? t('you') : o.nameOf(p))).join(', ')
      const won = me >= 0 && teamOf(me) === order[0], title = me < 0 ? fill(t('theyWin'), names(order[0])) : N === 2 ? t(won ? 'youWin' : 'youLose') : t(won ? 'usWin' : 'themWin')
      end.show(s.g, title, order.map(x => [names(x), String(s.score[x])]), team(order[0]), sync.here(n))
    }
  }
  const duelOf = (i: number, s: Truco) => { const at = (i - s.dealer - 1 + s.players.length) % s.players.length; return at % 3 }

  function status(s: Truco, me: number, can: Set<string>, kingsOver: boolean, noCards: boolean): string {
    const h = s.hand
    if (s.phase === 'over') return ''
    if (s.phase === 'kings' && !kingsOver) return t('kingsGo')
    if (s.phase === 'kings' || s.phase === 'end') return nextDealer(s) === me ? '' : nextIsDuel(s) ? '' : fill(t('askDeal'), name(nextDealer(s)))
    if (s.phase === 'show') return fill(t('showing'), name(h!.envido.seat))
    if (noCards) return t('waitCards')
    const speaks = speaker(h!), owes = answering(h!)
    if (speaks !== null) return speaks === me ? t('yourPoints') : fill(t('theirPoints'), name(speaks))
    if (owes !== null) return can.has('quiero') ? t('answer') : t('theirAnswer')
    if (can.has('play')) return t(lifted === null ? 'yourPlay' : 'tapAgain')
    if (!h!.seats.includes(me) && s.kind === 'pica') return t('watchDuel').replace('{a}', name(h!.seats[0])).replace('{b}', name(h!.seats[1]))
    return fill(t('theirPlay'), name(h!.turn))
  }

  /** When everything waits for someone who has left, the others may go on. With two players the game just waits. */
  function substitute(s: Truco, me: number): { text: string; go: () => void } | null {
    if (me < 0 || !s.k || s.phase === 'over') return null
    const h = s.hand!, gone = (i: number) => !here(i), skip = (i: number, m: Move) => ({ text: fill(t('passFor'), name(i)), go: () => set(move(sync.state, i, m)) })
    // My own deal can be missing too, if this phone lost its storage.
    if (s.phase === 'play' && !myCards() && (gone(s.by) || s.by === me)) return { text: fill(t('redealFor'), name(s.by)), go: () => set(dealt(redeal(sync.state, me))) }
    if (s.phase === 'show') return gone(h.envido.seat) ? skip(h.envido.seat, { a: 'show', cards: [] }) : null
    if (s.phase !== 'play' || s.players.length === 2) return null
    const speaks = speaker(h), owes = answering(h)
    if (speaks !== null) return gone(speaks) ? skip(speaks, h.envido.claims.length ? { a: 'buenas' } : { a: 'points', v: 0 }) : null
    if (owes !== null) { const team = h.seats.filter(i => teamOf(i) === owes && !h.folded.includes(i)); return team.every(gone) ? skip(team[0], { a: 'no' }) : null }
    return gone(h.turn) ? skip(h.turn, { a: 'mazo' }) : null
  }

  function buttons(s: Truco, me: number, can: Set<string>, kingsOver: boolean): (Node | null)[] {
    if (me < 0) return [h('p', { className: 'muted small' }, t('watching'))]
    if ((s.phase === 'kings' && kingsOver) || s.phase === 'end') {
      const d = nextDealer(s), duel = nextIsDuel(s)
      if (d === me) return [button(t(duel ? 'nextDuel' : 'deal'), goOn, 'primary wide', 'deal')]
      return here(d) ? [] : [button(duel ? t('nextDuel') : fill(t('dealFor'), name(d)), goOn, 'wide', 'deal')]
    }
    const stand = substitute(s, me)
    if (stand) return [button(stand.text, stand.go, 'wide', 'stand')]
    // Without cards there is nothing to say yet.
    if (s.phase !== 'play' || !myCards()) return []
    if (can.has('points')) return [h('div', { className: 'claims' }, ...CLAIMS.map(v => button(String(v), () => act({ a: 'points', v }), '', 'claim'))), can.has('buenas') ? button(t('buenas'), () => act({ a: 'buenas' }), 'primary wide', 'buenas') : null]
    const raise = can.has('truco') ? button(t(WORDS[nextTruco(s.hand!)]!), () => act({ a: 'truco' }), '', 'truco') : null
    return [
      can.has('quiero') ? button(t('quiero'), () => act({ a: 'quiero' }), 'primary', 'quiero') : null, can.has('no') ? button(t('noQuiero'), () => act({ a: 'no' }), '', 'no') : null, raise,
      ...(['envido', 'real', 'falta'] as Call[]).map(c => (can.has(c) ? button(t(c), () => act({ a: 'envido', call: c }), '', c) : null)),
      can.has('mazo') ? button(t('mazo'), () => act({ a: 'mazo' }), 'quiet', 'mazo') : null,
    ]
  }

  const timer = setInterval(() => {
    const n = now(), s = sync.state, me = seat()
    sync.tick(n)
    if (!o.group && s.g === 0 && o.me === '0' && sync.here(n).length) startWith(['0', '1'])
    // Ask the dealer's phone until the cards arrive; it answers only with my own.
    if (me >= 0 && s.k > 0 && s.by !== me && (s.phase === 'play' || s.phase === 'show') && secret.key !== dealKey(s) && n - asked > 1200) { asked = n; o.send(s.players[s.by], { p: 'want', key: dealKey(s) } satisfies Private) }
    const cards = myCards()
    if (s.phase === 'show' && cards && s.hand!.envido.seat === me) act({ a: 'show', cards })
    render()
  }, 150)
  sync.tick(now())
  render()
  return {
    el: [bar.el, tally, felt, h('div', { className: 'below' }, signButton, say), hand, calls],
    receive: (from, d) => { const m = d as Private; if (m?.p) private_(from, m); else sync.receive(from, d, now()) },
    restart: () => startWith(sync.state.players),
    stop() { clearInterval(timer); vote.stop(); end.hide(); sync.leave() },
  }
}
