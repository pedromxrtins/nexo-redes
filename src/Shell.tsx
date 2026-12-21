import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  Archive,
  ArrowRight,
  Bell,
  Building2,
  KeyRound,
  ChevronDown,
  CircleHelp,
  ClipboardCheck,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  PanelLeft,
  Router,
  Satellite,
  Search,
  Ticket,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { AccountDialog } from './Account.tsx'
import { dateKey, protocol, roles } from '../shared/model.ts'
import { brDate, match, usePortal, type Page } from './portal.tsx'
import { Avatar, Badge, Brand, Button, Empty, IconButton, Info, Modal, SearchBox } from './ui.tsx'

const links: Record<Page, [string, LucideIcon]> = {
  overview: ['Visão geral', LayoutDashboard],
  tickets: ['Chamados', Ticket],
  companies: ['Clientes', Building2],
  inventory: ['Inventário', Monitor],
  tasks: ['Pendências', ClipboardCheck],
  backups: ['Backups', Archive],
  diagnostic: ['Diagnóstico', Activity],
  config: ['Configurador', Router],
  rentals: ['Locações', Satellite],
  team: ['Equipe e acessos', Users],
  audit: ['Auditoria', History],
}
const groups: [string, Page[]][] = [
  ['Operação', ['overview', 'tickets', 'companies', 'inventory', 'tasks']],
  ['Ferramentas', ['backups', 'diagnostic', 'config', 'rentals']],
  ['Administração', ['team', 'audit']],
]
export function allowed(page: Page, role: string, rentals: boolean) {
  if (role === 'client') return ['overview', 'tickets', 'inventory'].includes(page)
  if (page === 'rentals') return rentals
  if (page === 'team') return role === 'admin'
  return true
}

