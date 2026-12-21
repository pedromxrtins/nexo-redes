import type { Job } from '../../shared/permissions.ts'
import { automated, type Context } from '../access/policy.ts'
import type { Store } from '../store.ts'
export function routine(db: Store, day: string, key: Job): Context {
  const c: Context = {
    db,
    access: {
      external: false,
      profiles: ['Serviço de rotinas'],
      companyIds: [],
      unitIds: [],
      unrestricted: false,
      permissions: [],
    },
    actorId: null,
    permission: key,
    service: key,
    ip: '',
    day,
  }
  automated(c, key)
  return c
}
