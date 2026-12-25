// Runs inside a container that has no network of its own. Builds this:
//   phone A ── carrier NAT A ──┐
//                              ├── "internet" (relay + STUN)
//   phone B ── carrier NAT B ──┘
import { execSync, spawn } from 'node:child_process'
import readline from 'node:readline'
const sh = c => execSync(c, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
const ns = (n, c) => sh(`ip netns exec ${n} ${c}`)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const t0 = Date.now(), log = m => console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${m}`)
const check = (ok, what) => { log((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) throw new Error(what) }
const same = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), what + (JSON.stringify(a) === JSON.stringify(b) ? '' : `: got ${JSON.stringify(a)}`))

function carrier(x, type) {
  const n = 'ABCDEF'.indexOf(x) + 1, nat = 'nat' + x, phone = 'phone' + x, ext = `198.51.100.${n}0`
  for (const s of [nat, phone]) { sh(`ip netns add ${s}`); ns(s, 'ip link set lo up') }
  sh(`ip link add ext${x} netns ${nat} type veth peer name up${x} netns inet`)
  sh(`ip link add int${x} netns ${nat} type veth peer name cell netns ${phone}`)
  ns('inet', `ip link set up${x} master br0 up`)
  ns(nat, `ip addr add ${ext}/24 dev ext${x}`); ns(nat, `ip link set ext${x} up`)
  ns(nat, `ip addr add 10.${n}.0.1/24 dev int${x}`); ns(nat, `ip link set int${x} up`)
  ns(phone, `ip addr add 10.${n}.0.2/24 dev cell`); ns(phone, 'ip link set cell up'); ns(phone, `ip route add default via 10.${n}.0.1`)
  ns(nat, 'sysctl -qw net.ipv4.ip_forward=1')
  ns(nat, `iptables -t nat -A POSTROUTING -o ext${x} -j MASQUERADE ${type === 'strict' ? '--random-fully' : ''}`)
  ns(nat, 'iptables -P FORWARD DROP')
  if (type === 'noudp') ns(nat, 'iptables -A FORWARD -p udp -j DROP')
  ns(nat, `iptables -A FORWARD -i int${x} -o ext${x} -j ACCEPT`)
  ns(nat, `iptables -A FORWARD -i ext${x} -o int${x} -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT`)
  ns(nat, `iptables -A INPUT -i ext${x} -m conntrack --ctstate NEW -j DROP`)
}
/** The same check a person does with Trickle ICE: one socket, two STUN ports. */
const portsSeen = x => ns('phone' + x, `node -e '
  const s=require("dgram").createSocket("udp4"),out=[];
  s.on("message",m=>{out.push(m.readUInt16BE(26)^0x2112); if(out.length==2){console.log(JSON.stringify(out));process.exit()}});
  for(const p of [3478,3479]){const q=Buffer.alloc(20);q.writeUInt16BE(1,0);q.writeUInt32BE(0x2112a442,4);s.send(q,p,"198.51.100.1")}
  setTimeout(()=>{console.log("[]");process.exit()},1500)'`)

function child(space, file, arg) {
  const p = spawn('ip', ['netns', 'exec', space, 'node', file, arg], { stdio: ['pipe', 'pipe', 'inherit'] })
  const pending = new Map(); let n = 0, up
  const ready = new Promise(r => { up = r })
  readline.createInterface({ input: p.stdout }).on('line', l => {
    if (l[0] !== '\u0001') return
    const m = JSON.parse(l.slice(1))
    if (m.id === 0) return up()
    const w = pending.get(m.id); pending.delete(m.id); m.error ? w.no(new Error(m.error)) : w.ok(m.value)
  })
  const call = (fn, ...args) => new Promise((ok, no) => { pending.set(++n, { ok, no: e => no(new Error(`${space} ${fn}: ${e.message}`)) }); p.stdin.write(JSON.stringify({ id: n, fn, args }) + '\n') })
  return { ready, do: call, kill: () => p.kill('SIGKILL') }
}

const [name] = process.argv.slice(2)
const [typeA, typeB] = { strict: ['strict', 'strict'], mixed: ['easy', 'strict'], noudp: ['noudp', 'easy'] }[name] ?? ['easy', 'easy']
let a, b, infra
const extra = []
try {
  sh('ip netns add inet'); ns('inet', 'ip link set lo up'); ns('inet', 'ip link add br0 type bridge'); ns('inet', 'ip addr add 198.51.100.1/24 dev br0'); ns('inet', 'ip link set br0 up')
  carrier('A', typeA); carrier('B', typeB)
  infra = child('inet', '/work/lab/internet.mjs', ''); await infra.ready
  for (const [x, other] of [['A', '10.2.0.2'], ['B', '10.1.0.2']]) {
    let reached = true; try { ns('phone' + x, `ping -c1 -W1 ${other}`) } catch { reached = false }
    check(!reached, `phone ${x} cannot reach the other phone's private address`)
  }
  for (const [x, type] of [['A', typeA], ['B', typeB]]) {
    const p = JSON.parse(portsSeen(x))
    check(type === 'noudp' ? !p.length : p.length === 2 && (p[0] === p[1]) === (type === 'easy'), `carrier ${x} behaves as "${type}": ports seen ${JSON.stringify(p)}`)
  }
  const net = { relays: ['ws://198.51.100.1:7447'], stun: ['stun:198.51.100.1:3478'] }
  a = child('phoneA', '/work/lab/phone.mjs', JSON.stringify({ name: 'Ana', ...net }))
  b = child('phoneB', '/work/lab/phone.mjs', JSON.stringify({ name: 'Beto', ...net }))
  await Promise.all([a.ready, b.ready])
  const link = await a.do('invite')
  await b.do('goto', 'about:blank'); await b.do('goto', link)
  await b.do('click', '.btn.primary')
  await Promise.all([a.do('wait', '.composer'), b.do('wait', '.composer')])
  log('paired')
  const both = (f, ...x) => Promise.all([a.do(f, ...x), b.do(f, ...x)])
  const talk = async (tag, n0A, n0B) => {
    for (let i = 0; i < 3; i++) { await a.do('say', `${tag}-a${i}`); await b.do('say', `${tag}-b${i}`) }
    await a.do('waitHeard', n0A + 3); await b.do('waitHeard', n0B + 3); await both('waitDelivered')
    same((await b.do('heard')).slice(-3), [0, 1, 2].map(i => `${tag}-a${i}`), `${tag}: B got A's messages in order`)
    same((await a.do('heard')).slice(-3), [0, 1, 2].map(i => `${tag}-b${i}`), `${tag}: A got B's messages in order`)
  }

  if (name === 'group') {
    // Ana also knows Caro and Dani, but Beto, Caro and Dani have never met. Dani's carrier is strict.
    const more = {}
    for (const [x, who, type] of [['C', 'Caro', 'easy'], ['D', 'Dani', 'strict']]) {
      carrier(x, type)
      const p = child('phone' + x, '/work/lab/phone.mjs', JSON.stringify({ name: who, ...net })); extra.push(p); more[who] = p; await p.ready
      await a.do('home'); const l = await a.do('invite'); await p.do('goto', 'about:blank'); await p.do('goto', l); await p.do('click', '.btn.primary'); await p.do('wait', '.composer')
    }
    const c = more.Caro, d = more.Dani, all = [a, b, c, d], each = (f, ...x) => Promise.all(all.map(p => p.do(f, ...x)))
    await a.do('makeGroup', 'Asado'); await Promise.all([b, c, d].map(p => p.do('joinGroup'))); await each('waitAll', 4); log('ok    all four see each other')
    const start = Date.now()
    for (;;) { const m = await c.do('members'); if (m.find(x => x.name === 'Beto').about.startsWith('Connected directly')) break; if (Date.now() - start > 25_000) throw new Error('Beto and Caro never connected directly'); await sleep(300) }
    log('ok    Beto and Caro, introduced by Ana, have a direct line')
    const cm = await c.do('members'), bm = await b.do('members'), dm = await d.do('members')
    same(bm.find(x => x.name === 'Caro').code, cm.find(x => x.name === 'Beto').code, 'their safety codes match')
    check(dm.filter(x => x.code).every(x => !x.about.includes('directly')), 'Dani, behind the strict carrier, reaches everyone through relays')
    for (const [i, p] of all.entries()) await p.do('say', 'hi from ' + i)
    for (const p of all) await p.do('waitHeard', 3); await each('waitDelivered'); log('ok    everyone has everything')
    await c.do('goto', 'about:blank'); await b.do('waitAll', 3, 4); await d.do('say', 'Caro will miss this'); await b.do('say', 'and this'); await b.do('waitHeard', 4)
    await c.do('goto', 'http://localhost:8000/'); await c.do('openGroup'); await c.do('waitHeard', 5); log('ok    Caro returns and catches up'); await each('waitDelivered'); await each('waitAll', 4)

    const posts = await infra.do('posts'), t = Date.now()
    await each('openGame', 'generala'); await a.do('waitText', '.turn', 'Dani'); await a.do('waitText', '.turn', 'Beto'); await a.do('waitText', '.turn', 'Caro'); await a.do('go')
    await each('botGenerala', 250); await each('waitFilled', 8); await each('stopBot'); await sleep(4000)
    const cards = await each('card'), sums = cards.map(x => [...x.sum].sort((p, q) => p - q).join())
    check(sums.every(s => s === sums[0]) && cards[0].sum.length === 4, `Generala for four, equal on every phone (${sums[0]})`)
    log(`      relay posts during it: ${(((await infra.do('posts')) - posts) / ((Date.now() - t) / 1000)).toFixed(1)} a second from all phones`)
    await each('leaveGame'); await each('openGame', 'shapes'); await a.do('waitText', '.note', 'Dani'); await a.do('waitText', '.note', 'Beto'); await a.do('waitText', '.note', 'Caro'); await a.do('click', '.ask .btn:not([hidden])')
    await Promise.all([[a, 400], [b, 500], [c, 600], [d, 150]].map(([p, ms]) => p.do('botShapes', ms)))
    await sleep(13_000); const s = await b.do('chips'); check(s.Dani >= 2 && s.Ana === 0 && s.You === 0, `Shapes: the quickest wins even though only relays reach them (${JSON.stringify(s)})`)
  } else if (typeA === 'easy' && typeB === 'easy') {
    const s = Date.now(); await both('waitRoute', 'direct'); log(`direct line up ${((Date.now() - s) / 1000).toFixed(1)}s after pairing`)
    await talk('hello', 0, 0)
    const d = await a.do('details'); log('details: ' + JSON.stringify(d))
    check(d['Network path'] === 'IPv4', 'path is IPv4 through the carriers, not a local network')
    check((await infra.do('stored')) === 0, 'no chat message touched the relay')
    const flows = ns('natA', 'conntrack -L -p udp 2>/dev/null')
    check(flows.includes('dst=198.51.100.20'), "carrier A's table shows traffic going straight to carrier B")
  } else {
    await both('waitRoute', 'relay'); await talk('fallback', 0, 0)
    await sleep(16_000)
    same(await both('route'), ['relay', 'relay'], 'still on relays after a full direct attempt')
    await talk('later', 3, 3)
    check((await infra.do('stored')) >= 12, 'messages went through the relay')
    if (name === 'mixed') {
      const posts = await infra.do('posts'), start = Date.now()
      await a.do('openGame', 'truco'); await b.do('click', '.invite:not([hidden])'); await both('botTruco', 700); await both('trucoTotal', 3, 60000); await both('stopBot'); await sleep(3500)
      const [x, y] = await both('truco'); same(x.s, y.s, `Truco over relays alone: same table on both (${x.s.score.join(' : ')})`)
      const rate = ((await infra.do('posts')) - posts) / ((Date.now() - start) / 1000); check(rate < 5, `it stays polite: ${rate.toFixed(1)} posts a second from both phones`)
    }
    if (name === 'strict') {
      const posts = await infra.do('posts'), start = Date.now()
      await a.do('openGame', 'generala'); await b.do('click', '.invite:not([hidden])'); await both('botGenerala', 700); await both('waitFilled', 4); await both('stopBot'); await sleep(3500)
      const [x, y] = await both('card'); same(x.rows, y.rows.map(r => [r[1], r[0]]), 'Generala over relays alone: same card on both')
      const rate = ((await infra.do('posts')) - posts) / ((Date.now() - start) / 1000); check(rate < 4, `it stays polite: ${rate.toFixed(1)} posts a second from both phones`)
      await both('leaveGame'); await a.do('openGame', 'shapes'); await b.do('click', '.invite:not([hidden])'); await a.do('botShapes', 100); await b.do('botShapes', 300)
      await sleep(14_000); const s = await a.do('score'); check(s[0] >= 2 && s[1] === 0, `Shapes over relays alone: the quicker phone leads ${s.join(' : ')}`)
    }
  }

  if (name === 'handover') {
    // A new cell tower: new private address, new public address, every NAT mapping lost.
    ns('natA', 'ip addr flush dev extA'); ns('natA', 'ip addr add 198.51.100.77/24 dev extA'); ns('natA', 'conntrack -F')
    ns('phoneA', 'ip addr flush dev cell'); ns('natA', 'ip addr add 10.9.0.1/24 dev intA'); ns('phoneA', 'ip addr add 10.9.0.2/24 dev cell'); ns('phoneA', 'ip route replace default via 10.9.0.1')
    log('phone A changed address'); const s = Date.now()
    await talk('moved', 3, 3); log(`messages flowing again after ${((Date.now() - s) / 1000).toFixed(1)}s`)
    for (const end = Date.now() + 40_000; ;) {
      const direct = (await both('route')).every(r => r === 'direct')
      const flows = direct ? ns('natB', 'conntrack -L -p udp 2>/dev/null') : ''
      if (flows.includes('dst=198.51.100.77')) break
      if (Date.now() > end) throw new Error('no direct line to the new address')
      await sleep(300)
    }
    log(`direct again, to the new address, after ${((Date.now() - s) / 1000).toFixed(1)}s`)
    await talk('settled', 6, 6)
  }
  if (name === 'pong') {
    // A known amount of trouble on both carriers: 40 ms each way, some jitter, 4% loss.
    for (const x of ['A', 'B']) ns('nat' + x, `tc qdisc add dev ext${x} root netem delay 40ms 4ms loss 4%`)
    await a.do('openGame', 'pong'); await b.do('wait', '.invite:not([hidden])'); log('ok    B is told that A is waiting'); await b.do('click', '.invite')
    await both('waitPoints', 3); await sleep(5500)
    const [pa, pb] = await both('readPong'); log('A ' + JSON.stringify(pa)); log('B ' + JSON.stringify(pb))
    for (const p of [pa, pb]) { check(p.rtt >= 74 && p.rtt <= 100, `shows ${p.rtt} ms for a line built with 80 ms`); check(p.loss > 0.5 && p.loss < 10, `shows ${p.loss}% lost for a line that loses 4%`) }
    const total = Math.max(pa.score[0] + pa.score[1], pb.score[0] + pb.score[1]); check(total >= 3, 'points are being played')
    // The dead line must end the wait, not the game.
    ns('natA', 'iptables -I FORWARD -j DROP'); await sleep(2500)
    const cut = await a.do('readPong'); check(cut.note.length > 0, `pauses when the line drops: "${cut.note}"`)
    ns('natA', 'iptables -D FORWARD 1'); await sleep(4000)
    const [qa, qb] = await both('readPong')
    check(qa.score[0] >= cut.score[0] && qa.score[1] >= cut.score[1] && !qa.note.includes('Waiting') && !qb.note.includes('Waiting'), 'resumes with the score kept')
  }
  if (name === 'tunnel') {
    ns('natA', 'iptables -I FORWARD -j DROP'); log('phone A lost signal')
    for (let i = 0; i < 3; i++) { await a.do('say', `dark-a${i}`); await b.do('say', `dark-b${i}`) }
    await sleep(14_000)
    same((await a.do('marks')).slice(-3), Array(3).fill('queued'), 'A shows its messages as waiting')
    ns('natA', 'iptables -D FORWARD 1'); const s = Date.now(); log('signal is back')
    await a.do('waitHeard', 6, 45000); await b.do('waitHeard', 6, 45000); log(`caught up ${((Date.now() - s) / 1000).toFixed(1)}s after the signal returned`)
    same((await b.do('heard')).slice(-3), [0, 1, 2].map(i => `dark-a${i}`), "B has A's messages once, in order")
    same((await a.do('heard')).slice(-3), [0, 1, 2].map(i => `dark-b${i}`), "A has B's messages once, in order")
    await both('waitRoute', 'direct', 45000); log(`direct again after ${((Date.now() - s) / 1000).toFixed(1)}s`)
  }
  if (name === 'norelay') {
    await infra.do('relay', false); log('the relay went down')
    await talk('alone', 3, 3); await sleep(12_000)
    same(await both('route'), ['direct', 'direct'], 'the direct line does not need the relay')
    await talk('still', 6, 6)
    await infra.do('relay', true)
  }
  if (name === 'closed') {
    await b.do('goto', 'about:blank'); log('B closed the app')
    await a.do('waitRoute', 'offline', 30000); log('A sees B leave')
    for (let i = 0; i < 3; i++) await a.do('say', `while-away${i}`)
    await sleep(1500); same((await a.do('marks')).slice(-3), Array(3).fill('sent'), 'A shows them as sent, not delivered')
    await b.do('goto', 'http://localhost:8000/'); await b.do('click', '.contact'); await b.do('waitHeard', 6)
    same((await b.do('heard')).slice(-3), [0, 1, 2].map(i => `while-away${i}`), 'B reopens and has them, in order')
    await a.do('waitDelivered'); await both('waitRoute', 'direct'); log('delivered marks and the direct line are back')
  }
  same((await Promise.all([a, b, ...extra].map(p => p.do('errors')))).flat(), [], 'no page errors')
  console.log(`PASS ${name}`)
} catch (e) {
  console.log(`FAILED ${name}: ${e.message}`)
  try { log('routes: ' + await Promise.all([a.do('route'), b.do('route')])) } catch { /* not that far */ }
  process.exitCode = 1
} finally { a?.kill(); b?.kill(); extra.forEach(p => p.kill()); infra?.kill(); process.exit() }
