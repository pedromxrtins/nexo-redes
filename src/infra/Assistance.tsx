import { useEffect, useRef, useState } from 'react'
import { MonitorPlay, ScreenShare, ScreenShareOff } from 'lucide-react'
import type { Invitation, NodeView, SupportFrame } from '../../shared/infra.ts'
import { api, errText, stamp, text, usePortal } from '../portal.tsx'
import { Button, Field, FormModal, Info, Modal } from '../ui.tsx'
import { useRemote, Wait } from '../business/ui.tsx'
import { Reason, titleOf } from './common.tsx'

export function Invite({ n }: { n: NodeView }) {
  const p = usePortal()
  const path = '/infra/nodes/' + n.id + '/assistance'
  const r = useRemote<{ id: number; name: string }[]>(path)
  return (
    <FormModal
      title="Solicitar assistência visual"
      description={n.name + ' · ' + titleOf(p, n.unitId)}
      submit="Solicitar compartilhamento"
      disabled={!r.data?.length}
      onSave={async (fd) => {
        const result = await api<{ id: string; expiresAt: number }>(path, {
          recipient: +text(fd, 'person'),
          reason: text(fd, 'reason'),
        })
        p.show(<Viewer session={result.id} name={n.name} />)
        return false
      }}
    >
      {r.data?.length ? (
        <>
          <Field label="Participante da unidade" full>
            <select name="person" required defaultValue="">
              <option value="" disabled>
                Selecione a pessoa conectada
              </option>
              {r.data.map((v) => (
                <option value={v.id} key={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </Field>
          <Reason />
          <div className="wide">
            <Info>
              O cliente decide se deseja compartilhar uma janela no portal. O convite vale três minutos e
              a sessão dura até 15 minutos. Sem controle remoto ou gravação.
            </Info>
          </div>
        </>
      ) : r.data ? (
        <div className="wide">
          <Info>
            Vincule o endpoint ao inventário. A instalação precisa estar conectada e o participante deve
            ter a permissão de compartilhar uma janela na unidade.
          </Info>
        </div>
      ) : (
        <Wait {...r} />
      )}
    </FormModal>
  )
}
function Viewer({ session, name }: { session: string; name: string }) {
  const p = usePortal(),
    [frame, set] = useState<SupportFrame>()
  const [picture, show] = useState('')
  const [closed, end] = useState(false)
  useEffect(() => {
    const path = '/infra/assistance/' + session
    let mounted = true,
      timer = 0,
      at = 0
    async function read() {
      try {
        const r = await api<SupportFrame>(path + '/view?after=' + at)
        if (!mounted) return
        set(r)
        if (r.image) {
          show(r.image)
          at = r.at!
        }
        timer = window.setTimeout(read, r.state === 'live' ? 1000 : 1800)
      } catch {
        if (mounted) {
          end(true)
          show('')
        }
      }
    }
    void read()
    return () => {
      mounted = false
      clearTimeout(timer)
      void api(path + '/stop', {}).catch(() => {})
    }
  }, [session])
  return (
    <Modal title="Assistência visual" description={name} wide>
      <div className="modal-body stack">
        {closed ? (
          <Info>Sessão encerrada ou indisponível. Para continuar é necessário novo consentimento.</Info>
        ) : (
          <>
            {frame?.state === 'live' ? (
              <Info tone="green">
                Compartilhamento autorizado até {stamp(frame.expiresAt)}. Somente visualização.
              </Info>
            ) : (
              <Info>Aguardando o cliente autorizar na tela Meu portal. Mantenha esta janela aberta.</Info>
            )}
            {picture && (
              <img
                className="nd-view"
                src={'data:image/jpeg;base64,' + picture}
                alt="Janela compartilhada pelo cliente"
              />
            )}
          </>
        )}
        <Button variant={closed ? 'secondary' : 'danger'} icon={ScreenShareOff} onClick={p.close}>
          {closed ? 'Fechar' : 'Encerrar assistência'}
        </Button>
      </div>
    </Modal>
  )
}
export function Requests() {
  const p = usePortal()
  const [list, set] = useState<Invitation[]>([])
  useEffect(() => {
    let active = true,
      timer = 0
    async function check() {
      if (!active) return
      if (!document.hidden) {
        try {
          const rows = await api<Invitation[]>('/assistance')
          if (active) set(rows)
        } catch {
          if (active) set([])
        }
      }
      if (active) timer = window.setTimeout(check, 12000)
    }
    void check()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [])
  if (!list.length) return null
  return (
    <div className="nd-stack">
      {list.map((v) => (
        <Info key={v.id} icon={MonitorPlay}>
          <div className="nd-row">
            <strong>
              {v.operator} solicitou assistência visual neste equipamento · {v.endpoint}
            </strong>
            <Button
              variant="secondary"
              onClick={() =>
                p.show(
                  <Consent
                    invitation={v}
                    remove={() => set((rows) => rows.filter((x) => x.id !== v.id))}
                  />,
                )
              }
            >
              Revisar convite
            </Button>
          </div>
        </Info>
      ))}
    </div>
  )
}
function picture(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx || !video.videoWidth || !video.videoHeight) return ''
  for (const width of [1080, 840, 640, 420]) {
    const scale = Math.min(1, width / video.videoWidth, 800 / video.videoHeight)
    canvas.width = Math.floor(video.videoWidth * scale)
    canvas.height = Math.floor(video.videoHeight * scale)
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const v = canvas.toDataURL('image/jpeg', 0.63).split(',')[1]
    if (v?.length <= 88000) return v
  }
  return ''
}
function Consent({ invitation: v, remove }: { invitation: Invitation; remove: () => void }) {
  const p = usePortal()
  const stream = useRef<MediaStream | null>(null),
    video = useRef<HTMLVideoElement>(null),
    timer = useRef(0),
    mounted = useRef(false)
  const [started, set] = useState(0),
    [busy, wait] = useState(false),
    [error, warn] = useState(''),
    [agreed, tick] = useState(false)
  const path = '/assistance/' + v.id
  const close = () => {
    clearTimeout(timer.current)
    const media = stream.current
    stream.current = null
    media?.getTracks().forEach((t) => t.stop())
    if (video.current) video.current.srcObject = null
    void api(path + '/decision', { share: false }).catch(() => {})
    remove()
  }
  const end = () => {
    close()
    p.close()
  }
  useEffect(() => {
    mounted.current = true
    const stop = () => {
      if (stream.current) close()
    }
    window.addEventListener('pagehide', stop)
    return () => {
      mounted.current = false
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])
  async function start() {
    if (!agreed || busy) return
    wait(true)
    warn('')
    try {
      if (!navigator.mediaDevices?.getDisplayMedia)
        throw new Error(
          'Este navegador não permite compartilhar uma janela. Use um navegador compatível em HTTPS.',
        )
      const media = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 2 },
        audio: false,
        monitorTypeSurfaces: 'exclude',
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'exclude',
      } as DisplayMediaStreamOptions)
      const track = media.getVideoTracks()[0]
      const source = track?.getSettings().displaySurface
      if (!mounted.current || !track || !['browser', 'window'].includes(source || '')) {
        media.getTracks().forEach((t) => t.stop())
        throw new Error('Selecione somente uma janela ou uma aba compatível.')
      }
      stream.current = media
      track.addEventListener('ended', end, { once: true })
      const player = video.current!
      player.srcObject = media
      await player.play()
      if (!mounted.current || !stream.current) return
      const result = await api<{ expiresAt: number }>(path + '/decision', { share: true })
      if (!mounted.current || !stream.current) return
      set(result.expiresAt)
      const canvas = document.createElement('canvas')
      async function send() {
        if (!mounted.current || !stream.current) return
        if (track.readyState !== 'live' || Date.now() >= result.expiresAt) {
          end()
          return
        }
        try {
          const jpeg = picture(player, canvas)
          if (!jpeg) throw new Error()
          await api(path + '/frame', { jpeg })
          if (mounted.current && stream.current) timer.current = window.setTimeout(send, 1050)
        } catch {
          if (mounted.current) {
            close()
            set(0)
            warn('O compartilhamento terminou. Aguarde um novo convite.')
          }
        }
      }
      void send()
    } catch (e) {
      if (stream.current) close()
      if (mounted.current)
        warn(e instanceof DOMException ? 'Compartilhamento cancelado pelo navegador.' : errText(e))
    } finally {
      if (mounted.current) wait(false)
    }
  }
  return (
    <Modal
      title={started ? 'Compartilhando uma janela' : 'Convite de assistência visual'}
      description={v.operator + ' · ' + v.endpoint}
      wide
    >
      <div className="modal-body stack">
        <p>{v.reason}</p>
        {started ? (
          <Info tone="orange">
            O técnico está vendo a janela abaixo. O compartilhamento termina até {stamp(started)} ou
            quando você o encerrar.
          </Info>
        ) : (
          <>
            <Info>
              Mostre somente uma aba ou janela sem dados privados. O técnico verá imagens periódicas por
              até 15 minutos. A sessão não envia áudio nem permite controlar o computador.
            </Info>
            <label className="nd-check">
              <input type="checkbox" checked={agreed} onChange={(e) => tick(e.target.checked)} />
              Confirmo que estou no equipamento indicado e autorizo a visualização pelo técnico
              identificado acima.
            </label>
          </>
        )}
        <video
          className="nd-view"
          hidden={!started}
          ref={video}
          autoPlay
          playsInline
          muted
          aria-label="Prévia da janela compartilhada"
        />
        {error && <Info tone="red">{error}</Info>}
        <div className="nd-row">
          {!started && (
            <Button icon={ScreenShare} busy={busy} disabled={!agreed} onClick={start}>
              Escolher janela para compartilhar
            </Button>
          )}
          <Button variant={started ? 'danger' : 'secondary'} icon={ScreenShareOff} onClick={end}>
            {started ? 'Parar compartilhamento' : 'Recusar'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
