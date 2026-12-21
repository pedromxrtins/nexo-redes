import { resolveAccess } from './access/policy.ts'
import type { Express } from 'express'
import { z } from 'zod'
import { rentalStates, type Rental } from '../shared/model.ts'
import { Store, Failure, denied, requireValue } from './store.ts'
import { admin } from './auth.ts'
import { line, body, id, day, param } from './validation.ts'

export function installRentals(app: Express, db: Store) {
  app.use(['/api/kits', '/api/rentals'], (_req, res, next) => {
    if (!resolveAccess(db, admin(res)).unrestricted || !db.options.rentalsEnabled) return denied()
    next()
  })
  const kit = z.object({ name: line(100, 2), serial: line(100, 2), notes: body(1000).default('') })
  app.post('/api/kits', (req, res) => {
    const d = kit.parse(req.body)
    const newId = db.add('INSERT INTO kits(name,serial,notes) VALUES(?,?,?)', d.name, d.serial, d.notes)
    db.log(admin(res).id, 'Cadastrou kit #' + newId)
    res.status(201).json({ id: newId })
  })
  app.patch('/api/kits/:id', (req, res) => {
    const k = param.parse(req.params.id),
      d = kit.extend({ active: z.boolean() }).parse(req.body)
    requireValue(db.one('SELECT * FROM kits WHERE id=?', k))
    if (
      !d.active &&
      db.one("SELECT id FROM rentals WHERE kitId=? AND status IN ('Reservado','Retirado')", k)
    )
      throw new Failure('Resolva as reservas abertas antes de desativar o kit.')
    db.run(
      'UPDATE kits SET name=?,serial=?,notes=?,active=? WHERE id=?',
      d.name,
      d.serial,
      d.notes,
      Number(d.active),
      k,
    )
    db.log(admin(res).id, 'Atualizou kit #' + k)
    res.json({ id: k })
  })
  app.post('/api/rentals', (req, res) => {
    const d = z
      .object({
        kitId: id,
        customer: line(90, 2),
        phone: line(35).default(''),
        start: day,
        end: day,
        cents: z.int().min(0).max(99999999),
      })
      .parse(req.body)
    if (d.end < d.start) throw new Failure('A devolução precisa ser no dia da retirada ou depois.')
    const newId = db.tx(() => {
      requireValue(
        db.one('SELECT id FROM kits WHERE id=? AND active=1', d.kitId),
        'Kit indisponível.',
        409,
      )
      if (
        db.one(
          "SELECT 1 FROM rentals WHERE kitId=? AND status IN ('Reservado','Retirado') AND start<=? AND end>=?",
          d.kitId,
          d.end,
          d.start,
        )
      )
        throw new Failure('Este kit já tem uma reserva nesse período, incluindo o dia da devolução.', 409)
      const k = db.add(
        "INSERT INTO rentals(kitId,customer,phone,start,end,cents,status,createdAt) VALUES(?,?,?,?,?,?,'Reservado',?)",
        d.kitId,
        d.customer,
        d.phone,
        d.start,
        d.end,
        d.cents,
        Date.now(),
      )
      db.log(admin(res).id, 'Reservou o kit #' + d.kitId + ' · reserva #' + k)
      return k
    })
    res.status(201).json({ id: newId })
  })
  app.patch('/api/rentals/:id', (req, res) => {
    const rentalId = param.parse(req.params.id)
    const d = z
      .object({
        status: z.enum(rentalStates).optional(),
        paid: z.boolean().optional(),
        notes: body(1000).optional(),
      })
      .parse(req.body)
    const r = requireValue(db.one<Rental>('SELECT * FROM rentals WHERE id=?', rentalId))
    const allowed =
      r.status === 'Reservado' ? ['Retirado', 'Cancelado'] : r.status === 'Retirado' ? ['Devolvido'] : []
    if (d.status && !allowed.includes(d.status))
      throw new Failure('Mudança de situação indisponível para esta reserva.', 409)
    if (
      d.status === 'Retirado' &&
      db.one("SELECT id FROM rentals WHERE kitId=? AND status='Retirado'", r.kitId)
    )
      throw new Failure('Kit ainda não devolvido.', 409)
    if (d.status && !d.notes) throw new Failure('Informe a vistoria ou o motivo da alteração.')
    db.run(
      'UPDATE rentals SET paid=?,status=?,checkout=?,inspection=? WHERE id=?',
      d.paid === undefined ? r.paid : Number(d.paid),
      d.status || r.status,
      d.status === 'Retirado' ? d.notes! : r.checkout,
      d.status === 'Devolvido' || d.status === 'Cancelado' ? d.notes! : r.inspection,
      rentalId,
    )
    db.log(
      admin(res).id,
      'Atualizou reserva #' + rentalId + ' · ' + (d.status ?? 'registro de pagamento'),
    )
    res.json({ id: rentalId })
  })
}
