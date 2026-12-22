import { type Reading, type Snapshot, type Sync } from '../../shared/infra.ts'
import type { Store } from '../store.ts'
import { digest } from '../security.ts'
import { type NodeRow, type AgentRow, dataOf, policyOf, audit, nodeSql } from './repository.ts'
import { event, reconcile } from './events.ts'
import { assertBusiness } from '../access/policy.ts'

export type Version = {
  id: number
  nodeId: number
  at: number
  fingerprint: string
  version: number
  origin: string
}
export const versionColumns = 'id,nodeId,at,fingerprint,version,origin'
export function version(db: Store, nodeId: number) {
  return db.one<Version>(
    'SELECT ' + versionColumns + ' FROM nd_versions WHERE nodeId=? ORDER BY version DESC LIMIT 1',
    nodeId,
  )
}
// Mesmo formato do agente. Os campos do protocolo rejeitam o separador NUL.
export function resourceDigest(snapshot: Snapshot) {
  const items = snapshot
    .flatMap((r) => [
      r.section + '\0' + r.key + '\0',
      ...Object.entries(r.values).map(([k, v]) => [r.section, r.key, k, v].join('\0')),
    ])
    .map((x) => Buffer.from(x).toString('hex'))
    .sort()
  return digest(items.join('\n'))
}
export function snapshotOf(db: Store, id: number, nodeId: number) {
  const row = db.one<{ content: Uint8Array; version: number }>(
    'SELECT content,version FROM nd_versions WHERE nodeId=? AND id=?',
    nodeId,
    id,
  )
  return row
    ? (JSON.parse(
        db.decrypt('snapshot:' + nodeId + ':' + row.version, row.content).toString('utf8'),
      ) as Snapshot)
    : undefined
}
function storeSnapshot(db: Store, a: AgentRow, nodeId: number, t: number, value: Snapshot) {
  const prior = version(db, nodeId)
  if (prior && t <= prior.at) return
  const entries = value
    .map(({ section, key, values }) => ({
      section,
      key,
      values: Object.fromEntries(Object.entries(values).sort(([x], [y]) => x.localeCompare(y, 'en'))),
    }))
    .sort((x, y) => (x.section + '\n' + x.key).localeCompare(y.section + '\n' + y.key, 'en'))
  assertBusiness(
    new Set(entries.map((v) => v.section + '\n' + v.key)).size === entries.length,
    'Configuração com identificador duplicado.',
    400,
  )
  const raw = JSON.stringify(entries)
  const hash = digest(raw)
  if (prior?.fingerprint === hash) return
  const recent = db.one<{ id: number }>(
    "SELECT id FROM nd_jobs WHERE nodeId=? AND state='Validada' AND finishedAt>=? AND finishedAt<=? AND snapshotId=? AND json_extract(intent,'$.kind') IN ('profile','restore') AND json_extract(intent,'$.resultDigest')=? ORDER BY id DESC LIMIT 1",
    nodeId,
    t - 900000,
    t + 60000,
    prior?.id ?? 0,
    resourceDigest(entries),
  )
  const origin = recent
    ? 'Após operação #' + recent.id
    : prior
      ? 'Autoria não confirmada'
      : 'Primeira coleta'
  const n = (prior?.version ?? 0) + 1
  // O número de versão compõe o contexto autenticado e é único por equipamento.
  const context = 'snapshot:' + nodeId + ':' + n
  db.run(
    'INSERT INTO nd_versions(nodeId,at,fingerprint,version,content,origin) VALUES(?,?,?,?,?,?)',
    nodeId,
    t,
    hash,
    n,
    db.encrypt(context, raw),
    origin,
  )
  db.run(
    "UPDATE nd_jobs SET state='Cancelada',finishedAt=?,result='A configuração mudou após a proposta.' WHERE nodeId=? AND state IN ('Proposta','Autorizada') AND snapshotId IS NOT NULL",
    Date.now(),
    nodeId,
  )
  event(
    db,
    { unitId: a.unitId, agentId: a.id, nodeId },
    'Configuração',
    'Configuração v' + n + ' · ' + origin,
    prior && !recent ? 'Atenção' : 'Informação',
    null,
    t,
  )
}
function ingest(db: Store, a: AgentRow, s: Reading, now: number) {
  const {
    uid,
    observedAt: t,
    name,
    family,
    source,
    state,
    ip: seenIP,
    mac: seenMac,
    serial: seenSerial,
    snapshot,
    port,
    flows,
    ...extras
  } = s
  const existing = db.one<NodeRow>(nodeSql + ' WHERE a.id=? AND n.uid=?', a.id, uid)
  // Uma consulta sem autorização ou sem resposta preserva a identificação anterior.
  const sameSource = existing?.source === source
  const keep =
    sameSource &&
    (!seenSerial || !existing.serial || seenSerial === existing.serial) &&
    (!seenMac ||
      !existing.mac ||
      seenMac === existing.mac ||
      (!!seenSerial && seenSerial === existing.serial))
  const ip = seenIP || (keep ? existing.ip : '')
  const mac = seenMac || (keep ? existing.mac : '')
  const serial = seenSerial || (keep ? existing.serial : '')
  if (keep && state === 'unknown') {
    const cached = dataOf(existing).facts
    for (const key of ['manufacturer', 'model', 'os', 'hostname', 'firmware', 'controller'] as const) {
      if (!extras.facts[key] && cached[key]) extras.facts[key] = cached[key]
    }
  }
  const payload = JSON.stringify(snapshot ? { ...extras, configurationVerified: true } : extras)
  const nodeId =
    existing?.id ??
    db.add(
      `INSERT INTO nd_nodes(agentId,uid,name,family,source,state,ip,mac,serial,firstAt,lastAt,data,port)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      a.id,
      uid,
      name,
      family,
      source,
      state,
      ip,
      mac,
      serial,
      t,
      t,
      payload,
      port ?? '',
    )
  const saved = db.run(
    'INSERT OR IGNORE INTO nd_samples(nodeId,observedAt,receivedAt,state,metrics) VALUES(?,?,?,?,?)',
    nodeId,
    t,
    now,
    state,
    JSON.stringify(extras.metrics),
  )
  if (!saved.changes) return false
  if (flows?.length)
    db.run(
      'INSERT INTO nd_flows(nodeId,observedAt,items) VALUES(?,?,?)',
      nodeId,
      t,
      JSON.stringify(flows),
    )
  if (existing && t <= existing.lastAt) {
    if (t < existing.firstAt) db.run('UPDATE nd_nodes SET firstAt=? WHERE id=?', t, nodeId)
    return true
  }
  const target = { agentId: a.id, nodeId, unitId: a.unitId }
  if (!existing) {
    event(
      db,
      target,
      'Descoberta',
      name + ' · Novo equipamento ou sensor',
      family === 'unknown' && policyOf(a).notifyUnknown ? 'Atenção' : 'Informação',
      null,
      t,
    )
  } else {
    const prev = dataOf(existing)
    const replacement =
      (existing.serial && serial && existing.serial !== serial) ||
      (existing.mac && mac && existing.mac !== mac && (!serial || serial !== existing.serial)) ||
      existing.source !== source
    if (replacement) {
      db.run('UPDATE nd_nodes SET assetId=NULL,revision=revision+1 WHERE id=?', nodeId)
      db.run(
        "UPDATE nd_jobs SET state='Cancelada',finishedAt=?,result='Identificação alterada' WHERE nodeId=? AND state IN ('Proposta','Autorizada')",
        now,
        nodeId,
      )
      db.run(
        'UPDATE nd_secrets SET revokedAt=?,content=NULL WHERE nodeId=? AND revokedAt IS NULL',
        now,
        nodeId,
      )
      event(
        db,
        target,
        'Identidade',
        name + ' · Identificação alterada. Confirme o vínculo.',
        'Atenção',
        null,
        t,
      )
    }
    if (existing.edge === 'inferida' && port !== undefined && port !== existing.port)
      db.run('UPDATE nd_nodes SET port=?,revision=revision+1 WHERE id=?', port, nodeId)
    if (existing.state !== state)
      event(
        db,
        target,
        'Estado',
        name +
          ' · ' +
          (
            {
              up: 'Disponível',
              down: 'Indisponível',
              unknown: 'Sem dados',
              degraded: 'Degradado',
            } as const
          )[state],
        state === 'down' ? 'Crítico' : 'Informação',
        null,
        t,
      )
    if (
      family === 'link' &&
      prev.metrics.active !== undefined &&
      s.metrics.active !== undefined &&
      prev.metrics.active !== s.metrics.active
    ) {
      event(
        db,
        target,
        'Alternância',
        name + (s.metrics.active ? ' · Assumiu o tráfego' : ' · Deixou de ser o link ativo'),
        'Atenção',
        null,
        t,
      )
    }
    db.run(
      'UPDATE nd_nodes SET name=?,family=?,source=?,state=?,ip=?,mac=?,serial=?,lastAt=?,data=? WHERE id=?',
      name,
      family,
      source,
      state,
      ip,
      mac,
      serial,
      t,
      payload,
      nodeId,
    )
  }
  if (
    (ip || mac || serial) &&
    (!existing || ip !== existing.ip || mac !== existing.mac || serial !== existing.serial)
  ) {
    db.run(
      'INSERT INTO nd_addresses_log(nodeId,at,ip,mac,serial) VALUES(?,?,?,?,?)',
      nodeId,
      t,
      ip,
      mac,
      serial,
    )
    if (existing)
      event(
        db,
        target,
        'Endereçamento',
        name + ' · Endereço ou identificação atualizados',
        'Informação',
        null,
        t,
      )
  }
  if (snapshot) storeSnapshot(db, a, nodeId, t, snapshot)
  return true
}
export function checkCycle(db: Store, id: number, parentId: number | null) {
  const seen = new Set([id])
  let next = parentId
  while (next) {
    if (seen.has(next)) return false
    seen.add(next)
    next =
      db.one<{ parentId: number | null }>('SELECT parentId FROM nd_nodes WHERE id=?', next)?.parentId ??
      null
  }
  return true
}
export function telemetry(db: Store, a: AgentRow, body: Sync, now: number) {
  const cutoff = now - policyOf(a).retention * 86400000
  let stored = 0,
    expired = 0
  for (const s of body.samples.sort((a, b) => a.observedAt - b.observedAt)) {
    assertBusiness(s.observedAt <= now + 120000, 'Data da medição no futuro.', 400)
    assertBusiness(
      a.mode === 'network' ||
        (['host', 'server', 'service'].includes(s.family) &&
          ['agent', 'http', 'system', 'backup', 'docker', 'prometheus', 'redfish'].includes(s.source) &&
          !s.flows),
      'Coleta fora do tipo da instalação.',
      403,
    )
    assertBusiness(
      s.metrics.mains === undefined ||
        (s.family === 'ups' && ['ups', 'snmp', 'import', 'prometheus'].includes(s.source)),
      'Alimentação elétrica exige uma fonte apropriada.',
      400,
    )
    if (s.observedAt < cutoff) {
      expired++
      continue
    }
    if (ingest(db, a, s, now)) stored++
  }
  if (stored) {
    const rows = db.all<{
      id: number
      uid: string
      parentId: number | null
      edge: string
      parent: string | null
    }>(
      "SELECT id,uid,parentId,edge,json_extract(data,'$.parent') parent FROM nd_nodes WHERE agentId=?",
      a.id,
    )
    const index = new Map(rows.map((r) => [r.uid, r.id]))
    for (const n of rows) {
      if (n.edge !== 'inferida') continue
      const parentId = n.parent ? (index.get(n.parent) ?? null) : null
      if (n.parentId !== parentId && checkCycle(db, n.id, parentId))
        db.run('UPDATE nd_nodes SET parentId=?,revision=revision+1 WHERE id=?', parentId, n.id)
    }
  }
  if (a.version !== body.version)
    audit(
      db,
      a.unitId,
      a.id,
      null,
      'Agente',
      null,
      'Versão do agente alterada',
      a.version + ' → ' + body.version,
    )
  if (body.dropped > a.dropped)
    event(
      db,
      { unitId: a.unitId, agentId: a.id, nodeId: null },
      'Fila',
      'Limite local atingido. ' + (body.dropped - a.dropped) + ' medições descartadas.',
      'Atenção',
    )
  db.run(
    'UPDATE nd_agents SET lastAt=?,version=?,platform=?,queued=?,dropped=? WHERE id=?',
    now,
    body.version,
    body.platform,
    body.queued,
    body.dropped,
    a.id,
  )
  reconcile(db, a.unitId, now)
  return { stored, expired }
}
