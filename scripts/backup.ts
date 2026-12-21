import { resolve } from 'node:path'
import { createArchive } from './archive.ts'
import { failed, promptPassword, summary } from './prompt.ts'

try {
  if (process.argv.slice(2).some((arg) => arg.startsWith('--')))
    throw new Error('Informe apenas o nome do arquivo de cópia.')
  const mode = 'private'
  const file = resolve(
    process.argv.slice(2).find((v) => !v.startsWith('--')) ||
      'copias/nexo-' + mode + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.nexo',
  )
  const result = await createArchive(
    resolve(process.env.NEXO_DATA_DIR || '.data', mode),
    file,
    await promptPassword(true),
  )
  summary(result)
  console.log('Cópia protegida em ' + file)
} catch (e) {
  failed(e)
}
