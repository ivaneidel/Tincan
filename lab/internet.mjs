import readline from 'node:readline'
import { startRelay, startStun } from './infra.mjs'
let relay = await startRelay(7447); await startStun(3478); await startStun(3479)
const reply = m => process.stdout.write('\u0001' + JSON.stringify(m) + '\n')
readline.createInterface({ input: process.stdin }).on('line', async l => {
  const { id, fn, args } = JSON.parse(l)
  if (fn === 'stored') return reply({ id, value: relay.log.filter(e => e.kind < 20000).length })
  if (fn === 'posts') return reply({ id, value: relay.log.length })
  if (fn === 'relay') { args[0] ? relay = await startRelay(7447) : relay.stop(); reply({ id, value: null }) }
})
reply({ id: 0 })
