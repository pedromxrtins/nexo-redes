import { join } from 'node:path'
import { existsSync, readFileSync, unlinkSync, watchFile, unwatchFile, writeFileSync } from 'node:fs'

// Só o processo do portal observa este marcador. O iniciador nunca finaliza outro processo por PID.
function controlPath(directory: string, port: number) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Porta inválida.')
  return join(directory, '.nexo-' + port + '.running')
}
const marker = 'Nexo · portal local\n'
export function requestPortalStop(directory: string, port: number) {
  const file = controlPath(directory, port)
  if (!existsSync(file) || readFileSync(file, 'utf8') !== marker) return false
  unlinkSync(file)
  return true
}
export function watchPortal(directory: string, port: number, stop: () => void) {
  const file = controlPath(directory, port)
  if (!existsSync(file)) writeFileSync(file, marker, { flag: 'wx', mode: 0o600 })
  else if (readFileSync(file, 'utf8') !== marker) throw new Error('Marcador do portal inválido.')
  watchFile(file, { persistent: false, interval: 750 }, (current) => {
    if (current.nlink === 0) stop()
  })
  return () => {
    unwatchFile(file)
    requestPortalStop(directory, port)
  }
}
