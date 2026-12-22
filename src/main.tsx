import Infrastructure from './infra/Infrastructure.tsx'
import './styles.css'
import Companies from './clients/Clients.tsx'
import Contracts from './contracts/Contracts.tsx'
import Financial from './financial/Financial.tsx'
import Permissions from './access/Permissions.tsx'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { AlertCircle, CheckCircle2, LoaderCircle } from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import type { Initial, Workspace } from '../shared/model.ts'
import {
  PortalContext,
  api,
  errText,
  groupById,
  setViewer,
  type Page,
  type Portal,
  type Route,
} from './portal.tsx'
import { Shell, allowed } from './Shell.tsx'
import Login from './Login.tsx'
import { Brand, Button } from './ui.tsx'
import Dashboard from './Dashboard.tsx'
import Tickets from './Tickets.tsx'
import { Inventory, Tasks, Backups } from './Assets.tsx'
import { Diagnostic, Configurator } from './Lab.tsx'
import { Rentals, Team, Audit } from './Management.tsx'

const screens = {
  overview: Dashboard,
  tickets: Tickets,
  inventory: Inventory,
  monitor: Infrastructure,
  companies: Companies,
  contracts: Contracts,
  financial: Financial,
  permissions: Permissions,
  tasks: Tasks,
  backups: Backups,
  diagnostic: Diagnostic,
  config: Configurator,
  rentals: Rentals,
  team: Team,
  audit: Audit,
}
function fromHash(): Route {
  const [path, query] = location.hash.slice(1).split('?')
  const [page, id] = path.split('/')
  return {
    page: Object.hasOwn(screens, page) ? (page as Page) : 'overview',
    id: Number(id) || undefined,
    filter: new URLSearchParams(query).get('f') || undefined,
  }
}
function App() {
  const [init, setInit] = useState<Initial>(),
    [ws, setWs] = useState<Workspace>(),
    [fatal, setFatal] = useState('')
  const [route, setRoute] = useState<Route>(fromHash)
  const [modal, setModal] = useState<ReactNode>(null),
    [alert, setAlert] = useState<{ msg: string; err: boolean }>()
  const seq = useRef(0),
    activeUser = useRef(0)
  const lookups = useMemo(
    () =>
      ws && {
        people: groupById(ws.people),
        assets: groupById(ws.assets),
        units: groupById(ws.units),
        companies: groupById(ws.companies),
        tickets: groupById(ws.tickets),
      },
    [ws],
  )
  const toast = (msg: string, err = false) => setAlert({ msg, err })
  useEffect(() => {
    const id = setTimeout(() => setAlert(undefined), 4500)
    return () => clearTimeout(id)
  }, [alert])
  function go(page: Page, id?: number, filter?: string) {
    const hash = '#' + page + (id ? '/' + id : '') + (filter ? '?f=' + encodeURIComponent(filter) : '')
    setModal(null)
    if (location.hash !== hash) history.pushState(null, '', hash)
    setRoute(fromHash())
    window.scrollTo(0, 0)
  }
  const rightsKey = useRef('')
  const lastAccess = useRef<Pick<Workspace, 'accessVersion' | 'access'> | null>(null)
  async function reload() {
    const cur = ++seq.current
    const next = await api<Workspace>('/workspace')
    if (seq.current !== cur) return
    if (activeUser.current && activeUser.current !== next.me.id) go('overview')
    const key = JSON.stringify([
      next.me.id,
      next.access.permissions,
      next.access.external,
      next.access.contractUnitIds,
      next.canOpen,
    ])
    const old = lastAccess.current?.access
    if (
      (rightsKey.current && rightsKey.current !== key) ||
      (old &&
        (old.companyIds.some((id) => !next.access.companyIds.includes(id)) ||
          old.unitIds.some((id) => !next.access.unitIds.includes(id))))
    )
      setModal(null)
    lastAccess.current = { access: next.access, accessVersion: next.accessVersion }
    rightsKey.current = key
    activeUser.current = next.me.id
    setViewer(next.me.id)
    setWs(next)
    setFatal('')
  }
  async function signedIn() {
    go('overview')
    await reload()
  }
  async function initSession() {
    try {
      setFatal('')
      const info = await api<Initial>('/init')
      setInit(info)
      if (info.me) await reload()
      else setWs(undefined)
    } catch (e) {
      setFatal(errText(e))
    }
  }
  function clearSession() {
    seq.current++
    lastAccess.current = null
    activeUser.current = 0
    setViewer()
    setWs(undefined)
    setModal(null)
    setAlert(undefined)
    setInit((i) => i && { ...i, first: false, me: null })
    go('overview')
  }
  useEffect(() => {
    const move = () => {
      setRoute(fromHash())
      setModal(null)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', move)
    window.addEventListener('session-expired', clearSession)
    void initSession()
    return () => {
      window.removeEventListener('hashchange', move)
      window.removeEventListener('session-expired', clearSession)
    }
  }, [])
  useEffect(() => {
    if (!ws) return
    let last = Date.now(),
      closed = false
    const idle = () => {
      last = Date.now()
    }
    const check = async () => {
      if (closed) return
      try {
        const { id, accessVersion } = await api<{ id: number; accessVersion: string }>('/identity')
        if (closed) return
        if (
          id !== activeUser.current ||
          accessVersion !== lastAccess.current?.accessVersion ||
          (document.visibilityState === 'visible' && Date.now() - last < 30000)
        )
          await reload()
      } catch (e) {
        if (!closed && activeUser.current) toast(errText(e), true)
      }
    }
    const timer = setInterval(check, 30000)
    window.addEventListener('pointerdown', idle)
    window.addEventListener('keydown', idle)
    window.addEventListener('focus', check)
    return () => {
      closed = true
      clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('keydown', idle)
      window.removeEventListener('pointerdown', idle)
    }
  }, [ws?.me.id])
  if (fatal)
    return (
      <div className="login-page">
        <div className="login-wrap stack">
          <Brand />
          <div className="login-card stack">
            <h2>Falha ao carregar o portal</h2>
            <p>{fatal}</p>
            <Button onClick={() => void initSession()}>Tentar de novo</Button>
          </div>
        </div>
      </div>
    )
  if (!ws || !lookups)
    return init && !init.me ? (
      <Login data={init} done={signedIn} />
    ) : (
      <div className="loading">
        <LoaderCircle className="spin" /> Carregando o portal…
      </div>
    )
  const safe = allowed(route.page, ws.me.role, ws.rentalsEnabled, ws.access)
    ? route
    : { page: 'overview' as const }
  const Current = screens[safe.page]
  const context: Portal = {
    ...ws,
    route: safe,
    go,
    show: setModal,
    close: () => setModal(null),
    toast,
    reload,
    person: (id) => (id ? lookups.people.get(id) : undefined),
    unit: (id) => lookups.units.get(id),
    asset: (id) => lookups.assets.get(id),
    ticket: (id) => lookups.tickets.get(id),
    company: (uid) => lookups.companies.get(lookups.units.get(uid)?.companyId || 0),
    logout: async () => {
      try {
        await api('/logout', {})
        clearSession()
      } catch (e) {
        toast(errText(e), true)
      }
    },
    mutate: async (url, body = {}, method = 'POST', success) => {
      const result = await api(url, body, method)
      await reload()
      if (success) toast(success)
      return result
    },
  }
  return (
    <PortalContext.Provider value={context}>
      <Shell key={ws.me.id}>
        <Current key={JSON.stringify(safe)} />
      </Shell>
      {modal}
      {alert && (
        <div className={'toast ' + (alert.err ? 'err' : '')} role="status">
          {alert.err ? <AlertCircle size={19} /> : <CheckCircle2 size={19} />}
          {alert.msg}
        </div>
      )}
    </PortalContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
