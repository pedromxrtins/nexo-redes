import { resolve } from 'node:path'
import { requestPortalStop } from '../server/control.ts'
const directory = resolve(process.env.NEXO_DATA_DIR || '.data', 'private')
const requested = requestPortalStop(directory, Number(process.env.PORT ?? 4317))
console.log(
  requested
    ? 'Encerramento do portal solicitado. As informações foram preservadas.'
    : 'Nenhum portal iniciado nesta pasta e porta.',
)
