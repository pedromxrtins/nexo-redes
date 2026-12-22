import { z } from 'zod'
import { id, param, assetInput } from '../validation.ts'
import { can, need, assertVersion, assertBusiness } from '../access/policy.ts'
import { requireValue } from '../store.ts'
import { safeText, type Point, type Snapshot, type Family } from '../../shared/infra.ts'
import { type InfraRegister, getNode, getAgent, log, dataOf, policyOf } from './repository.ts'
import { credentials } from './credentials.ts'
import { type Version, checkCycle, snapshotOf, versionColumns } from './telemetry.ts'
import { refreshTasks } from '../tasks.ts'
import { reconcile } from './events.ts'
import { kinds, type Kind } from '../../shared/model.ts'
const kindFor: Partial<Record<Family, Kind>> = {
  switch: 'Switch',
  host: 'Computador',
  ap: 'Ponto de acesso',
  server: 'Servidor',
  printer: 'Impressora',
  router: 'Roteador',
}
export function differences(previous: Snapshot, current: Snapshot) {
  const keyed = (arr: Snapshot) => new Map(arr.map((r) => [r.section + ' · ' + r.key, r.values]))
  const a = keyed(previous),
    b = keyed(current)
  const keys = [...new Set([...a.keys(), ...b.keys()])]
  return keys
    .filter((k) => JSON.stringify(a.get(k)) !== JSON.stringify(b.get(k)))
    .map((key) => ({ key, before: a.get(key) || null, after: b.get(key) || null }))
}
export function devicesAPI(route: InfraRegister) {
  const prefix = '/nodes/:id'
  route('get', prefix + '/history', 'infra.devices.view', (c, req) => {
    const n = getNode(c, req.params.id)
    const days = z.coerce.number().int().min(1).max(365).default(1).parse(req.query.days)
    const since = Date.now() - days * 86400000
    const p = policyOf(getAgent(c, n.agentId)),
      gap = p.heartbeat * p.misses * 1000
    const count = c.db.one<{ n: number }>(
      'SELECT count(*) n FROM nd_samples WHERE nodeId=? AND observedAt>=?',
      n.id,
      since,
    )!.n
    const stride = Math.max(1, Math.ceil(count / 3000))
    // Limitar o desenho sem descartar o início do intervalo ou ligar pontos separados por uma lacuna.
    const rows = c.db.all<Omit<Point, 'metrics' | 'gap'> & { metrics: string; gap: number }>(
      stride === 1
        ? 'SELECT observedAt,receivedAt,state,metrics,observedAt-LAG(observedAt) OVER(ORDER BY observedAt)>? gap FROM nd_samples WHERE nodeId=? AND observedAt>=? ORDER BY observedAt'
        : `WITH s AS (SELECT observedAt,receivedAt,state,metrics,ROW_NUMBER() OVER(ORDER BY observedAt) pos,
     LAG(state) OVER(ORDER BY observedAt) prev,observedAt-LAG(observedAt) OVER(ORDER BY observedAt)>? gap FROM nd_samples WHERE nodeId=? AND observedAt>=?)
    SELECT observedAt,receivedAt,state,metrics,gap FROM s WHERE pos IN (1,${count}) OR pos%${stride}=0 OR gap=1 OR state<>prev ORDER BY observedAt DESC LIMIT 6000`,
      gap,
      n.id,
      since,
    )
    if (stride > 1) rows.reverse()
    const series = rows.map(({ gap, ...v }) => ({ ...v, gap: !!gap, metrics: JSON.parse(v.metrics) }))
    return {
      series,
      count,
      addresses: c.db.all(
        'SELECT * FROM nd_addresses_log WHERE nodeId=? ORDER BY at DESC LIMIT 100',
        n.id,
      ),
      ...(can(c, 'infra.config.view')
        ? {
            versions: c.db.all(
              'SELECT ' +
                versionColumns +
                ' FROM nd_versions WHERE nodeId=? ORDER BY version DESC LIMIT 200',
              n.id,
            ),
          }
        : {}),
      ...(can(c, 'infra.secrets.manage') || can(c, 'infra.secrets.use')
        ? { credentials: credentials(c.db, n.id) }
        : {}),
    }
  })
  route('put', prefix + '/asset', 'infra.devices.link', (c, req) => {
    need(c, 'infra.devices.view')
    const n = getNode(c, req.params.id)
    assertVersion(n.revision, id.parse(req.body.revision))
    assertBusiness(!getAgent(c, n.agentId).revokedAt, 'Agente revogado.')
    const d = z
      .strictObject({
        revision: id,
        assetId: id.nullable(),
        create: z.strictObject({ name: safeText(100, 2), kind: z.enum(kinds).optional() }).optional(),
      })
      .parse(req.body)
    const now = Date.now()
    let assetId = d.assetId
    if (d.create) {
      assertBusiness(!assetId && !n.assetId, 'Já existe um vínculo.')
      const f = dataOf(n).facts
      const a = assetInput.parse({
        name: d.create.name,
        kind: d.create.kind || kindFor[n.family] || 'Outro',
        unitId: n.unitId,
        model: (f.model || '').slice(0, 90),
        os: (f.os || f.firmware || '').slice(0, 60),
        ip: n.ip,
        location: n.location,
        serial: n.serial,
      })
      if (a.serial)
        assertBusiness(
          !c.db.one('SELECT id FROM assets WHERE unitId=? AND serial=?', n.unitId, n.serial),
          'Série já cadastrada. Confirme o ativo existente.',
        )
      assetId = c.db.add(
        `INSERT INTO assets(unitId,name,kind,model,ip,os,location,serial,notes,shared,configAt,updatedAt,createdAt) VALUES(?,?,?,?,?,?,?,?,?,0,?,?,?)`,
        n.unitId,
        a.name,
        a.kind,
        a.model,
        a.ip,
        a.os,
        a.location,
        a.serial,
        'Cadastro confirmado pelo monitoramento',
        now,
        now,
        now,
      )
      refreshTasks(c.db, assetId, c.actorId)
    } else if (assetId)
      requireValue(c.db.one('SELECT id FROM assets WHERE id=? AND unitId=?', assetId, n.unitId))
    assertBusiness(assetId !== n.assetId, 'Selecione outro vínculo.')
    assertBusiness(
      !c.db.one('SELECT id FROM nd_jobs WHERE nodeId=? AND finishedAt IS NULL', n.id),
      'Encerre os planos pendentes primeiro.',
    )
    c.db.run(
      'UPDATE nd_secrets SET revokedAt=?,content=NULL WHERE nodeId=? AND revokedAt IS NULL',
      now,
      n.id,
    )
    c.db.run('UPDATE nd_nodes SET assetId=?,revision=revision+1 WHERE id=?', assetId, n.id)
    c.db.log(
      c.actorId,
      assetId ? 'Vinculou ao monitoramento' : 'Retirou vínculo de monitoramento',
      n.companyId,
      assetId ?? n.assetId,
    )
    log(
      c,
      n,
      assetId ? 'Vinculou ao inventário' : 'Desvinculou do inventário',
      assetId ? 'Ativo #' + assetId : '',
    )
    c.previous = { assetId: n.assetId }
    c.following = { assetId }
    return { id: n.id, assetId }
  })
  route('put', prefix + '/topology', 'infra.devices.map', (c, req) => {
    need(c, 'infra.devices.view')
    const n = getNode(c, req.params.id)
    assertBusiness(!getAgent(c, n.agentId).revokedAt, 'Agente revogado.')
    const d = z
      .strictObject({
        revision: id,
        parentId: id.nullable(),
        port: safeText(65),
        location: safeText(100),
      })
      .parse(req.body)
    assertVersion(n.revision, d.revision)
    if (d.parentId) {
      const p = getNode(c, d.parentId)
      assertBusiness(
        p.unitId === n.unitId && !getAgent(c, p.agentId).revokedAt && checkCycle(c.db, n.id, d.parentId),
        'Vínculo fora da unidade ou com ciclo.',
        400,
      )
    }
    c.db.run(
      "UPDATE nd_nodes SET parentId=?,edge='confirmada',port=?,location=?,revision=revision+1 WHERE id=?",
      d.parentId,
      d.port,
      d.location,
      n.id,
    )
    log(c, n, 'Confirmou conexão física', d.port)
    c.previous = { parentId: n.parentId, port: n.port, location: n.location }
    c.following = d
    reconcile(c.db, n.unitId)
    return { id: n.id }
  })
  for (const download of [true, false]) {
    route(
      'get',
      prefix + '/versions/:versionId' + (download ? '/export' : ''),
      download ? 'infra.config.export' : 'infra.config.view',
      (c, req, res) => {
        need(c, 'infra.devices.view', 'infra.config.view')
        const n = getNode(c, req.params.id)
        const row = requireValue(
          c.db.one<Version>(
            'SELECT ' + versionColumns + ' FROM nd_versions WHERE id=? AND nodeId=?',
            param.parse(req.params.versionId),
            n.id,
          ),
        )
        const snapshot = requireValue(snapshotOf(c.db, row.id, n.id))
        if (download) {
          log(c, n, 'Exportou configuração parcial autorizada', 'v' + row.version)
          res
            .attachment('nexo-' + n.id + '-v' + row.version + '.json')
            .type('application/json')
            .send(JSON.stringify({ version: row, snapshot }, null, 2))
          return
        }
        const prior = req.query.compare
          ? param.parse(req.query.compare)
          : c.db.one<{ id: number }>(
              'SELECT id FROM nd_versions WHERE nodeId=? AND version=?',
              n.id,
              row.version - 1,
            )?.id
        const before = prior ? requireValue(snapshotOf(c.db, prior, n.id)) : []
        return { version: row, snapshot, changes: differences(before, snapshot) }
      },
      'audited',
    )
  }
}
