import { useState } from 'react'
import { z } from 'zod'
import { FileJson, ShieldCheck } from 'lucide-react'
import { type Agent, safeText } from '../../shared/infra.ts'
import { saveFile, text, usePortal } from '../portal.tsx'
import { useCan } from '../business/ui.tsx'
import { FormModal, Field, Info } from '../ui.tsx'
import { titleOf } from './common.tsx'

function url(raw: string, onlyOrigin = false) {
  let item: URL
  try {
    item = new URL(raw)
  } catch {
    throw new Error('Confira os endereços HTTPS da coleta.')
  }
  if (
    item.protocol !== 'https:' ||
    item.username ||
    item.password ||
    item.search ||
    item.hash ||
    (onlyOrigin && item.pathname !== '/')
  )
    throw new Error(
      'Use HTTPS sem credenciais, parâmetros ou fragmentos. Para o roteador, informe somente a origem.',
    )
  return onlyOrigin ? item.origin : item.href
}
function label(s: string) {
  if (
    !safeText(72, 1).safeParse(s).success ||
    new TextEncoder().encode(s).length > 98 ||
    s.replace(/\s+/g, ' ') !== s
  )
    throw new Error('Use um nome curto sem credenciais ou endereços de acesso.')
  return s
}
function ipv4(raw: string) {
  if (!z.ipv4().safeParse(raw).success) throw new Error('Confira o IPv4 de cada origem e gateway.')
  return raw
}
function subnets(value: string) {
  const items = [...new Set(value.split(/[\s,]+/).filter(Boolean))]
  if (!items.length || items.length > 32)
    throw new Error('Informe entre 1 e 32 redes autorizadas no formato CIDR.')
  for (const cidr of items) {
    const [ip, mask] = cidr.split('/'),
      bits = Number(mask)
    if (!z.cidrv4().safeParse(cidr).success || !Number.isInteger(bits) || String(bits) !== mask)
      throw new Error('Confira cada rede e prefixo. Exemplo válido 192.168.1.0/24.')
    const parts = ip.split('.').map(Number)
    const base =
      parts[0] === 10
        ? 8
        : parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31
          ? 12
          : parts[0] === 192 && parts[1] === 168
            ? 16
            : 33
    const address = parts.reduce((v, n) => v * 256 + n, 0)
    if (bits < base || address % 2 ** (32 - bits) !== 0)
      throw new Error(
        'Use apenas o endereço de uma rede IPv4 privada autorizada. Exemplo válido 192.168.1.0/24.',
      )
  }
  return items
}
function build(input: FormData, agent: Agent) {
  const read = (name: string) => text(input, name)
  const targets: object[] = []
  const network = agent.mode === 'network'
  if (network && input.has('router')) {
    targets.push({
      uid: 'borda',
      name: label(read('name')),
      type: 'routeros',
      family: 'router',
      address: url(read('address'), true),
      ip: read('ip') ? ipv4(read('ip')) : undefined,
      credential: read('credential'),
      timeout: 12,
    })
    const sources = new Set<string>(),
      gateways = new Set<string>()
    for (let i = 1; i <= Number(read('links')); i++) {
      const sourceIP = ipv4(read('local' + i))
      const gateway = read('gateway' + i)
      if (!z.ipv4().safeParse(gateway).success && !/^[a-zA-Z][\w.@-]{0,62}$/.test(gateway))
        throw new Error('Use o IP do gateway ou o identificador da interface de saída.')
      if (sources.has(sourceIP) || gateways.has(gateway))
        throw new Error('Cada link precisa de uma origem e de um gateway próprios para a prova.')
      sources.add(sourceIP)
      gateways.add(gateway)
      targets.push({
        uid: 'wan' + i,
        name: label(read('name' + i)),
        type: 'http',
        family: 'link',
        parent: 'borda',
        port: label(read('port' + i)),
        address: url(read('probe')),
        sourceIP,
        timeout: 9,
        tags: { router: 'borda', gateway },
      })
    }
  }
  if (!network && input.has('backup')) {
    const address = read('file')
    if (
      !/^(?:[A-Za-z]:\\[^\\]|\/[^/])/.test(address) ||
      /[\x00-\x1f*?]/.test(address) ||
      address.split(/[\\/]/).includes('..')
    )
      throw new Error('Informe um único arquivo local com caminho absoluto.')
    const check = input.has('check')
    if (check && !address.toLowerCase().endsWith('.zip'))
      throw new Error('O ensaio de integridade exige uma cópia em formato ZIP.')
    targets.push({
      uid: 'backup',
      name: 'Backup local',
      type: 'backup',
      family: 'service',
      address,
      parent: 'self',
      tags: { maxHours: read('hours') },
      ...(check
        ? {
            profiles: [
              { id: 'conferir-zip', kind: 'verify-zip', title: 'Conferir integridade da cópia ZIP' },
            ],
          }
        : {}),
    })
  }
  const key = read('publicKey')
  if (key && !/^[A-Za-z0-9_-]{43}$/.test(key))
    throw new Error('Confirme a chave pública de atualização no guia do agente.')
  return {
    ...(key ? { release: { directory: 'portal', publicKey: key } } : {}),
    queueMB: Number(read('size')),
    inventory: input.has('inventory'),
    software: input.has('software'),
    neighbors: network && input.has('neighbors'),
    ...(network && input.has('neighbors') ? { neighborNetworks: subnets(read('neighborNetworks')) } : {}),
    ...(input.has('report') && !network ? { endpointReportSeconds: 3600 } : {}),
    targets,
  }
}
export function CollectionForm({ agent: a }: { agent: Agent }) {
  const p = usePortal(),
    can = useCan()
  const [neighbors, showNeighbors] = useState(false),
    [router, showRouter] = useState(false),
    [backup, showBackup] = useState(false),
    [links, count] = useState(2)
  const network = a.mode === 'network'
  const where = a.platform.startsWith('linux')
    ? '/var/lib/nexo-agent'
    : a.platform.startsWith('windows')
      ? '%ProgramData%\\TechPF\\NexoAgent\\state'
      : 'a pasta de estado do agente'
  return (
    <FormModal
      title="Configurar coleta"
      description={a.name + ' · ' + titleOf(p, a.unitId)}
      wide
      submit="Baixar agent.json"
      onSave={async (fd) => {
        const cfg = build(fd, a)
        saveFile(
          'agent.json',
          new Blob([JSON.stringify(cfg, null, 2) + '\n'], { type: 'application/json' }),
        )
        p.toast('Arquivo gerado. Confira o conteúdo antes de instalar no agente.')
      }}
    >
      <div className="wide">
        <Info icon={FileJson}>
          O arquivo é gerado neste navegador. Revise os coletores e preserve os ajustes locais antes de
          salvar em <strong>{where}</strong>. A coleta muda no próximo ciclo.
        </Info>
      </div>
      <Field label="Fila local (MiB)">
        <input type="number" min="4" max="1024" required name="size" defaultValue="64" />
      </Field>
      <div className="nd-stack">
        <label className="nd-check">
          <input type="checkbox" name="inventory" />
          Inventariar hardware e interfaces
        </label>
        <label className="nd-check">
          <input type="checkbox" name="software" />
          Listar programas instalados
        </label>
        {network ? (
          <label className="nd-check">
            <input
              type="checkbox"
              name="neighbors"
              checked={neighbors}
              onChange={(e) => showNeighbors(e.target.checked)}
            />
            Ler vizinhos do cache local
          </label>
        ) : (
          <label className="nd-check">
            <input type="checkbox" name="report" />
            Ler endpoint-status.json válido por uma hora
          </label>
        )}
      </div>
      {network && neighbors && (
        <Field
          full
          label="Sub-redes privadas autorizadas"
          hint="Somente registros do cache local dentro destas redes. Separe os blocos CIDR por vírgula."
        >
          <input
            required
            placeholder="192.168.1.0/24, 10.60.0.0/16"
            name="neighborNetworks"
            maxLength={640}
          />
        </Field>
      )}
      {network ? (
        <>
          <label className="nd-check wide">
            <input
              name="router"
              type="checkbox"
              checked={router}
              onChange={(e) => showRouter(e.target.checked)}
            />
            Monitorar MikroTik e provedores
          </label>
          {router && (
            <>
              <Field label="Nome do roteador">
                <input required name="name" maxLength={72} defaultValue="MikroTik da unidade" />
              </Field>
              <Field label="Origem HTTPS do RouterOS 7">
                <input type="url" required name="address" placeholder="https://roteador.exemplo.test" />
              </Field>
              <Field label="IPv4 de gestão" hint="Opcional">
                <input name="ip" placeholder="192.0.2.1" />
              </Field>
              <Field label="Acesso de leitura">
                <select name="credential">
                  <option value="leitura-roteador">Cofre local · leitura-roteador</option>
                  <option value="portal">Portal · autorizar a cada leitura</option>
                </select>
              </Field>
              <Field label="Provedores">
                <select name="links" value={links} onChange={(e) => count(Number(e.target.value))}>
                  <option value="0">Somente o roteador</option>
                  <option value="1">Um link</option>
                  <option value="2">Principal e reserva</option>
                </select>
              </Field>
              {links > 0 && (
                <Field label="Destino HTTPS para as provas">
                  <input
                    type="url"
                    required
                    name="probe"
                    placeholder="https://sonda.exemplo.test/status"
                  />
                </Field>
              )}
              {Array.from({ length: links }, (_, idx) => {
                const i = idx + 1
                return (
                  <fieldset key={i} className="wide nd-profile">
                    <legend>{i === 1 ? 'Principal' : 'Reserva'}</legend>
                    <Field label={'Nome do link ' + i}>
                      <input
                        required
                        name={'name' + i}
                        maxLength={72}
                        defaultValue={i === 1 ? 'Link principal' : 'Link de reserva'}
                      />
                    </Field>
                    <Field label={'Porta ' + i}>
                      <input required name={'port' + i} maxLength={45} defaultValue={'ether' + i} />
                    </Field>
                    <Field label={'IPv4 de origem ' + i}>
                      <input required name={'local' + i} placeholder={'192.0.2.2' + i} />
                    </Field>
                    <Field label={'Gateway ' + i}>
                      <input
                        required
                        name={'gateway' + i}
                        placeholder={i === 1 ? '198.51.100.1' : '203.0.113.1'}
                      />
                    </Field>
                  </fieldset>
                )
              })}
              <div className="wide">
                <Info icon={ShieldCheck}>
                  Configure a credencial em separado. Cada IP de origem deve existir no agente e ter rota
                  exclusiva pelo provedor correspondente. O arquivo mantém o MikroTik em leitura.
                </Info>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <label className="nd-check wide">
            <input
              name="backup"
              type="checkbox"
              checked={backup}
              onChange={(e) => showBackup(e.target.checked)}
            />
            Acompanhar um arquivo de backup local
          </label>
          {backup && (
            <>
              <Field label="Caminho absoluto do arquivo">
                <input
                  name="file"
                  required
                  maxLength={450}
                  placeholder={
                    a.platform.startsWith('linux') ? '/srv/copias/diaria.zip' : 'C:\\Copias\\diaria.zip'
                  }
                />
              </Field>
              <Field label="Idade máxima em horas">
                <input type="number" min="1" max="8760" required name="hours" defaultValue="24" />
              </Field>
              <label className="nd-check wide">
                <input name="check" type="checkbox" />
                Disponibilizar a conferência de ZIP com aprovação de outro responsável
              </label>
            </>
          )}
        </>
      )}
      {can('infra.actions.update') && (
        <details className="wide nd-dialog">
          <summary>Atualização assinada pelo portal</summary>
          <Field
            label="Chave pública Ed25519"
            full
            hint="Opcional. Confira o valor com o responsável pela assinatura em outro canal. Nunca informe a chave privada."
          >
            <input
              name="publicKey"
              autoComplete="off"
              maxLength={43}
              placeholder="Chave pública de 43 caracteres"
            />
          </Field>
        </details>
      )}
    </FormModal>
  )
}
