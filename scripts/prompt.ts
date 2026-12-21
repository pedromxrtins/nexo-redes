import { emitKeypressEvents, type Key } from 'node:readline'
import type { createArchive } from './archive.ts'

function hidden(label: string) {
  const input = process.stdin
  if (!input.isTTY) throw new Error('Use um terminal interativo para digitar a senha do arquivo.')
  return new Promise<string>((resolve, reject) => {
    process.stdout.write(label)
    emitKeypressEvents(input)
    input.setRawMode(true)
    input.resume()
    let word = ''
    function track(s: string, k: Key) {
      if (k.name === 'return' || k.name === 'enter' || (k.ctrl && k.name === 'c')) {
        input.off('keypress', track)
        input.setRawMode(false)
        input.pause()
        process.stdout.write('\n')
        if (k.ctrl) reject(new Error('Operação cancelada.'))
        else resolve(word)
      } else if (k.name === 'backspace') word = word.slice(0, -1)
      else if (s && !k.ctrl && !k.meta && s >= ' ') word += s
    }
    input.on('keypress', track)
  })
}
export async function promptPassword(create = false) {
  const preset = process.env.NEXO_ARCHIVE_PASSWORD
  if (preset) return preset
  const pwd = await hidden('Senha do arquivo, sem exibição (mínimo 14 caracteres): ')
  if (create && (await hidden('Repita a senha: ')) !== pwd) throw new Error('As senhas não coincidem.')
  return pwd
}
export function summary(result: Awaited<ReturnType<typeof createArchive>>) {
  console.log(
    `Ambiente ${result.mode} · ${result.companies} empresas · ${result.assets} equipamentos · ${result.tickets} chamados · ${result.files} arquivos verificados.`,
  )
}
export function failed(e: unknown) {
  console.error(e instanceof Error ? e.message : 'Falha na operação.')
  process.exitCode = 1
}
