import { resolve } from 'node:path'
import { restoreArchive } from './archive.ts'
import { failed, promptPassword, summary } from './prompt.ts'
try {
  const [file, dest] = process.argv.slice(2)
  if (!file || !dest) throw new Error('Uso: npm run restore -- arquivo.nexo pasta-nova')
  const result = await restoreArchive(file, dest, await promptPassword())
  summary(result)
  console.log(
    'Base verificada e restaurada em ' + resolve(dest) + '. Nenhuma sessão ou convite foi restaurado.',
  )
} catch (e) {
  failed(e)
}