function Help() {
  const p = usePortal()
  return (
    <Modal title="Ajuda e atalhos">
      <div className="modal-body stack">
        <h3>Busca rápida</h3>
        <p>
          Use <kbd>Ctrl</kbd> + <kbd>K</kbd> para procurar um chamado, equipamento ou cliente.{' '}
          <kbd>Esc</kbd> fecha a janela atual.
        </p>
        {p.me.role !== 'client' ? (
          <>
            <h3>Na visita técnica</h3>
            <p>
              Abra o cliente, confira a unidade e vincule os equipamentos ao chamado. Na ficha de cada
              roteador, confira a versão do sistema, a referência do cofre e a última cópia disponível.
            </p>
            <h3>Notas e anexos</h3>
            <p>
              Apenas a equipe lê notas internas. Respostas públicas ficam disponíveis ao cliente
              solicitante. Guarde senhas somente no cofre externo.
            </p>
            <h3>Ferramentas de rede</h3>
            <p>
              Use exportações revisadas no diagnóstico e teste propostas de configuração em bancada. O
              Nexo não acessa os roteadores.
            </p>
          </>
        ) : (
          <>
            <h3>Acompanhe o atendimento</h3>
            <p>
              Abra um chamado descrevendo o impacto. Você pode responder, anexar uma imagem ou PDF e
              reabrir um chamado resolvido.
            </p>
          </>
        )}
      </div>
    </Modal>
  )
}
function SearchModal() {
  const p = usePortal(),
    [q, set] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const id = requestAnimationFrame(() => ref.current?.querySelector('input')?.focus())
    return () => cancelAnimationFrame(id)
  }, [])
  const hits: { title: string; type: string; detail: string; action: () => void; icon: LucideIcon }[] = []
  const client = p.me.role === 'client'
  const ip = q
    .trim()
    .split(/\s+/)
    .find((word) => /^(?:\d{1,3}\.){3}\d{1,3}$/.test(word))
  const devices = p.assets.filter(
    (a) =>
      (!ip || a.ip === ip) &&
      match(
        q,
        a.name,
        a.ip,
        a.serial,
        a.model,
        a.kind,
        p.company(a.unitId)?.name,
        p.unit(a.unitId)?.name,
      ),
  )
  const ambiguous = !!ip && devices.length > 1
  for (const t of p.tickets
    .filter((t) => match(q, protocol(t.id), t.title, t.requester, p.company(t.unitId)?.name))
    .slice(0, q ? 6 : 3))
    hits.push({
      type: 'Chamado',
      title: protocol(t.id) + ' · ' + t.title,
      detail: t.status,
      action: () => p.go('tickets', t.id),
      icon: Ticket,
    })
  if (!client)
    for (const c of p.companies.filter((c) => match(q, c.name, c.doc, c.email)).slice(0, q ? 4 : 2))
      hits.push({
        type: 'Cliente',
        title: c.name,
        detail: c.email,
        action: () => p.go('companies', c.id),
        icon: Building2,
      })
  for (const a of devices.slice(0, ip ? 50 : q ? 8 : 2))
    hits.push({
      type: a.kind,
      title: a.name,
      detail: [a.ip, p.company(a.unitId)?.name, p.unit(a.unitId)?.name].filter(Boolean).join(' · '),
      action: () => p.go('inventory', a.id),
      icon: Monitor,
    })
  return (
    <Modal title="Busca rápida">
      <div
        className="modal-body search-results"
        ref={ref}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !ambiguous) hits[0]?.action()
        }}
      >
        <SearchBox
          value={q}
          set={set}
          placeholder={client ? 'Chamados e equipamentos' : 'Nome, protocolo, IP ou número de série'}
        />
        {ambiguous && (
          <Info>
            {devices.length} equipamentos com este IP. Escolha a unidade ou acrescente o nome do cliente à
            busca.
          </Info>
        )}
        {hits.length ? (
          hits.map((r, i) => (
            <button key={i} className="menu-row" onClick={r.action}>
              <r.icon size={19} />
              <span>
                <b>{r.title}</b>
                <small>{r.type + ' · ' + r.detail}</small>
              </span>
              <ArrowRight size={15} />
            </button>
          ))
        ) : (
          <Empty />
        )}
      </div>
    </Modal>
  )
}
export function Shell({ children }: { children: ReactNode }) {
  const p = usePortal()
  const [collapsed, setCollapsed] = useState(false),
    [mobile, setMobile] = useState(false),
    [popup, setPopup] = useState('')
  const header = useRef<HTMLDivElement>(null)
  const client = p.me.role === 'client'
  const active = p.tickets.filter((t) => t.status !== 'Resolvido')
  const tasks = p.tasks.filter((t) => !t.doneAt && t.due <= dateKey())
  const waiting = active.filter((t) => (client ? t.status === 'Aguardando cliente' : !t.assigneeId))
  const toggle = (key: string) => setPopup((v) => (v === key ? '' : key))
  const openSearch = () => {
    setPopup('')
    p.show(<SearchModal />)
  }
  useEffect(() => {
    setPopup('')
    setMobile(false)
  }, [p.route])
  useLayoutEffect(() => {
    const click = (e: PointerEvent) => {
      if (!header.current?.contains(e.target as Node)) setPopup('')
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPopup('')
        setMobile(false)
      }
      if (
        !document.querySelector('dialog[open]') &&
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'k'
      ) {
        e.preventDefault()
        openSearch()
      }
    }
    document.addEventListener('pointerdown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', click)
      document.removeEventListener('keydown', key)
    }
  })
  useEffect(() => {
    document.title =
      (client && p.route.page === 'overview' ? 'Meu portal' : links[p.route.page][0]) + ' · Nexo'
  }, [p.route, client])
  return (
    <div className={'shell ' + (collapsed ? 'collapsed ' : '') + (mobile ? 'drawer' : '')}>
      {mobile && (
        <button
          type="button"
          aria-label="Fechar navegação"
          className="scrim"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className="sidebar">
        <div className="side-top">
          <button type="button" aria-label="Início" onClick={() => p.go('overview')}>
            <Brand />
          </button>
          <IconButton className="mobile" label="Fechar menu" icon={X} onClick={() => setMobile(false)} />
        </div>
        <nav aria-label="Navegação principal">
          {groups.map(([label, pages]) => {
            const items = pages.filter((page) => allowed(page, p.me.role, p.rentalsEnabled))
            if (!items.length) return null
            return (
              <div className="nav-group" key={label}>
                <div className="nav-label">{client ? 'Meu portal' : label}</div>
                {items.map((page) => {
                  const [name, Icon] = links[page]
                  const count = page === 'tickets' ? active.length : 0
                  return (
                    <button
                      type="button"
                      key={page}
                      aria-current={p.route.page === page ? 'page' : undefined}
                      aria-label={name}
                      title={collapsed ? name : undefined}
                      onClick={() => {
                        p.go(page)
                        setMobile(false)
                      }}
                    >
                      <Icon size={18.5} strokeWidth={1.85} />
                      <span>{client && page === 'inventory' ? 'Equipamentos' : name}</span>
                      {count > 0 && <b>{count}</b>}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </nav>
        <div className="side-bottom">
          <button
            type="button"
            aria-label="Ajuda e atalhos"
            onClick={() => {
              setMobile(false)
              p.show(<Help />)
            }}
          >
            <CircleHelp size={18} />
            <span>Ajuda e atalhos</span>
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar" ref={header}>
          <div className="header-left">
            <IconButton
              className="desktop"
              label={collapsed ? 'Expandir menu' : 'Recolher menu'}
              icon={PanelLeft}
              onClick={() => setCollapsed((v) => !v)}
            />
            <IconButton
              className="mobile"
              label="Abrir menu"
              icon={Menu}
              onClick={() => setMobile(true)}
              size={21}
            />
            <span className="mobile">
              <Brand />
            </span>
            <span className="vert-rule desktop" />
            <button
              className="global-search"
              type="button"
              onClick={openSearch}
              aria-label="Busca rápida"
            >
              <Search size={18} />
              <span>{client ? 'Buscar no portal...' : 'Buscar clientes, chamados, IPs...'}</span>
              <kbd>Ctrl K</kbd>
            </button>
          </div>
          <div className="header-right">
            {p.security.initialPassword && (
              <button
                className="initial-password"
                type="button"
                aria-label="Trocar senha inicial"
                title="Trocar senha inicial"
                onClick={() => p.show(<AccountDialog />)}
              >
                <KeyRound size={16} />
                <span>Trocar senha inicial</span>
              </button>
            )}
            <div className="pop-anchor">
              <IconButton
                label="Notificações"
                icon={Bell}
                size={20}
                className={waiting.length + tasks.length ? 'has-alert' : ''}
                onClick={() => toggle('notifications')}
              />
              {popup === 'notifications' && (
                <div className="popup pop-notifications">
                  <h3>Notificações</h3>
                  {!tasks.length && !waiting.length && <p className="muted">Tudo em dia por aqui.</p>}
                  {tasks.slice(0, 4).map((t) => (
                    <button key={t.id} className="menu-row" onClick={() => p.go('inventory', t.assetId)}>
                      <ClipboardCheck size={18} />
                      <span>
                        <b>{t.title}</b>
                        <small>
                          {p.company(p.asset(t.assetId)!.unitId)?.name} · {brDate(t.due)}
                        </small>
                      </span>
                    </button>
                  ))}
                  {waiting.slice(0, 4).map((t) => (
                    <button key={t.id} className="menu-row" onClick={() => p.go('tickets', t.id)}>
                      <Ticket size={18} />
                      <span>
                        <b>{t.title}</b>
                        <small>
                          {client ? 'Aguardando sua resposta' : 'Sem responsável'} · {protocol(t.id)}
                        </small>
                      </span>
                    </button>
                  ))}
                  {!!tasks.length && (
                    <Button variant="ghost" onClick={() => p.go('tasks')}>
                      Todas as pendências
                    </Button>
                  )}
                </div>
              )}
            </div>
            <span className="vert-rule" />
            <div className="pop-anchor">
              <button
                className="account"
                type="button"
                aria-label="Minha conta"
                aria-expanded={popup === 'account'}
                onClick={() => toggle('account')}
              >
                <Avatar name={p.me.name} round />
                <span>
                  <strong>{p.me.name}</strong>
                  <small>{roles[p.me.role]}</small>
                </span>
                <ChevronDown size={15} />
              </button>
              {popup === 'account' && (
                <div className="popup">
                  <h3>{p.me.name}</h3>
                  <p className="muted small">{p.me.email || p.me.username}</p>
                  <div className="popup-badges">
                    <Badge tone="purple">{roles[p.me.role]}</Badge>
                    {p.security.twoFactor && <Badge tone="green">2FA ativo</Badge>}
                  </div>
                  <button
                    type="button"
                    className="menu-row"
                    onClick={() => {
                      setPopup('')
                      p.show(<AccountDialog />)
                    }}
                  >
                    <KeyRound size={18} />
                    <b>Senha e segurança</b>
                  </button>
                  <button
                    type="button"
                    className="menu-row"
                    onClick={() => {
                      setPopup('')
                      p.show(<Help />)
                    }}
                  >
                    <CircleHelp size={18} />
                    <b>Ajuda e atalhos</b>
                  </button>
                  <button type="button" className="menu-row" onClick={() => void p.logout()}>
                    <LogOut size={18} />
                    <b>Sair da conta</b>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main>{children}</main>
      </div>
    </div>
  )
}
