import { jobs, type Job } from '../../shared/permissions.ts'
import { dateKey } from '../../shared/model.ts'
import { daysAfter, numberFor, type Agreement } from '../../shared/contracts.ts'
import { record } from '../access/audit.ts'
import { routine } from '../core/service.ts'
import { assertBusiness, automated, type Context } from '../access/policy.ts'
import { type Store, Failure } from '../store.ts'
import { activate, bill } from './lifecycle.ts'
import { applyChange } from './changes.ts'
import { setting, baseNotices } from './settings.ts'
import { ready, nextPeriod } from './validation.ts'
import {
  plannedChange,
  supersede,
  agreement,
  changeRef,
  move,
  effect,
  update,
  period,
  changes,
} from './repository.ts'
import { pending } from '../access/reviews.ts'
const actions: Record<Job, string> = {
  'automation.activate': 'Ativação programada',
  'automation.expire': 'Verificação de vigência',
  'automation.amendments': 'Aditivos formalizados',
  'automation.adjustments': 'Reajustes aprovados',
  'automation.renewals': 'Renovações autorizadas',
  'automation.billing': 'Cobranças recorrentes',
  'automation.notify': 'Avisos de vencimento',
}
function renew(c: Context, r: Agreement) {
  automated(c, 'automation.renewals')
  assertBusiness(
    r.terms.renewal === 'Automática' &&
      r.formal.autoAuthorized &&
      r.terms.end &&
      r.terms.end < c.day &&
      r.state === 'Ativo',
    'Renovação não autorizada.',
  )
  const t = nextPeriod(r.terms)
  ready(c, { ...r, terms: t }, true, t.start)
  const next = update(
    c,
    r,
    { terms: t, state: move(r, 'automation.renewals'), version: r.version + 1 },
    'Renovou automaticamente o período',
  )
  period(c, next, next.formal.documentId, true)
  supersede(c, next)
  effect(c, next, t.start)
  record(c)
  return next
}
function processOne(c: Context, r: Agreement, key: Job) {
  automated(c, key)
  const { db, day } = c
  if (key === 'automation.activate') {
    if (r.state !== 'Aguardando início' || !r.scheduled || r.terms.start > day) return 0
    activate(c, r)
    record(c)
    return 1
  }
  if (key === 'automation.expire') {
    if (!['Ativo', 'Suspenso'].includes(r.state) || !r.terms.end || r.terms.end >= day) return 0
    const next = update(c, r, { state: move(r, key) }, 'Vigência encerrada sem renovação')
    effect(c, next, daysAfter(r.terms.end, 1))
    record(c)
    return 1
  }
  if (key === 'automation.billing') {
    if (!r.startedOn) return 0
    return bill(c, r)
  }
  if (key === 'automation.notify') {
    const notice = setting(db, 'notices', baseNotices).value
    if (!notice.enabled || !['Ativo', 'Suspenso', 'Aguardando início'].includes(r.state)) return 0
    let created = 0
    for (const [topic, target] of [
      ['vencimento', r.terms.end],
      ['reajuste', r.terms.adjustmentDate],
    ]) {
      if (!target || !notice.days.some((d) => daysAfter(day, d) === target)) continue
      const message = numberFor(r.id) + ' · ' + topic + ' em ' + target.split('-').reverse().join('/')
      const result = db.run(
        'INSERT OR IGNORE INTO notices(contractId,topic,message,day) VALUES(?,?,?,?)',
        r.id,
        topic,
        message,
        day,
      )
      if (result.changes) {
        record(c, { event: 'Disponibilizou aviso de ' + topic, following: { target } })
        created++
      }
    }
    return created
  }
  const kind = key.slice(11)
  let changed = 0
  const list = changes(c, r).filter((v) => v.kind === kind)
  const change = plannedChange(c, r)
  if (
    change &&
    change.kind === kind &&
    change.effective <= day &&
    ['Ativo', 'Vencido'].includes(r.state)
  ) {
    assertBusiness(!pending(c, changeRef(change.id)).length, 'Existem aprovações pendentes.')
    applyChange(c, r, change)
    record(c)
    changed++
    r = agreement(c, r.id)
  }
  if (
    key === 'automation.renewals' &&
    !list.some(
      (v) =>
        v.baseRevision === r.termRevision &&
        ['Rascunho', 'Em negociação', 'Aguardando aprovação', 'Aprovado', 'Assinado'].includes(v.state),
    )
  ) {
    while (
      r.state === 'Ativo' &&
      r.terms.end &&
      r.terms.end < day &&
      r.terms.renewal === 'Automática' &&
      r.formal.autoAuthorized
    ) {
      r = renew(c, r)
      changed++
    }
  }
  return changed
}
const order: Job[] = [
  'automation.activate',
  'automation.amendments',
  'automation.adjustments',
  'automation.renewals',
  'automation.expire',
  'automation.billing',
  'automation.notify',
]
export function runDue(db: Store, day = dateKey(), force = false) {
  const results: { job: Job; count: number; errors: number }[] = []
  const dirty = !!db.one('SELECT 1 FROM routine_queue WHERE id=1')
  for (const key of order) {
    if (!force && !dirty && db.one('SELECT 1 FROM job_runs WHERE job=? AND day=?', key, day)) continue
    let ctx: Context
    try {
      ctx = routine(db, day, key)
    } catch {
      record(
        {
          db,
          day,
          actorId: null,
          permission: key,
          service: key,
          ip: '',
          access: {
            external: false,
            unrestricted: false,
            companyIds: [],
            unitIds: [],
            profiles: ['Serviço de rotinas'],
            permissions: [],
          },
        },
        { event: actions[key] },
        'Negada',
      )
      results.push({ job: key, count: 0, errors: 1 })
      continue
    }
    const ids = db.all<{ id: number }>(
      "SELECT id FROM contracts WHERE kind='contract' AND discarded=0 AND state IN ('Ativo','Suspenso','Aguardando início','Vencido','Encerrado')",
    )
    let count = 0,
      errors = 0
    for (const { id } of ids) {
      const c = { ...ctx }
      try {
        count += db.tx(() => processOne(c, agreement(c, id), key))
      } catch (e) {
        errors++
        record(
          ctx,
          {
            event: actions[key],
            contractId: id,
            companyId: c.companyId,
            units: c.units,
            reason: e instanceof Failure ? e.message : 'Falha na execução da rotina.',
          },
          'Recusada',
        )
      }
    }
    db.tx(() => {
      db.run(
        'INSERT INTO job_runs VALUES(?,?,?) ON CONFLICT(job,day) DO UPDATE SET at=excluded.at',
        key,
        day,
        Date.now(),
      )
      record(
        ctx,
        { event: actions[key], following: { day, count, errors } },
        errors ? 'Com ocorrências' : 'Concluída',
      )
    })
    results.push({ job: key, count, errors })
  }
  if (results.length) db.run('DELETE FROM routine_queue WHERE id=1')
  return results
}
export function startRoutines(db: Store) {
  function execute() {
    if (!db.one('SELECT 1 FROM contracts LIMIT 1')) return
    try {
      runDue(db)
    } catch {
      console.error('Não foi possível executar as rotinas contratuais.')
    }
  }
  execute()
  const timer = setInterval(execute, 60000)
  timer.unref()
  return () => clearInterval(timer)
}
export function jobHistory(db: Store) {
  return db
    .all<{ job: Job; day: string; at: number }>(
      'SELECT job,day,at FROM job_runs ORDER BY at DESC LIMIT 70',
    )
    .filter((r) => jobs.includes(r.job))
    .map((r) => ({ ...r, name: actions[r.job] }))
}
