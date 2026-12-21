import type { Express } from 'express'
import type { Company, Pending, Person, Ticket } from '../shared/model.ts'
import { actor, admin, staff, userById } from './auth.ts'
import { assetFor, assignee, ticketFor, unitFor, workspace } from './scope.ts'
import { Store, Failure, denied, requireValue } from './store.ts'
import { refreshTasks, expireCopies } from './tasks.ts'
import {
  assetInput,
  companyInput,
  messageInput,
  param,
  taskChange,
  taskInput,
  ticketChange,
  ticketInput,
  unitInput,
  vaultInput,
} from './validation.ts'

export function updateTime(prev: number) {
  return Math.max(Date.now(), prev + 1)
}
function checkFresh(prev: number, expected?: number) {
  if (expected != null && expected !== prev)
    throw new Failure('O registro mudou. Atualize a página e confira as mudanças antes de salvar.', 409)
}
function linkAssets(
  db: Store,
  me: Person,
  ticket: Pick<Ticket, 'unitId' | 'id' | 'assigneeId'>,
  ids: number[],
) {
  db.run('DELETE FROM ticketAssets WHERE ticketId=?', ticket.id)
  for (const id of new Set(ids)) {
    if (me.role === 'client') {
      const visible = db.one('SELECT 1 FROM assets WHERE id=? AND unitId=? AND shared=1', id, me.unitId)
      if (!visible || ticket.unitId !== me.unitId) return denied()
      db.run('INSERT INTO ticketAssets VALUES(?,?)', ticket.id, id)
      continue
    }
    const { asset } = assetFor(db, me, id)
    if (asset.unitId !== ticket.unitId)
      throw new Failure('Os equipamentos devem pertencer à unidade do chamado.')
    db.run('INSERT INTO ticketAssets VALUES(?,?)', ticket.id, id)
    refreshTasks(db, id, ticket.assigneeId ?? me.id, ticket.id)
  }
}
export function installOperations(app: Express, db: Store) {
  app.get('/api/workspace', (_req, res) => {
    expireCopies(db)
    res.json(workspace(db, actor(res)))
  })
  app.post('/api/companies', (req, res) => {
    const me = admin(res),
      input = companyInput.extend({ unit: unitInput }).parse(req.body)
    const result = db.tx(() => {
      const id = db.add(
        'INSERT INTO companies(name,email,phone,doc,retention,createdAt) VALUES(?,?,?,?,?,?)',
        input.name,
        input.email,
        input.phone,
        input.doc,
        input.retention,
        Date.now(),
      )
      const unitId = db.add(
        'INSERT INTO units(companyId,name,address) VALUES(?,?,?)',
        id,
        input.unit.name,
        input.unit.address,
      )
      db.log(me.id, 'Cadastrou a empresa ' + input.name, id)
      return { id, unitId }
    })
    res.status(201).json(result)
  })
  app.put('/api/companies/:id', (req, res) => {
    const me = admin(res),
      id = param.parse(req.params.id),
      input = companyInput.parse(req.body)
    requireValue(db.one<Company>('SELECT id FROM companies WHERE id=?', id))
    db.tx(() => {
      db.run(
        'UPDATE companies SET name=?,email=?,phone=?,doc=?,retention=? WHERE id=?',
        input.name,
        input.email,
        input.phone,
        input.doc,
        input.retention,
        id,
      )
      db.log(
        me.id,
        'Atualizou a empresa · retenção para novas cópias de ' + input.retention + ' dias',
        id,
      )
    })
    res.json({ id })
  })
  app.post('/api/companies/:id/units', (req, res) => {
    const me = admin(res),
      companyId = param.parse(req.params.id),
      u = unitInput.parse(req.body)
    requireValue(db.one('SELECT id FROM companies WHERE id=?', companyId))
    const id = db.add(
      'INSERT INTO units(companyId,name,address) VALUES(?,?,?)',
      companyId,
      u.name,
      u.address,
    )
    db.log(me.id, 'Cadastrou a unidade ' + u.name, companyId)
    res.status(201).json({ id })
  })
  app.put('/api/units/:id', (req, res) => {
    const me = admin(res),
      id = param.parse(req.params.id),
      input = unitInput.parse(req.body)
    const unit = unitFor(db, me, id)
    db.run('UPDATE units SET name=?,address=? WHERE id=?', input.name, input.address, id)
    db.log(me.id, 'Atualizou a unidade ' + input.name, unit.companyId)
    res.json({ id })
  })
  app.post('/api/assets', (req, res) => {
    const me = staff(res),
      a = assetInput.parse(req.body)
    const unit = unitFor(db, me, a.unitId),
      now = Date.now()
    const id = db.tx(() => {
      const aid = db.add(
        `INSERT INTO assets(unitId,name,kind,model,ip,os,location,serial,notes,shared,configAt,updatedAt,createdAt)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        a.unitId,
        a.name,
        a.kind,
        a.model,
        a.ip,
        a.os,
        a.location,
        a.serial,
        a.notes,
        Number(a.shared),
        now,
        now,
        now,
      )
      db.log(me.id, 'Cadastrou ' + a.name, unit.companyId, aid)
      refreshTasks(db, aid, me.id)
      return aid
    })
    res.status(201).json({ id })
  })
  app.put('/api/assets/:id', (req, res) => {
    const me = staff(res),
      id = param.parse(req.params.id),
      a = assetInput.parse(req.body)
    const { asset: old, unit } = assetFor(db, me, id)
    checkFresh(old.updatedAt, a.updatedAt)
    if (old.unitId !== a.unitId)
      throw new Failure('Não é possível transferir a ficha para outra unidade.')
    const at = updateTime(old.updatedAt)
    const config =
      a.configChanged ||
      old.os !== a.os ||
      old.serial !== a.serial ||
      old.model !== a.model ||
      a.kind !== old.kind ||
      a.ip !== old.ip
    const changes = (
      [
        ['name', 'Nome'],
        ['kind', 'Categoria'],
        ['model', 'Modelo'],
        ['ip', 'IP'],
        ['os', 'Versão'],
        ['location', 'Local'],
        ['serial', 'Série'],
      ] as const
    )
      .filter(([k]) => a[k] !== old[k])
      .map(([k, label]) => label + ' de ' + (old[k] || 'vazio') + ' para ' + (a[k] || 'vazio'))
    if (a.notes !== old.notes) changes.push('Notas revisadas')
    if (Number(a.shared) !== old.shared)
      changes.push(a.shared ? 'Ficha compartilhada' : 'Compartilhamento removido')
    if (config) changes.push('Configuração alterada')
    db.tx(() => {
      db.run(
        `UPDATE assets SET name=?,kind=?,model=?,ip=?,os=?,location=?,serial=?,notes=?,shared=?,configAt=?,updatedAt=? WHERE id=?`,
        a.name,
        a.kind,
        a.model,
        a.ip,
        a.os,
        a.location,
        a.serial,
        a.notes,
        Number(a.shared),
        config ? at : old.configAt,
        at,
        id,
      )
      db.log(me.id, 'Atualizou a ficha · ' + (changes.join(' · ') || a.name), unit.companyId, id)
      refreshTasks(db, id, me.id)
    })
    res.json({ id })
  })
  app.post('/api/assets/:id/vault/view', (req, res) => {
    const me = staff(res),
      id = param.parse(req.params.id),
      { asset, unit } = assetFor(db, me, id)
    const value = requireValue(asset.vaultSeal, 'Referência não cadastrada.')
    const reference = db.decrypt('vault:' + id, value).toString()
    db.log(me.id, 'Consultou a referência do cofre', unit.companyId, id)
    res.json({ reference })
  })
  app.put('/api/assets/:id/vault', (req, res) => {
    const me = staff(res),
      id = param.parse(req.params.id),
      { asset, unit } = assetFor(db, me, id)
    const { reference } = vaultInput.parse(req.body)
    db.tx(() => {
      db.run(
        'UPDATE assets SET vaultSeal=?,updatedAt=? WHERE id=?',
        reference ? db.encrypt('vault:' + id, reference) : null,
        updateTime(asset.updatedAt),
        id,
      )
      db.log(
        me.id,
        reference ? 'Vinculou a referência do cofre' : 'Removeu a referência do cofre',
        unit.companyId,
        id,
      )
      refreshTasks(db, id, me.id)
    })
    res.json({ id })
  })
  app.post('/api/tickets', (req, res) => {
    const me = actor(res),
      d = ticketInput.parse(req.body),
      client = me.role === 'client'
    const unit = unitFor(db, me, d.unitId)
    const owner = client ? me : d.ownerId ? requireValue(userById(db, d.ownerId)) : null
    if (owner && (!owner.active || owner.role !== 'client' || owner.unitId !== unit.id))
      throw new Failure('Solicitante inválido para a unidade.')
    const who = owner?.name || d.requester || me.name
    const responsible = client ? null : d.assigneeId
    if (responsible) assignee(db, responsible, unit.companyId)
    const now = Date.now()
    const id = db.tx(() => {
      const id = db.add(
        `INSERT INTO tickets(unitId,ownerId,requester,assigneeId,title,description,impact,started,priority,status,createdAt,updatedAt)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        unit.id,
        owner?.id ?? null,
        who,
        responsible,
        d.title,
        d.description,
        d.impact,
        d.started,
        d.priority,
        'Aberto',
        now,
        now,
      )
      linkAssets(db, me, { id, unitId: unit.id, assigneeId: responsible }, d.assets)
      db.log(me.id, 'Abriu o chamado #' + id, unit.companyId, null, id)
      return id
    })
    res.status(201).json({ id })
  })
  app.patch('/api/tickets/:id', (req, res) => {
    const me = actor(res),
      id = param.parse(req.params.id),
      { ticket: t, unit } = ticketFor(db, me, id)
    const d = ticketChange.parse(req.body)
    checkFresh(t.updatedAt, d.updatedAt)
    if (
      me.role === 'client' &&
      (d.status !== 'Aberto' ||
        t.status !== 'Resolvido' ||
        d.assigneeId !== undefined ||
        d.priority ||
        d.assets)
    )
      return denied()
    const assigned = d.assigneeId === undefined ? t.assigneeId : d.assigneeId
    if (assigned && d.assigneeId !== undefined) assignee(db, assigned, unit.companyId)
    const next = d.status ?? t.status,
      at = updateTime(t.updatedAt),
      events: string[] = []
    if (next !== t.status)
      events.push(
        next === 'Aberto' && t.status === 'Resolvido'
          ? 'Chamado reaberto'
          : 'Situação alterada para ' + next.toLocaleLowerCase('pt-BR'),
      )
    if (d.priority && d.priority !== t.priority)
      events.push('Prioridade alterada para ' + d.priority.toLowerCase())
    if (assigned !== t.assigneeId)
      events.push(assigned ? 'Responsável atribuído' : 'Responsável removido')
    if (next === 'Resolvido' && next !== t.status && !d.reply)
      throw new Failure('Descreva a solução para o cliente.')
    if (d.assets) {
      const previous = db
        .all<{ assetId: number }>('SELECT assetId FROM ticketAssets WHERE ticketId=?', id)
        .map((row) => row.assetId)
      if (previous.sort().join() !== [...d.assets].sort().join())
        events.push('Equipamentos vinculados atualizados')
    }
    if (!events.length && !d.reply) throw new Failure('Nenhuma alteração selecionada.')
    db.tx(() => {
      if (d.assets) linkAssets(db, me, { ...t, assigneeId: assigned }, d.assets)
      db.run(
        'UPDATE tickets SET status=?,priority=?,assigneeId=?,updatedAt=?,closedAt=? WHERE id=?',
        next,
        d.priority ?? t.priority,
        assigned,
        at,
        next === 'Resolvido' ? (t.closedAt ?? at) : null,
        id,
      )
      const add = (kind: string, body: string) =>
        db.run(
          'INSERT INTO messages(ticketId,userId,kind,body,createdAt) VALUES(?,?,?,?,?)',
          id,
          me.id,
          kind,
          body,
          at,
        )
      if (d.reply) add('reply', d.reply)
      if (events.length) add('event', events.join(' · '))
      db.log(
        me.id,
        'Chamado #' + id + ' · ' + (events.join(' · ') || 'Resposta publicada'),
        unit.companyId,
        null,
        id,
      )
    })
    res.json({ id })
  })
  app.post('/api/tickets/:id/messages', (req, res) => {
    const me = actor(res),
      ticketId = param.parse(req.params.id),
      { ticket: t, unit } = ticketFor(db, me, ticketId)
    const d = messageInput.parse(req.body)
    if (me.role === 'client' && d.kind === 'note') return denied()
    if (t.status === 'Resolvido') throw new Failure('Reabra o chamado antes de adicionar uma mensagem.')
    const at = updateTime(t.updatedAt)
    const id = db.tx(() => {
      const id = db.add(
        'INSERT INTO messages(ticketId,userId,kind,body,createdAt) VALUES(?,?,?,?,?)',
        ticketId,
        me.id,
        d.kind,
        d.body,
        at,
      )
      const resume = me.role === 'client' && t.status === 'Aguardando cliente'
      db.run(
        'UPDATE tickets SET updatedAt=?,status=? WHERE id=?',
        at,
        resume ? 'Em atendimento' : t.status,
        ticketId,
      )
      if (resume)
        db.run(
          "INSERT INTO messages(ticketId,userId,kind,body,createdAt) VALUES(?,?,'event',?,?)",
          ticketId,
          me.id,
          'Atendimento retomado após resposta do cliente',
          at,
        )
      db.log(
        me.id,
        (d.kind === 'note' ? 'Criou uma nota interna' : 'Publicou uma resposta') + ' · #' + ticketId,
        unit.companyId,
        null,
        ticketId,
      )
      return id
    })
    res.status(201).json({ id })
  })
  app.post('/api/tasks', (req, res) => {
    const me = staff(res),
      d = taskInput.parse(req.body),
      { asset, unit } = assetFor(db, me, d.assetId)
    assignee(db, d.assigneeId, unit.companyId)
    if (d.ticketId && ticketFor(db, me, d.ticketId).unit.id !== asset.unitId)
      throw new Failure('Chamado de outra unidade.')
    const id = db.add(
      "INSERT INTO tasks(assetId,ticketId,reason,title,assigneeId,due,createdAt) VALUES(?,?,'manual',?,?,?,?)",
      asset.id,
      d.ticketId,
      d.title,
      d.assigneeId,
      d.due,
      Date.now(),
    )
    db.log(me.id, 'Criou a pendência #' + id, unit.companyId, asset.id, d.ticketId)
    res.status(201).json({ id })
  })
  app.patch('/api/tasks/:id', (req, res) => {
    const me = staff(res),
      id = param.parse(req.params.id),
      d = taskChange.parse(req.body)
    const old = requireValue(db.one<Pending>('SELECT * FROM tasks WHERE id=?', id))
    const { unit } = assetFor(db, me, old.assetId)
    if (old.reason !== 'manual' && (d.done !== undefined || d.title !== undefined))
      throw new Failure('Essa pendência é concluída ao atualizar a ficha.')
    if (d.assigneeId) assignee(db, d.assigneeId, unit.companyId)
    db.run(
      'UPDATE tasks SET title=?,assigneeId=?,due=?,doneAt=? WHERE id=?',
      d.title ?? old.title,
      d.assigneeId ?? old.assigneeId,
      d.due ?? old.due,
      d.done === undefined ? old.doneAt : d.done ? Date.now() : null,
      id,
    )
    db.log(
      me.id,
      (d.done ? 'Concluiu' : 'Atualizou') + ' a pendência #' + id,
      unit.companyId,
      old.assetId,
      old.ticketId,
    )
    res.json({ id })
  })
}
