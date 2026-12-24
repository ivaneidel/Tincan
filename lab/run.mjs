// node lab/run.mjs [scenario…]   Needs Docker. Runs four at a time; about a minute in all.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url))
const all = ['group', 'easy', 'strict', 'mixed', 'noudp', 'handover', 'tunnel', 'norelay', 'closed', 'pong']
const queue = process.argv.length > 2 ? process.argv.slice(2) : [...all]
let failed = 0
const one = name => new Promise(done => {
  const box = `tincan-${name}-${process.pid}`
  const p = spawn('docker', ['run', '--rm', '--init', '--name', box, '--network', 'none', '--privileged', '-v', `${root}lab:/work/lab:ro`, '-v', `${root}dist:/work/dist:ro`, 'tincan-lab', 'node', '/work/lab/scenario.mjs', name])
  let out = ''; p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { out += d })
  const limit = setTimeout(() => { out += 'FAILED: took over 2 minutes\n'; spawn('docker', ['kill', box]) }, 120_000)
  p.on('close', code => { clearTimeout(limit); if (code !== 0) failed++; console.log(`── ${name}\n${out}`); done() })
})
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await one(queue.shift()) }))
console.log(failed ? `${failed} scenario(s) failed` : 'All scenarios passed'); process.exit(failed ? 1 : 0)
