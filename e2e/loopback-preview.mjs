/**
 * Serve one app's production build for the gate, reachable on both loopback addresses (v1360 F81).
 *
 * `vite preview --host localhost` listens on [::1] only on this machine. Firefox tries 127.0.0.1 first when it
 * opens "localhost", and on Windows a refused connection takes ~2 s before it falls back to [::1], so every
 * Firefox page load started ~2 s late (sign-in LCP 3.3 s instead of ~1.2 s). Chromium is unaffected. This relays
 * 127.0.0.1:<port> to [::1]:<port> (loopback only, nothing is exposed to the network).
 *
 *   node e2e/loopback-preview.mjs platform|simulator|planner
 */
import net from 'node:net'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { APPS, vitePreviewCommand } from './serve-builds.mjs'

const name = process.argv[2]
const app = APPS[name]
if (!app) throw new Error(`Unknown app "${name}" (use ${Object.keys(APPS).join(', ')})`)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const child = spawn(vitePreviewCommand(name), { cwd: ROOT, stdio: 'inherit', shell: true })
child.on('exit', (code) => process.exit(code ?? 0))
const stop = () => { child.kill(); process.exit(0) }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

const relay = net.createServer((socket) => {
  const upstream = net.connect({ host: '::1', port: app.port })
  socket.pipe(upstream).pipe(socket)
  const close = () => { socket.destroy(); upstream.destroy() }
  socket.on('error', close)
  upstream.on('error', close)
})
// If something already answers on 127.0.0.1 (e.g. Vite chose IPv4 here), there is nothing to relay.
relay.on('error', (e) => console.warn(`[loopback-preview] no 127.0.0.1 relay for ${name}: ${e.code || e.message}`))
relay.listen(app.port, '127.0.0.1')
