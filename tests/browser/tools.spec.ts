import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { instance } from '../fixture.ts'
import { sampleExport, exampleConfig } from '../samples.ts'

const b = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test('diagnóstico revisto, proposta de duas WANs e controle da bancada', async ({ page }) => {
  const s = await instance()
  try {
    await s.asUser(page, 1, '#diagnostic')
    await expect(b(page, 'Usar exemplo')).toHaveCount(0)
    await page.getByRole('combobox', { name: 'Equipamento', exact: true }).selectOption('1')
    await page.getByLabel('Conteúdo da exportação').fill(sampleExport)
    for (const [place, signal, loss] of [
      ['Sala de reuniões', '-76', '4'],
      ['Recepção', '-59', '0'],
    ]) {
      await b(page, 'Medição').click()
      const row = page.locator('.measure').last()
      await row.getByLabel('Ambiente').fill(place)
      await row.getByLabel('dBm').fill(signal)
      await row.getByLabel('Perda %').fill(loss)
    }
    await page.getByRole('checkbox', { name: /Tenho autorização/ }).check()
    await b(page, 'Analisar dados').click()
    await expect(page.getByText(/1 rota padrão IPv4/)).toBeVisible()
    await expect(page.getByText(/Sala de reuniões · -76 dBm/)).toBeVisible()
    await page.getByLabel('Parecer do técnico').fill('Revisar com o responsável da unidade.')
    await b(page, 'Salvar diagnóstico').click()
    await page.locator('.list-btn').filter({ hasText: 'Diagnóstico' }).click()
    await expect(
      page.getByRole('dialog').getByText('Revisar com o responsável da unidade.'),
    ).toBeVisible()
    await expect(b(page, 'Imprimir ou salvar PDF')).toBeVisible()
    await page.emulateMedia({ media: 'print' })
    const paper = page.locator('.print-report')
    await expect(paper).toBeVisible()
    await expect(page.locator('#root')).toBeHidden()
    await expect(paper).toContainText('Revisar com o responsável da unidade.')
    await expect(paper.locator('.result')).toHaveCount(5)
    await expect(paper).not.toContainText('/ip address')
    await page.emulateMedia({ media: 'screen' })
    await expect(paper).toBeHidden()
    await b(page, 'Fechar').click()
    await b(page, 'Configurador').click()
    await page.getByRole('combobox', { name: 'Equipamento', exact: true }).selectOption('1')
    for (const [index, w] of exampleConfig.links.entries()) {
      const box = page.locator('.wan-box').nth(index)
      await expect(box.locator('.cidr input').first()).toHaveValue('')
      await box.locator('.cidr input').first().fill(w.address)
      await box.getByLabel('Gateway').fill(w.gateway)
    }
    await page.locator('.cidr').last().locator('input').first().fill(exampleConfig.address)
    await b(page, 'Balanceamento PCC').click()
    await b(page, 'Gerar prévia').click()
    await expect(page.locator('.code-block')).toContainText(
      'per-connection-classifier=both-addresses:2/1',
    )
    await b(page, 'Salvar para revisão').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Pendente de teste em bancada')
    await expect(b(page, 'Baixar .rsc de bancada')).toHaveCount(0)
    await b(page, 'Registrar teste').click()
    await expect(dialog.getByRole('checkbox')).toHaveCount(5)
    await b(page, 'Registrar resultado').click()
    await expect(dialog).toBeVisible()
    await b(page, 'Cancelar').click()
    await page.getByLabel('Porta LAN').selectOption('ether1')
    await b(page, 'Gerar prévia').click()
    await expect(page.getByRole('alert')).toContainText('portas diferentes')
  } finally {
    await s.close()
  }
})

test('kit, reserva, conflito de datas, retirada e vistoria de devolução', async ({ page }) => {
  const s = await instance()
  try {
    await s.asUser(page, 1, '#rentals')
    await b(page, 'Novo kit').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Nome').fill('Mini QA')
    await dialog.getByLabel('Número de série').fill('QA-001')
    await b(page, 'Salvar').click()
    await expect(dialog).not.toBeVisible()
    const submit = async () => {
      await b(page, 'Nova reserva').click()
      await dialog.getByRole('combobox').selectOption({ label: 'Mini QA · QA-001' })
      await dialog.getByLabel('Locatário').fill('Rancho de teste')
      await dialog.getByLabel('Valor total').fill('225')
      await b(page, 'Reservar kit').click()
    }
    await submit()
    await expect(dialog).not.toBeVisible()
    await submit()
    await expect(dialog.getByRole('alert')).toContainText('já tem uma reserva')
    await b(page, 'Cancelar').click()
    const row = page.getByRole('row').filter({ hasText: 'Rancho de teste' })
    await row.click()
    await dialog.getByLabel('Movimentação').selectOption('Retirado')
    await dialog.getByLabel('Vistoria').fill('Fonte e cabo incluídos na retirada.')
    await dialog.getByRole('checkbox').check()
    await b(page, 'Salvar registro').click()
    await expect(row).toContainText('Retirado')
    await expect(row).toContainText('Pago')
    await row.click()
    await dialog.getByLabel('Movimentação').selectOption('Devolvido')
    await dialog.getByLabel('Vistoria').fill('Conferido sem avarias.')
    await b(page, 'Salvar registro').click()
    await expect(row).toContainText('Devolvido')
  } finally {
    await s.close()
  }
})

