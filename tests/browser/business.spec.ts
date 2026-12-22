import { instance } from '../fixture.ts'
import { PDFDocument } from 'pdf-lib'
import { test, expect, type Page, type Locator } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { setup, today } from '../business.ts'
import { daysAfter, monthsAfter, numberFor } from '../../shared/contracts.ts'
import { permissions, type Permission } from '../../shared/permissions.ts'

function ui(page: Page) {
  const main = page.getByRole('main'),
    dialog = page.getByRole('dialog')
  const button = (name: string | RegExp, root: Locator = main) =>
    root.getByRole('button', { name, exact: typeof name === 'string' })
  const click = (name: string | RegExp) => button(name).click()
  const field = (name: string | RegExp) => dialog.getByLabel(name, { exact: typeof name === 'string' })
  async function save(name?: string) {
    await (name ? button(name, dialog) : dialog.locator('button[type="submit"]')).click()
    await expect(dialog.locator('.error-line').or(dialog.locator('button[type="submit"]'))).toHaveCount(0)
    await expect(dialog).toHaveCount(0)
  }
  async function run(name: string, prepare?: () => Promise<unknown>) {
    await click(name)
    if (prepare) await prepare()
    await save()
  }
  async function act(k: Permission, prepare?: () => Promise<unknown>) {
    await run(permissions[k][1], prepare)
  }
  async function choose() {
    const input = dialog.getByRole('combobox', { name: 'Cliente', exact: true })
    await input.fill('horizonte')
    await dialog.getByRole('option', { name: /Clínica Horizonte/ }).click()
    await expect(input).toHaveValue('Clínica Horizonte')
  }
  async function readyNow() {
    await expect(page.locator('main')).toBeVisible()
    await expect(page.locator('main .biz-wait')).toHaveCount(0)
    await expect(page.locator('[role="alert"].error-line')).toHaveCount(0)
  }
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  return { main, dialog, button, click, field, save, run, act, choose, readyNow, errors }
}
async function accessible(page: Page) {
  const res = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(res.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])])).toEqual([])
}
test('proposta até o pagamento parcial, estorno, desconto, quitação e navegação pelo cadastro', async ({
  page,
}) => {
  test.setTimeout(75000)
  const x = await setup()
  const { main, dialog, button, click, field, save, act, run, choose, errors } = ui(page)
  try {
    await x.asUser(page, 1, '#contracts')
    await click('Nova proposta')
    await choose()
    await field('Nome da proposta').fill('Suporte Teste UI')
    await field('Matriz').check()
    await field('Data de término').fill(monthsAfter(today, 12))
    await dialog
      .getByRole('combobox', { name: 'Tipo de contrato', exact: true })
      .selectOption({ label: 'Suporte mensal' })
    await dialog.locator('summary').filter({ hasText: 'Serviços contratados' }).click()
    await dialog
      .getByRole('combobox', { name: 'Serviço do catálogo', exact: true })
      .selectOption({ label: 'Atendimento de redes' })
    await button('Vincular serviço', dialog).click()
    await field('Unidade de cobrança').fill('Mês')
    await dialog.locator('summary').filter({ hasText: 'Cobertura, horas' }).click()
    await field('Horas ilimitadas').uncheck()
    await field('Tempo contratado (minutos)').fill('180')
    await field(/Roteador principal/).check()
    await dialog.locator('summary').filter({ hasText: 'Condições comerciais' }).click()
    await field('Valor do contrato (R$)').fill('745.60')
    await field('Dia de vencimento').fill('23')
    await field('Forma de pagamento').fill('PIX')
    await save('Salvar rascunho')
    await expect(page.locator('h1')).toHaveText('Suporte Teste UI')
    const proposal = Number(page.url().split('/').at(-1)!.split('?')[0])
    expect((await x.read(proposal, x.admin, true)).amount).toBe(74560)
    await act('contracts.proposals.negotiate')
    await act('contracts.proposals.submit')
    await act('contracts.proposals.approve')
    await act('contracts.proposals.send')
    const sendPdf = page.waitForEvent('download')
    await click('Baixar proposta em PDF')
    expect((await sendPdf).suggestedFilename()).toMatch(/^PR-.*\.pdf$/)
    await run('Converter em contrato')
    await expect(main).toContainText('Aguardando assinatura')
    await run('Preparar minuta', () =>
      field('Cláusulas complementares').fill('Abrange atendimento por telefone.'),
    )
    const pdf = page.waitForEvent('download')
    await click('Gerar PDF do contrato')
    expect((await pdf).suggestedFilename()).toMatch(/^CT-.*\.pdf$/)
    await act('contracts.formalization.submit')
    await click(/^Documentos/)
    await run('Anexar documento', async () => {
      await dialog
        .getByRole('combobox', { name: 'Tipo de documento', exact: true })
        .selectOption('Assinado')
      await dialog
        .locator('input[type="file"]')
        .setInputFiles({ name: 'Assinatura.pdf', mimeType: 'application/pdf', buffer: x.bytes })
      await field('Disponibilizar no portal do cliente').check()
    })
    await expect(main).toContainText('Assinatura.pdf')
    await click('Resumo')
    await act('contracts.formalization.signature.register', () =>
      field('Responsáveis pela assinatura').fill('Responsável externo e interno'),
    )
    await act('contracts.formalization.signature.validate')
    await act('contracts.lifecycle.activate')
    await expect(main.locator('.biz-metric').first()).toContainText('Ativo')
    const r = (await x.admin.send('/contracts'))[0]
    expect((await x.read(r.id)).invoices).toHaveLength(1)
    await click(/^Financeiro/)
    await main.getByRole('row').filter({ hasText: 'Suporte Teste UI' }).click()
    await run('Registrar recebimento', async () => {
      await field('Valor recebido (R$)').fill('145.60')
      await dialog
        .locator('input[type=file]')
        .setInputFiles({ name: 'Pagamento.pdf', mimeType: 'application/pdf', buffer: x.bytes })
    })
    await expect(main).toContainText('Parcial')
    await expect(main).toContainText('600,00')
    const proof = page.waitForEvent('download')
    await click('Comprovante')
    expect((await proof).suggestedFilename()).toBe('Pagamento.pdf')
    await run('Estornar', () => field('Justificativa').fill('Revisão da baixa'))
    await expect(main).toContainText('Estornado')
    await run('Solicitar desconto', async () => {
      await field('Desconto (R$)').fill('45.60')
      await field('Justificativa').fill('Condição excepcional')
    })
    await expect(button('Registrar recebimento')).toHaveCount(0)
    await run('Aprovar desconto')
    await run('Registrar recebimento')
    await expect(main).toContainText('Paga')
    expect((await x.read(r.id)).invoices?.[0].balance).toBe(0)
    await page.goto(x.base + '/#companies/' + x.companyId)
    await click('Contratos')
    await main
      .getByRole('row')
      .filter({ hasText: numberFor(r.id) })
      .click()
    await expect(page.locator('h1')).toHaveText('Suporte Teste UI')
    await click('Ficha do cliente')
    await click('Financeiro')
    await main.getByRole('row').filter({ hasText: 'Suporte Teste UI' }).click()
    await expect(main).toContainText('Paga')
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('técnico e cliente com escopo limitado, saldos e ações no contrato em execução', async ({
  page,
}) => {
  const x = await setup()
  const { main, click, field, act, errors } = ui(page)
  try {
    const id = await x.imported()
    await x.asUser(page, 2, '#contracts/' + id)
    await expect(main).toContainText('Plano de suporte')
    await expect(main).not.toContainText('R$')
    await expect(main).not.toContainText('Condições comerciais')
    await expect(page.locator('aside')).not.toContainText('Financeiro')
    await click('Atendimento e cobertura')
    await expect(main).toContainText('Equipamentos cobertos')
    await act('contracts.hours.register', () => field('Tempo (minutos)').fill('45'))
    await expect(main).toContainText('2h 15min')
    await act('contracts.visits.register', () => field('Quantidade de visitas').fill('1'))
    await expect(main.locator('.surface').filter({ hasText: 'Visitas' }).first()).toContainText('Saldo')
    expect((await x.read(id)).visits?.balance).toBe(1)
    expect((await x.read(id)).hours?.balance).toBe(135)
    await page.setViewportSize({ width: 375, height: 830 })
    await page.goto('about:blank')
    await x.asUser(page, 4, '#contracts/' + id)
    await expect(main).toContainText('1.234,56')
    await expect(main).not.toContainText('Texto interno')
    await expect(main).not.toContainText('Auditoria')
    await expect(main).not.toContainText('Duplicar')
    await click(/^Documentos/)
    await expect(main).toContainText('Nenhum documento disponível')
    await expect(main).not.toContainText('assinatura.pdf')
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('aditivo, simulação, reajuste, suspensão, retorno e encerramento pelo navegador', async ({
  page,
}) => {
  test.setTimeout(60000)
  const x = await setup()
  const { main, dialog, field, button, click, run, act, errors } = ui(page)
  try {
    const id = await x.imported()
    await x.upload(id, 'Aditivo')
    await x.upload(id, 'Encerramento')
    await x.asUser(page, 1, '#contracts/' + id)
    await expect(main).toContainText('Plano de suporte')
    await expect(button('Efetivar encerramento')).toHaveCount(0)
    await click(/^Alterações/)
    await act('contracts.amendments.create', async () => {
      await field('Descrição da solicitação').fill('Alteração do prazo técnico')
      await field('Justificativa').fill('Demanda registrada')
      await dialog.locator('summary').filter({ hasText: 'Cobertura, horas' }).click()
      await field('Tempo contratado (minutos)').fill('300')
    })
    await act('contracts.amendments.submit')
    await act('contracts.amendments.approve')
    await act('contracts.amendments.sign', () =>
      dialog
        .getByRole('combobox', { name: /Documento · Aditivo/, exact: true })
        .selectOption({ index: 1 }),
    )
    await act('contracts.amendments.apply')
    await expect(main).toContainText('Aplicado')
    expect((await x.read(id)).terms.minutes).toBe(300)
    await act('contracts.adjustments.create', async () => {
      await field('Descrição da solicitação').fill('Atualização anual')
      await field('Justificativa').fill('Aniversário')
      await field('Percentual apurado (%)').fill('5')
      await button('Simular reajuste', dialog).click()
      await expect(dialog).toContainText('1.296,29')
    })
    await act('contracts.adjustments.submit')
    await act('contracts.adjustments.approve')
    await act('contracts.commercial.value.approve')
    await act('contracts.adjustments.apply')
    await expect(main).toContainText('1.296,29')
    expect((await x.read(id)).invoices![0].original).toBe(123456)
    await act('contracts.lifecycle.suspend.request', async () => {
      await dialog
        .getByRole('combobox', { name: 'Motivo da suspensão', exact: true })
        .selectOption('Solicitação do cliente')
      await dialog
        .getByRole('combobox', { name: 'Cobrança durante a suspensão', exact: true })
        .selectOption('Interromper')
      await field('Justificativa').fill('Reforma do local')
      await field('Previsão de retorno').fill(daysAfter(today, 1))
    })
    await act('contracts.lifecycle.suspend.approve')
    await act('contracts.lifecycle.suspend.execute')
    await act('contracts.lifecycle.reactivate.request', async () => {
      await field('Descrição da solicitação').fill('Reabertura')
      await field('Justificativa').fill('Reforma concluída')
      await field(/Confirmei a regularização/).check()
    })
    await act('contracts.lifecycle.reactivate.approve')
    await act('contracts.lifecycle.reactivate.execute')
    await act('contracts.lifecycle.terminate.request', async () => {
      await dialog
        .getByRole('combobox', { name: 'Motivo do encerramento', exact: true })
        .selectOption('Acordo entre as partes')
      await field('Justificativa').fill('Mudança de cidade')
      await dialog
        .getByRole('combobox', { name: /Documento · Encerramento/, exact: true })
        .selectOption({ index: 1 })
    })
    await act('contracts.lifecycle.terminate.approve')
    await run('Checklist de encerramento', async () => {
      const items = dialog.getByRole('checkbox')
      await expect(items).toHaveCount(10)
      for (const check of await items.all()) await check.check()
    })
    await act('contracts.lifecycle.terminate.execute')
    await expect(main).toContainText('Encerrado')
    await click('Histórico')
    await expect(main).toContainText('Encerrou o contrato')
    expect((await x.read(id)).invoices).toHaveLength(1)
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('fichas, painéis e permissões cabem no celular e passam nas verificações de acessibilidade', async ({
  page,
}) => {
  test.setTimeout(90000)
  const x = await setup()
  const { readyNow, errors } = ui(page)
  try {
    const id = await x.imported()
    const invoice = (await x.read(id)).invoices![0].id
    await page.setViewportSize({ width: 360, height: 800 })
    await x.asUser(page, 1, '#contracts')
    for (const route of [
      'contracts',
      'contracts/' + id,
      'contracts/' + id + '?f=operation',
      'contracts/' + id + '?f=changes',
      'contracts?f=settings',
      'companies/' + x.companyId,
      'financial',
      'financial/' + invoice,
      'permissions',
      'permissions?f=users',
    ]) {
      await page.goto(x.base + '/#' + route)
      await expect.poll(() => page.url()).toContain('#' + route)
      await readyNow()
      await expect(page.locator('h1')).toBeVisible()
      await accessible(page)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(
        360,
      )
    }
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('cadastro PF sem contratação, contato, tabela de preço e atendimento avulso com aprovação prévia', async ({
  page,
}) => {
  const x = await setup()
  const { main, dialog, click, field, run, save, button, errors } = ui(page)
  try {
    await x.asUser(page, 1, '#companies')
    await click('Novo cliente')
    await dialog.getByRole('combobox', { name: 'Pessoa', exact: true }).selectOption('PF')
    await field('Nome completo').fill('Cliente de referência')
    await field('CPF').fill('111.222.333-44')
    await field('Cadastrar a matriz agora').uncheck()
    await expect(dialog).not.toContainText('condições comerciais')
    await expect(dialog).not.toContainText('Valor do contrato')
    await save()
    await expect(page.locator('h1')).toHaveText('Cliente de referência')
    await run('Nova unidade', async () => {
      await field('Primeira unidade').fill('Sede')
      await field('Responsável pela unidade').fill('Responsável interno')
      await dialog.locator('summary').filter({ hasText: 'Endereço da unidade' }).click()
      await field('Logradouro').fill('Rua de referência')
      await field('Cidade').fill('Jundiaí')
      await field('UF').fill('SP')
    })
    await click('Contatos')
    await run('Novo contato', async () => {
      await field('Nome do contato').fill('Responsável do projeto')
      await field('Responsável financeiro').check()
      await field('Aprova serviços').check()
    })
    await expect(main).toContainText('Responsável do projeto')
    await click('Contratos')
    await expect(main).toContainText('Nenhum contrato')
    await click('Financeiro')
    await expect(main).toContainText('Nenhuma cobrança')
    await page.goto(x.base + '/#contracts?f=prices')
    await run('Nova tabela de preços', async () => {
      await field('Nome').fill('Referência de atendimento')
      await field('Hora técnica remota (R$)').fill('175.50')
      await field('Atendimento mínimo (R$)').fill('80')
      await field('Prazo de pagamento (dias)').fill('7')
      await field('Forma de pagamento').fill('PIX')
      await field('Tabela padrão da TechPF').check()
      await field('Exigir aprovação prévia').check()
    })
    const pick = async () => {
      const combo = dialog.getByRole('combobox', { name: 'Cliente', exact: true })
      await combo.fill('referência')
      await dialog.getByRole('option', { name: /Cliente de referência/ }).click()
    }
    await click('Condições avulsas')
    await run('Definir condições', async () => {
      await pick()
      await expect(dialog).toContainText('175,50')
    })
    await expect(main).toContainText('Referência de atendimento')
    await page.goto(x.base + '/#financial')
    await click('Nova cobrança')
    await pick()
    await dialog
      .locator('summary')
      .filter({ hasText: /Calcular com/ })
      .click()
    await field(/Hora técnica remota/).fill('2')
    await button(/Usar.*351/, dialog).click()
    await field('Descrição da cobrança').fill('Chamado de duas horas')
    await expect(field('Valor original (R$)')).toHaveValue('351')
    await expect(field('Vencimento')).toHaveValue(daysAfter(today, 7))
    await field(/Aprovação prévia do cliente/).check()
    await save()
    await expect(page.locator('h1')).toHaveText('Chamado de duas horas')
    await expect(main).toContainText('351,00')
    await run('Cancelar cobrança', () => field('Justificativa').fill('Cancelamento da solicitação'))
    await expect(main).toContainText('Cancelada')
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('duplicação de perfil, exceções individuais, escopo e regra de aprovação por faixa', async ({
  page,
}) => {
  const x = await setup()
  const { main, dialog, click, field, save, button, run, errors } = ui(page)
  try {
    await x.asUser(page, 1, '#permissions')
    await main
      .locator('.access-card')
      .filter({ has: page.getByText('Técnico', { exact: true }) })
      .getByRole('button', { name: 'Duplicar' })
      .click()
    await field('Nome do perfil').fill('Técnico de consulta')
    await save()
    const card = main
      .locator('.access-card')
      .filter({ has: page.getByText('Técnico de consulta', { exact: true }) })
    await card.getByRole('button', { name: 'Editar perfil' }).click()
    await dialog.getByRole('textbox', { name: /Buscar permissão/ }).fill('contracts.hours.register')
    await field(/contracts\.hours\.register/).uncheck()
    await save()
    await click('Usuários e escopo')
    await main
      .locator('.biz-line')
      .filter({ hasText: 'Ana Souza' })
      .getByRole('button', { name: 'Atribuir permissões' })
      .click()
    await field('Técnico').uncheck()
    await field('Técnico de consulta').check()
    await field('Restringir unidades').check()
    await field('Clínica Horizonte · Filial').uncheck()
    await dialog.getByRole('textbox', { name: /Buscar permissão/ }).fill('contracts.visits.register')
    await dialog
      .getByRole('combobox', { name: /contracts\.visits\.register/, exact: true })
      .selectOption('deny')
    await save()
    const scope = await x.tech.data()
    expect(scope.units.filter((u) => u.companyId === x.companyId).map((u) => u.id)).toEqual([x.unitId])
    expect(scope.access.permissions).not.toContain('contracts.visits.register')
    expect(scope.access.permissions).not.toContain('contracts.hours.register')
    await page.goto(x.base + '/#contracts?f=settings')
    await run('Configurar Desconto comercial', async () => {
      await button('Adicionar faixa', dialog).click()
      await field('Desconto de (%)').fill('5.01')
      await field('Desconto até (%)').fill('10')
      await dialog.getByLabel('Exigir justificativa', { exact: true }).last().check()
      await dialog
        .getByLabel('Impedir aprovação pelo solicitante e autor', { exact: true })
        .last()
        .check()
    })
    await expect(main.locator('.biz-line').filter({ hasText: 'Desconto comercial' })).toContainText(
      '1 faixa',
    )
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('instalação limpa com login inicial, primeiro cadastro, catálogo, contrato importado e quitação', async ({
  page,
}) => {
  test.setTimeout(60000)
  const x = await instance(false)
  const { main, dialog, button, click, field, save, act, run, errors } = ui(page)
  try {
    for (const table of [
      'companies',
      'contracts',
      'units',
      'catalog',
      'receivables',
      'receipts',
      'assets',
    ])
      expect(x.store.one<{ n: number }>('SELECT count(*) AS n FROM ' + table)?.n).toBe(0)
    await page.goto(x.base)
    await page.getByLabel('Usuário ou e-mail').fill('admin')
    await page.getByLabel('Senha', { exact: true }).fill('admin')
    await page.getByRole('button', { name: 'Entrar', exact: true }).click()
    await expect(page.locator('h1')).toHaveText('Visão geral')
    await page.goto(x.base + '/#companies')
    await run('Novo cliente', () => field(/Razão social/).fill('Empresa de homologação'))
    await expect(page.locator('h1')).toHaveText('Empresa de homologação')
    await page.goto(x.base + '/#contracts')
    await click('Catálogo de serviços')
    await run('Novo serviço', () => button('Gerenciamento MikroTik', dialog).click())
    await expect(main).toContainText('Gerenciamento MikroTik')
    await click('Novo contrato')
    const combo = dialog.getByRole('combobox', { name: 'Cliente', exact: true })
    await combo.fill('empresa')
    await dialog.getByRole('option', { name: /Empresa de homologação/ }).click()
    await field('Nome do contrato').fill('Primeiro serviço')
    await field('Matriz').check()
    await field('Vigência indeterminada').check()
    await dialog.locator('summary').filter({ hasText: 'Serviços contratados' }).click()
    await dialog
      .getByRole('combobox', { name: 'Serviço do catálogo', exact: true })
      .selectOption({ label: 'Gerenciamento MikroTik' })
    await button('Vincular serviço', dialog).click()
    await dialog.locator('summary').filter({ hasText: 'Condições comerciais' }).click()
    await field('Valor do contrato (R$)').fill('499.99')
    await field('Dia de vencimento').fill('31')
    await field('Forma de pagamento').fill('PIX')
    await save('Salvar rascunho')
    await expect(main).toContainText('CT-00001')
    await click(/^Documentos/)
    const pdf = await PDFDocument.create()
    pdf.addPage().drawText('Documento isolado de teste')
    const buffer = Buffer.from(await pdf.save())
    await run('Anexar documento', async () => {
      await dialog
        .getByRole('combobox', { name: 'Tipo de documento', exact: true })
        .selectOption('Assinado')
      await dialog
        .locator('input[type=file]')
        .setInputFiles({ name: 'Assinatura.pdf', mimeType: 'application/pdf', buffer })
    })
    await expect(main).toContainText('Assinatura.pdf')
    await click('Resumo')
    await act('contracts.formalization.import', async () => {
      await field('Responsáveis pela assinatura').fill('Representantes')
      await field('Justificativa').fill('Importação da base')
    })
    await expect(main.locator('.biz-metric').first()).toContainText('Ativo')
    await click(/^Financeiro/)
    await main.getByRole('row').filter({ hasText: 'Primeiro serviço' }).click()
    await run('Registrar recebimento')
    await expect(main).toContainText('Paga')
    await page.reload()
    await expect(main).toContainText('499,99')
    expect(x.store.one<{ cents: number }>('SELECT cents FROM receipts')?.cents).toBe(49999)
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('perda da consulta comercial fecha o formulário aberto e retira os valores sem novo login', async ({
  page,
}) => {
  const x = await setup()
  const { main, dialog, click, errors } = ui(page)
  try {
    const id = await x.draft()
    const config = { profiles: [3], companies: [x.companyId], units: [x.unitId] }
    await x.admin.send('/access/users/2', { ...config, revision: 0 }, 'PUT')
    await x.asUser(page, 2, '#contracts/' + id)
    await expect(main).toContainText('1.234,56')
    await click('Editar rascunho')
    await expect(dialog).toContainText('Condições comerciais')
    await x.admin.send(
      '/access/users/2',
      { ...config, revision: 1, deny: ['contracts.commercial.view'] },
      'PUT',
    )
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(dialog).toHaveCount(0)
    await expect(main).toContainText('Plano de suporte')
    await expect(main).not.toContainText('1.234,56')
    await expect(main).not.toContainText('R$')
    await expect(main).not.toContainText('Editar rascunho')
    await expect(page.locator('.account')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('o cliente encontra no sino a proposta enviada e consulta apenas a versão publicada', async ({
  page,
}) => {
  const x = await setup()
  const { main, errors } = ui(page)
  try {
    const id = await x.draft({}, true)
    for (const op of ['negotiate', 'submit', 'approve', 'send']) await x.action(id, 'proposals.' + op)
    await x.asUser(page, 4)
    await page.getByRole('button', { name: 'Notificações', exact: true }).click()
    await page.getByRole('button', { name: /Proposta · Plano de suporte/ }).click()
    await expect(main).toContainText(numberFor(id, 'proposal'))
    await expect(main).toContainText('1.234,56')
    await expect(main).not.toContainText('Texto interno inacessível')
    await expect(main).not.toContainText('Auditoria')
    await expect(main).not.toContainText('Converter em contrato')
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
test('convite pelo perfil financeiro e consulta sem acesso ao atendimento técnico', async ({ page }) => {
  const x = await setup()
  const { main, dialog, button, click, field, errors } = ui(page)
  try {
    await x.asUser(page, 1, '#team')
    await click('Novo acesso')
    await field('Nome completo').fill('Equipe de faturamento')
    await field('E-mail').fill('faturamento@example.test')
    await dialog.getByRole('combobox', { name: 'Perfil', exact: true }).selectOption('tech')
    await dialog
      .getByRole('combobox', { name: 'Perfil de trabalho', exact: true })
      .selectOption({ label: 'Financeiro' })
    await field('Clínica Horizonte').check()
    await button('Gerar convite', dialog).click()
    await expect(dialog.locator('.invite-code')).toBeVisible()
    await button('Concluir', dialog).click()
    const person = (await x.admin.data()).people.find((p) => p.name === 'Equipe de faturamento')!
    expect(person.profileNames).toEqual(['Financeiro'])
    await page.goto('about:blank')
    await x.asUser(page, person.id)
    await expect(main).toContainText('Abrir Financeiro')
    await expect(page.locator('aside')).not.toContainText('Diagnóstico')
    await expect(page.locator('aside')).not.toContainText('Inventário')
    await click('Abrir Financeiro')
    await expect(page.locator('h1')).toHaveText('Financeiro')
    await page.goto(x.base + '/#inventory')
    await expect(main).not.toContainText('Novo equipamento')
    await expect(main).toContainText('Abrir Financeiro')
    expect(errors).toEqual([])
  } finally {
    await x.close()
  }
})
