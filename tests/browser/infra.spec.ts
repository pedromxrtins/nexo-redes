import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import type { Installer } from '../../shared/infra.ts'
import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { setup } from '../business.ts'
import { clientAgent, pair, sample, attended } from '../infra.ts'
import type { Intent, NodeView } from '../../shared/infra.ts'

const refresh: Intent = {
  kind: 'refresh',
  id: 'refresh',
  title: 'Atualizar leituras',
  risk: 'Baixo',
  steps: ['Repetir a coleta da unidade'],
  checks: ['Conferir a resposta'],
  recovery: 'Sem alteração',
  hash: 'a'.repeat(64),
}
const sel = (page: Page) => {
  const main = page.locator('main'),
    dialog = page.getByRole('dialog')
  const button = (name: string | RegExp, scope = main) =>
    scope.getByRole('button', { name, exact: typeof name === 'string' })
  const click = (name: string | RegExp) => button(name).click()
  const submit = async () => {
    await dialog.locator('[type=submit]').click()
    await expect(dialog).toHaveCount(0)
  }
  const tab = (name: string) =>
    main
      .getByRole('navigation', { name: 'Monitoramento', exact: true })
      .getByRole('button', { name, exact: true })
      .click()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return { main, dialog, button, click, submit, tab, errors }
}
async function fixture() {
  const x = await setup()
  const a = await pair(x.base, x.admin, x.unitId, 'Matriz · Agente principal')
  const t = Date.now() - 5000
  await a.sync([
    sample('self', {
      name: 'Servidor local',
      family: 'server',
      metrics: { cpu: 12, memory: 56, disk: 55 },
      capabilities: [refresh],
      observedAt: t,
      software: ['Gerenciador 4.1'],
      facts: { os: 'Linux', license: 'Ativa' },
    }),
    sample('router', {
      name: 'RB Matriz',
      family: 'router',
      source: 'routeros',
      observedAt: t,
      ip: '10.0.0.1',
      serial: 'LIC-177',
      facts: { manufacturer: 'MikroTik', firmware: '7.20', model: 'RB5009' },
      snapshot: [{ section: 'interface', key: '*1', values: { name: 'ether1', mtu: '1480' } }],
    }),
    sample('principal', {
      name: 'Fibra principal',
      family: 'link',
      source: 'http',
      parent: 'router',
      observedAt: t,
      metrics: { loss: 0, latency: 21, active: 1 },
    }),
    sample('reserva', {
      name: 'Rádio reserva',
      family: 'link',
      source: 'http',
      parent: 'router',
      observedAt: t,
      state: 'up',
      metrics: { loss: 0, latency: 34, jitter: 3, active: 1 },
    }),
    sample('ap', {
      name: 'Wi-Fi da recepção',
      family: 'ap',
      source: 'unifi',
      parent: 'router',
      port: 'ether3',
      ip: '10.0.0.32',
      observedAt: t,
    }),
    sample('sw', {
      name: 'Switch andar 1',
      ip: '10.0.0.25',
      family: 'switch',
      source: 'snmp',
      parent: 'router',
      state: 'degraded',
      observedAt: t,
      interfaces: [{ name: 'Porta 3', up: false, vlan: '30', poe: '0 W', errors: 12 }],
    }),
  ])
  await a.sync(
    Array.from({ length: 24 }, (_, i) =>
      sample('principal', {
        name: 'Fibra principal',
        family: 'link',
        source: 'http',
        parent: 'router',
        observedAt: t + 110 * i + 200,
        state: i > 21 ? 'down' : 'up',
        metrics:
          i > 21
            ? { loss: 100, active: 0 }
            : { latency: 11 + (i % 6) * 5, jitter: 2, loss: 0, active: 1 },
      }),
    ),
  )
  await a.sync([
    sample('router', {
      name: 'RB Matriz',
      family: 'router',
      source: 'routeros',
      observedAt: t + 4000,
      ip: '10.0.0.1',
      serial: 'LIC-177',
      facts: { manufacturer: 'MikroTik', firmware: '7.20', model: 'RB5009' },
      snapshot: [{ section: 'interface', key: '*1', values: { name: 'ether1', mtu: '1500' } }],
    }),
  ])
  const rows = (await x.admin.send('/infra/nodes')) as NodeView[]
  return { ...x, a, id: (id: string) => rows.find((v) => v.uid === id)!.id }
}
async function previousWeek(x: Awaited<ReturnType<typeof fixture>>) {
  const time = Date.now() - 20000
  for (const [link, name] of [
    ['principal', 'Fibra principal'],
    ['reserva', 'Rádio reserva'],
  ]) {
    const data = Array.from({ length: 83 }, (_, i) =>
      sample(link, {
        name,
        family: 'link',
        source: 'http',
        parent: 'router',
        observedAt: time - (83 - i) * 7200000 - 3600000,
        metrics: {
          latency: Math.round(
            (link === 'principal' ? 17 : 34) +
              Math.cos(i * 0.33) * 3 +
              Math.sin(17 * i) * 2 +
              (i > 57 && i < 63 && link === 'principal' ? 23 : 0),
          ),
          jitter: 1 + (i % 6),
          loss: i % 21 === 0 ? 15 : 0,
        },
      }),
    ).filter((_v, i) => i < 28 || i > 32)
    await x.a.sync(data)
  }
}
async function shot(page: Page, name: string) {
  if (process.env.NEXO_EVIDENCE === '1')
    await page.screenshot({ path: 'tmp/infra-' + name + '.png', fullPage: true })
}
async function accessible(page: Page) {
  const res = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(
    res.violations.map((v) => [v.id, v.nodes.slice(0, 4).map((n) => [n.target, n.failureSummary])]),
  ).toEqual([])
}
test('instalação por código único, recebimento de sinal, política e revogação', async ({ page }) => {
  const x = await setup()
  const { main, click, dialog, button, submit, tab, errors } = sel(page)
  try {
    await x.asUser(page, 1, '#monitor')
    await expect(main.getByText('Conecte a primeira instalação')).toBeVisible()
    await shot(page, 'inicio')
    await click('Parear agente')
    await dialog.getByLabel('Cliente', { exact: true }).selectOption(String(x.companyId))
    await dialog.getByRole('combobox', { name: 'Unidade', exact: true }).selectOption(String(x.unitId))
    await dialog.getByLabel('Nome da instalação').fill('Coletor para o piloto')
    await button('Gerar código', dialog).click()
    await expect(dialog.getByText('Instalar o agente')).toBeVisible()
    const token = (await dialog.locator('.nd-code code').first().innerText()).trim()
    await button('Concluir', dialog).click()
    const a = clientAgent(x.base, Number(token.split('.')[0]))
    await a.pair(token)
    await a.sync([sample('self')])
    await tab('Agentes')
    await expect(main.getByText('Conectado', { exact: true })).toBeVisible()
    await click('Política')
    await dialog.getByLabel('Pausar intervenções', { exact: false }).check()
    await submit()
    await expect(main.getByText('Automações pausadas', { exact: true })).toBeVisible()
    await click('Revogar')
    await dialog.locator('textarea').fill('Concluída a instalação de bancada')
    await submit()
    await main.getByLabel('Incluir revogados').check()
    await expect(main.getByText('Revogado', { exact: true })).toBeVisible()
    await a.sync([], 401)
    await click('Histórico')
    await expect(main.getByText(/Histórico da instalação revogada/)).toBeVisible()
    await click('self')
    await expect(main.getByText(/Instalação revogada em/)).toBeVisible()
    await expect(button('Operações')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('central, gráficos de links, diagnóstico, consulta de falha e chamado', async ({ page }) => {
  const x = await fixture()
  const { main, click, dialog, button, tab, errors } = sel(page)
  try {
    await x.asUser(page, 1, '#monitor')
    await expect(main.getByText('Links e contingência')).toBeVisible()
    await shot(page, 'central')
    await accessible(page)
    await click('Fibra principal')
    await click('Histórico')
    await expect(main.getByLabel('Indicador', { exact: true })).toBeVisible()
    await shot(page, 'historico')
    await accessible(page)
    await click('Diagnóstico')
    await click('Analisar evidências')
    await expect(main.getByText(/Rádio reserva foi medido como ativo/)).toBeVisible()
    await shot(page, 'parecer')
    await click('Voltar')
    await tab('Eventos')
    await click(/^Linha do tempo/)
    await main.getByLabel('Gravidade', { exact: true }).selectOption({ label: 'Atenção' })
    await expect(main.getByText('Eventos recentes', { exact: true })).toBeVisible()
    await main.getByLabel('Gravidade', { exact: true }).selectOption({ label: 'Todas as gravidades' })
    await click(/^Em aberto/)
    await main.locator('.nd-notice').filter({ hasText: 'Fibra principal' }).click()
    await button('Criar chamado', dialog).click()
    await expect(page.locator('h1')).toContainText('Monitoramento')
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('inventário, conexão confirmada, mapa, cofre, versões, sub-rede e reserva', async ({ page }) => {
  const x = await fixture()
  const { main, click, dialog, tab, submit, errors } = sel(page)
  try {
    await x.asUser(page, 1, '#monitor?f=equipamentos')
    await click('RB Matriz')
    await click('Vincular ao inventário')
    await dialog.locator('select').first().selectOption(String(x.assets[0].id))
    await submit()
    await expect(main.getByText(x.assets[0].name, { exact: true })).toBeVisible()
    await click('Cofre')
    await click('Adicionar credencial')
    await dialog.locator('[name=username]').fill('leitura')
    await dialog.locator('[name=password]').fill('valor-somente-na-bancada')
    await dialog.locator('textarea').fill('Bancada de leitura')
    await submit()
    await expect(main.getByText('Protegida')).toBeVisible()
    await click('Configurações')
    await expect(main.locator('del')).toHaveText('1480')
    await expect(main.locator('ins')).toHaveText('1500')
    await click('Topologia')
    await main.getByRole('button', { name: 'Editar conexão de Wi-Fi da recepção' }).click()
    await dialog.locator('[name=location]').fill('Entrada')
    await submit()
    await expect(main.getByText('Confirmada', { exact: true })).toBeVisible()
    await shot(page, 'mapa')
    await accessible(page)
    await tab('Endereços')
    await click('Nova sub-rede')
    await dialog.locator('input[name=name]').fill('Rede de trabalho')
    await dialog.locator('[name=cidr]').fill('10.0.0.0/24')
    await submit()
    await click('Reservar IP')
    await dialog.locator('[name=label]').fill('Estação nova')
    await submit()
    await expect(main.getByText('Estação nova')).toBeVisible()
    await shot(page, 'ips')
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('tarefas autorizadas e exportação de relatórios Word e PDF pelo painel', async ({ page }) => {
  const x = await fixture()
  const { main, click, dialog, button, submit, tab, errors } = sel(page)
  try {
    await x.asUser(page, 1, '#monitor/' + x.id('self'))
    await click('Operações')
    await click('Propor operação')
    await dialog.locator('textarea').fill('Conferir os indicadores do servidor')
    await submit()
    await click('Voltar')
    await tab('Operações')
    await click('Detalhes')
    await button('Autorizar', dialog).click()
    await dialog.locator('textarea').fill('Solicitação de leitura')
    await submit()
    await expect(main.getByRole('table').getByText('Autorizada', { exact: true })).toBeVisible()
    await previousWeek(x)
    await tab('Links')
    await expect(main.getByText('Comparar links')).toBeVisible()
    const graph = main.getByRole('img', { name: /Latência por link/ })
    await expect(graph).toBeVisible()
    await expect(graph.locator('polyline')).toHaveCount(4)
    const interval = main.getByRole('slider', { name: 'Intervalo da comparação' })
    await interval.press('Home')
    await expect(interval).toHaveAttribute('aria-valuetext', /Fibra principal 20 ms/)
    await main.getByLabel('Indicador comparado').selectOption('loss')
    await expect(interval).toHaveAttribute('aria-valuetext', /Rádio reserva 15%/)
    await main.getByLabel('Indicador comparado').selectOption('latency')
    await interval.press('End')
    await accessible(page)
    await main
      .locator('.surface')
      .filter({ hasText: 'Fibra principal' })
      .getByRole('button', { name: 'Cadastrar provedor' })
      .click()
    for (const [key, v] of Object.entries({
      provider: 'Exemplo Fibra',
      download: '100',
      upload: '50',
      sla: '99.2',
      cost: '169.90',
    }))
      await dialog.locator('[name=' + key + ']').fill(v)
    await submit()
    await expect(main.getByText('Exemplo Fibra')).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 0))
    if (process.env.NEXO_EVIDENCE === '1')
      await expect(page.getByText('Provedor atualizado', { exact: true })).toBeHidden({ timeout: 8000 })
    await shot(page, 'links')
    for (const f of ['pdf', 'docx']) {
      await main
        .locator('.surface')
        .filter({ hasText: 'Fibra principal' })
        .getByRole('button', { name: 'Relatório do link' })
        .click()
      await dialog.locator('[name=format]').selectOption(f)
      const download = page.waitForEvent('download')
      await submit()
      expect((await download).suggestedFilename()).toMatch(new RegExp('\\.' + f + '$'))
    }
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('uso móvel, limites por função e remoção de acesso em sessão aberta', async ({ page }) => {
  const x = await fixture()
  const { main, click, tab, errors } = sel(page)
  try {
    await previousWeek(x)
    await page.setViewportSize({ width: 375, height: 812 })
    await x.asUser(page, 2, '#monitor')
    await expect(main.getByText('Links e contingência')).toBeVisible()
    await shot(page, 'movel')
    await accessible(page)
    for (const selected of ['Agentes', 'Topologia', 'Links', 'Equipamentos']) {
      await tab(selected)
      await expect(main.locator('.nd')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
      expect(await main.getByText('Revogar', { exact: true }).count()).toBe(0)
      await shot(page, 'movel-' + selected)
    }
    await click('RB Matriz')
    await expect(main.getByRole('button', { name: 'Cofre' })).toHaveCount(0)
    await x.admin.send(
      '/access/users/2',
      { profiles: [5], deny: ['infra.access'], companies: [x.companyId], units: [x.unitId], revision: 0 },
      'PUT',
    )
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.locator('h1')).not.toHaveText('RB Matriz')
    await expect(page.getByRole('button', { name: 'Monitoramento', exact: true })).toHaveCount(0)
    await page.goto('about:blank')
    await x.asUser(page, 4, '#monitor')
    await expect(page.locator('h1')).toHaveText('Meu portal')
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('assistência visual com janela sintética, consentimento e parada pelo participante', async ({
  page,
  browser,
}) => {
  const x = await setup(),
    guest = await browser.newPage()
  const { n } = await attended(x)
  const { click, dialog, errors } = sel(page)
  try {
    await x.asUser(page, 1, '#monitor/' + n.id)
    await click('Assistência visual')
    await dialog.locator('select').selectOption('4')
    await dialog.locator('textarea').fill('Conferir tela do sistema de estoque')
    await dialog.getByRole('button', { name: 'Solicitar compartilhamento' }).click()
    await expect(dialog.getByText(/Aguardando o cliente/)).toBeVisible()
    await guest.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
        value: async () => {
          const canvas = document.createElement('canvas')
          canvas.width = 490
          canvas.height = 310
          const paint = canvas.getContext('2d')!
          const stream = canvas.captureStream(3),
            track = stream.getVideoTracks()[0]
          Object.defineProperty(track, 'getSettings', { value: () => ({ displaySurface: 'window' }) })
          const draw = setInterval(() => {
            if (track.readyState === 'ended') {
              document.body.dataset.stopped = 'ok'
              clearInterval(draw)
              return
            }
            paint.fillStyle = '#393682'
            paint.fillRect(0, 0, 490, 310)
            paint.fillStyle = 'white'
            paint.font = '23px sans-serif'
            paint.fillText('Janela de bancada', 115, 152)
          }, 180)
          return stream
        },
      })
    })
    await x.asUser(guest, 4)
    await guest.getByRole('button', { name: 'Revisar convite' }).click()
    const consent = guest.getByRole('dialog')
    const choose = consent.getByRole('button', { name: 'Escolher janela para compartilhar' })
    await expect(choose).toBeDisabled()
    await consent.getByRole('checkbox').check()
    await choose.click()
    await expect(dialog.getByAltText('Janela compartilhada pelo cliente')).toBeVisible({ timeout: 8500 })
    await shot(page, 'assistencia')
    await consent.getByRole('button', { name: 'Parar compartilhamento' }).click()
    await expect(guest.locator('body')).toHaveAttribute('data-stopped', 'ok')
    await expect(dialog.getByText(/Sessão encerrada ou indisponível/)).toBeVisible()
    await expect(dialog.locator('img')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await guest.close()
    await x.close()
  }
})
test('assistente gera configurações locais de rede e endpoint sem credenciais', async ({ page }) => {
  const x = await setup()
  const { main, button, dialog, errors } = sel(page)
  try {
    const a = await pair(x.base, x.admin, x.unitId, 'Rede de teste')
    const e = await pair(x.base, x.admin, x.unitId, 'Máquina de teste', 'endpoint')
    await a.sync([sample('self')])
    await e.sync([sample('self')])
    await x.asUser(page, 1, '#monitor?f=agentes')
    const download = async (name: string) => {
      const pending = page.waitForEvent('download')
      await button('Baixar agent.json', dialog).click()
      const d = await pending
      expect(d.suggestedFilename()).toBe('agent.json')
      const json = readFileSync(await d.path(), 'utf8')
      expect(json).not.toContain(a.code)
      expect(json).not.toContain(e.code)
      expect(json).not.toMatch(/password|secret|token|senha/i)
      if (process.env.NEXO_EVIDENCE === '1') {
        mkdirSync('tmp/infra-' + name, { recursive: true })
        writeFileSync('tmp/infra-' + name + '/agent.json', json)
      }
      return JSON.parse(json)
    }
    await main
      .locator('tr')
      .filter({ hasText: 'Rede de teste' })
      .getByRole('button', { name: 'Coleta' })
      .click()
    await dialog.getByLabel(/Monitorar MikroTik/).check()
    await dialog.getByLabel(/Origem HTTPS/).fill('https://router.exemplo.test')
    await dialog.getByLabel(/Destino HTTPS/).fill('https://saude.exemplo.test/ok')
    for (const i of [1, 2]) {
      await dialog.getByLabel('IPv4 de origem ' + i).fill('192.0.2.10')
      await dialog.getByLabel('Gateway ' + i).fill('198.51.100.' + i)
    }
    await button('Baixar agent.json', dialog).click()
    await expect(dialog.getByText(/Cada link precisa/)).toBeVisible()
    await dialog.getByLabel('IPv4 de origem 2').fill('192.0.2.11')
    await dialog.getByLabel('Ler vizinhos do cache local').check()
    await dialog.getByLabel(/Sub-redes privadas autorizadas/).fill('10.10.1.5/24')
    await button('Baixar agent.json', dialog).click()
    await expect(dialog.getByText(/Use apenas o endereço de uma rede/)).toBeVisible()
    await dialog.getByLabel(/Sub-redes privadas autorizadas/).fill('10.10.1.0/24,192.168.1.0/24')
    const n = await download('network')
    expect(n.neighborNetworks).toEqual(['10.10.1.0/24', '192.168.1.0/24'])
    expect(n.targets.length).toBe(3)
    expect(n.targets[1].tags.router).toBe(n.targets[0].uid)
    await main
      .locator('tr')
      .filter({ hasText: 'Máquina de teste' })
      .getByRole('button', { name: 'Coleta' })
      .click()
    await dialog.getByLabel(/Inventariar hardware/).check()
    await dialog.getByLabel(/Acompanhar um arquivo/).check()
    await dialog
      .getByLabel('Caminho absoluto do arquivo')
      .fill(process.platform === 'win32' ? 'C:\\Copias\\dia.zip' : '/srv/copias/dia.zip')
    await dialog.getByLabel(/Disponibilizar a conferência/).check()
    await shot(page, 'configuracao-endpoint')
    const cfg = await download('endpoint')
    expect(cfg.targets[0].profiles[0].kind).toBe('verify-zip')
    expect(cfg.inventory).toBe(true)
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('grupo piloto mostra versões e exige outro aprovador em cada instalação', async ({ page }) => {
  const x = await setup()
  const { main, tab, click, dialog, button, submit, errors } = sel(page)
  try {
    const update: Intent = {
      ...refresh,
      kind: 'update',
      id: 'update',
      title: 'Atualizar para 3.0.1',
      packageDigest: 'b'.repeat(64),
    }
    for (const name of ['Central do piloto', 'Estação do piloto']) {
      const a = await pair(x.base, x.admin, x.unitId, name)
      await a.sync([sample('self', { name, capabilities: [update] })])
    }
    await x.asUser(page, 1, '#monitor?f=agentes')
    await click('Grupo piloto (2)')
    await expect(button('Propor atualizações', dialog)).toBeDisabled()
    await expect(dialog.getByText(/Atualizar para 3.0.1/)).toHaveCount(2)
    for (const label of [/Central do piloto/, /Estação do piloto/])
      await dialog.getByRole('checkbox', { name: label }).check()
    await dialog.locator('textarea').fill('Aplicar atualização na janela do grupo piloto')
    await shot(page, 'piloto')
    await accessible(page)
    await submit()
    await expect(button(/Grupo piloto/)).toHaveCount(0)
    await tab('Operações')
    await expect(main.getByRole('table').getByText('Proposta', { exact: true })).toHaveCount(2)
    await button('Detalhes').first().click()
    await expect(button('Autorizar', dialog)).toHaveCount(0)
    await expect(dialog.getByText(/precisa de outro aprovador/)).toBeVisible()
    await dialog.getByText('SHA-256 do pacote').click()
    await expect(dialog.getByText(update.packageDigest!)).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('instaladores por plataforma entregam os bytes publicados ou informam a ausência do pacote', async ({
  page,
}) => {
  const x = await setup()
  const { dialog, click, errors } = sel(page)
  try {
    await x.asUser(page, 1, '#monitor?f=agentes')
    await click('Instaladores')
    if (!existsSync('output/agents/index.json')) {
      await expect(dialog.getByText(/Nenhum pacote publicado/)).toBeVisible()
      return
    }
    const packages = JSON.parse(readFileSync('output/agents/index.json', 'utf-8')) as Installer[]
    const cards = dialog.locator('.nd-downloads > div')
    await expect(cards).toHaveCount(packages.length)
    for (const [i, entry] of packages.entries()) {
      const card = cards.nth(i)
      await card.getByText('Conferir SHA-256').click()
      await expect(card.locator('code')).toHaveText(entry.sha256)
      const file = page.waitForEvent('download')
      await card.getByRole('button', { name: 'Baixar ZIP' }).click()
      const d = await file
      expect(d.suggestedFilename()).toBe(entry.name)
      const data = readFileSync(await d.path())
      expect(data.length).toBe(entry.bytes)
      expect(createHash('sha256').update(data).digest('hex')).toBe(entry.sha256)
    }
    await shot(page, 'instaladores')
    await accessible(page)
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