test('navegação, atalhos e uso em tela pequena sem transbordar', async ({ page }) => {
  const s = await instance()
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  try {
    await s.asUser(page)
    await b(page, 'Recolher menu').click()
    await b(page, 'Expandir menu').click()
    await page.getByLabel('Período do fluxo').selectOption('30')
    await expect(page.getByRole('img', { name: /30 dias/ })).toBeVisible()
    await page.locator('.breakdown-legend button').first().click()
    await expect(page.getByLabel('Prioridade', { exact: true })).toHaveValue('Urgente')
    await page.setViewportSize({ width: 360, height: 800 })
    await b(page, 'Abrir menu').click()
    await b(page, 'Visão geral').click()
    await expect(page.locator('h1')).toHaveText('Visão geral')
    for (const hash of [
      'overview',
      'companies',
      'companies/1',
      'inventory',
      'inventory/1',
      'tickets',
      'tickets/1193',
      'tasks',
      'backups',
      'config',
      'diagnostic',
      'audit',
      'team',
      'rentals',
    ]) {
      await page.goto(s.base + '/#' + hash)
      await page.waitForFunction((hash) => window.location.hash === '#' + hash, hash)
      await page.waitForTimeout(80)
      const issues = await page.evaluate(() =>
        [...document.querySelectorAll('body,.table-scroll,.toolbar,.topbar,main,dialog')]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
      )
      expect(issues, hash).toEqual([])
    }
    expect(errors).toEqual([])
  } finally {
    await s.close()
  }
})
test('acessibilidade automatizada do painel, da fila, do atendimento e da janela de cadastro', async ({
  page,
}) => {
  const s = await instance()
  try {
    await s.asUser(page)
    const check = () => checkAccessibility(page)
    await expect(page.locator('h1')).toHaveText('Visão geral')
    await check()
    await b(page, 'Chamados').click()
    await check()
    await b(page, 'Novo chamado').click()
    await check()
    await b(page, 'Cancelar').click()
    await page.locator('.ticket-table .cell-btn').first().click()
    await expect(page.locator('.conversation')).toBeVisible()
    await check()
  } finally {
    await s.close()
  }
})
async function checkAccessibility(page: Page) {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)))
  })
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
}

test('primeiro uso acessível encaminha ao cliente e depois à ficha de equipamento', async ({ page }) => {
  const s = await instance(false)
  try {
    await page.goto(s.base)
    await b(page, 'Entrar').waitFor()
    await checkAccessibility(page)
    await page.getByLabel('Usuário ou e-mail').fill('admin')
    await page.getByLabel('Senha', { exact: true }).fill('admin')
    await b(page, 'Entrar').click()
    await b(page, 'Trocar senha inicial').click()
    await page.getByRole('dialog').waitFor()
    await checkAccessibility(page)
    await b(page, 'Cancelar').click()
    for (const label of ['Chamados', 'Inventário', 'Pendências', 'Backups']) {
      await b(page, label).click()
      await expect(b(page, 'Novo cliente')).toBeVisible()
    }
    await b(page, 'Novo cliente').click()
    await page.getByRole('dialog').getByLabel('Empresa').fill('Unidade de teste')
    await b(page, 'Cadastrar cliente').click()
    await expect(page.locator('h1')).toHaveText('Unidade de teste')
    await b(page, 'Backups').click()
    await b(page, 'Novo equipamento').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Nome do equipamento').fill('Equipamento de teste')
    await dialog.getByLabel('Versão do sistema').fill('7.18.2')
    await b(page, 'Cadastrar equipamento').click()
    await expect(page.locator('h1')).toHaveText('Equipamento de teste')
    await b(page, 'Backups').click()
    await expect(b(page, 'Enviar arquivo')).toBeEnabled()
  } finally {
    await s.close()
  }
})
