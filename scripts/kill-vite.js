import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const vitePaths = ['.bin/vite', 'vite/bin/vite.js'].map((entry) => (
  fileURLToPath(new URL(`../node_modules/${entry}`, import.meta.url))
))
const processes = execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' })
let stopped = 0

for (const line of processes.split('\n')) {
  const match = line.match(/^\s*(\d+)\s+(?:\S*\/)?node\s+(.+)$/)
  if (!match) continue

  const [, pid, command] = match
  const vitePath = vitePaths.find((entry) => command === entry || command.startsWith(`${entry} `))
  if (!vitePath) continue

  const subcommand = command.slice(vitePath.length).trim().split(/\s+/)[0]
  if (subcommand === 'build' || subcommand === 'optimize') continue

  try {
    process.kill(Number(pid), 'SIGTERM')
    stopped += 1
  } catch (error) {
    if (error.code !== 'ESRCH') throw error
  }
}

console.log(stopped ? `Stopped Vite servers: ${stopped}` : 'No Vite servers are running for this project.')
