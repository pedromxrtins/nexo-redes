import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound, KeyRound } from 'lucide-react'
import { api, ApiError, errText, text } from './portal.tsx'
import type { Initial } from '../shared/model.ts'
import { Brand, Button, ErrorLine, Field } from './ui.tsx'
import { AuthenticatorField, Enrollment } from './Account.tsx'
import './login.css'

type Invite = { name: string; email: string; qr: string; secret: string }
export default function Login({ data, done }: { data: Initial; done: () => Promise<void> }) {
  const [mode, setMode] = useState<'login' | 'code' | 'enroll'>(data.first ? 'code' : 'login')
  const [invite, setInvite] = useState<Invite>(),
    [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [reveal, setReveal] = useState(false),
    [needOtp, setOtp] = useState(false)
  const login = mode === 'login',
    activate = mode === 'enroll'
  useEffect(() => {
    document.title = 'Acesso · Nexo'
  }, [])
  useEffect(() => {
    if (needOtp) document.querySelector<HTMLInputElement>('.access-form input[name="otp"]')?.focus()
  }, [needOtp])
  function change(next: typeof mode) {
    setMode(next)
    setError('')
    setReveal(false)
    setOtp(false)
    if (next !== 'enroll') {
      setInvite(undefined)
      setCode('')
    }
  }
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const fd = new FormData(e.currentTarget)
    setError('')
    setBusy(true)
    try {
      if (mode === 'code') {
        setInvite(await api<Invite>('/invite', { code: code.trim() }))
        change('enroll')
        return
      }
      const password = String(fd.get('password')),
        otp = text(fd, 'otp')
      if (login) await api('/login', { username: text(fd, 'username'), password, otp })
      else
        await api('/activate', {
          password,
          otp,
          name: text(fd, 'name'),
          email: text(fd, 'email'),
          code: code.trim(),
        })
      await done()
    } catch (e) {
      if (e instanceof ApiError && e.requiresOtp) {
        setOtp(true)
        setReveal(false)
      } else setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="access-screen">
      <div className="access-identity">
        <Brand />
        <div className="access-showcase">
          <img src="/network.svg" alt="" width="640" height="404" />
          <div className="access-intro">
            <h2>Gestão de redes e suporte</h2>
            <p>Equipamentos, chamados e configurações de cada cliente em um só lugar.</p>
          </div>
        </div>
      </div>
      <div className="access-panel">
        <div className="access-form">
          <h1>
            {login
              ? 'Acesse o portal'
              : activate
                ? 'Crie seu acesso'
                : data.first
                  ? 'Primeiro acesso'
                  : 'Ative sua conta'}
          </h1>
          <p>
            {login
              ? needOtp
                ? 'Confirme o acesso com o código do autenticador.'
                : 'Entre com seu usuário ou e-mail e senha.'
              : activate
                ? 'Escolha uma senha pessoal com pelo menos 12 caracteres.'
                : data.first
                  ? 'Use o código de uso único do terminal para cadastrar o administrador.'
                  : 'Cole o código que você recebeu do administrador.'}
          </p>
          <form key={mode} onSubmit={send}>
            {mode === 'code' ? (
              <Field label="Código de ativação">
                <input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="off"
                />
              </Field>
            ) : (
              <>
                {activate && (
                  <Field label="Nome completo">
                    <input
                      name="name"
                      autoComplete="name"
                      defaultValue={invite?.name}
                      readOnly={!!invite?.name}
                      required
                      minLength={2}
                      maxLength={100}
                    />
                  </Field>
                )}
                <Field label={login ? 'Usuário ou e-mail' : 'E-mail'}>
                  <span className="access-input">
                    <UserRound size={18} aria-hidden />
                    <input
                      name={login ? 'username' : 'email'}
                      type={login ? 'text' : 'email'}
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder={login ? 'Seu usuário ou e-mail' : 'voce@empresa.com.br'}
                      required
                      defaultValue={activate ? invite?.email : undefined}
                      maxLength={180}
                      readOnly={activate && !!invite?.email}
                      onChange={() => setOtp(false)}
                    />
                  </span>
                </Field>
                <div className="field">
                  <label htmlFor="account-pass">Senha</label>
                  <div className="access-input access-password">
                    <LockKeyhole size={18} aria-hidden />
                    <input
                      id="account-pass"
                      name="password"
                      type={reveal ? 'text' : 'password'}
                      required
                      placeholder={login ? 'Sua senha' : 'Crie uma senha'}
                      autoComplete={login ? 'current-password' : 'new-password'}
                      minLength={activate ? 12 : 1}
                      maxLength={200}
                    />
                    <button
                      aria-label={reveal ? 'Ocultar senha' : 'Mostrar senha'}
                      className="icon-btn"
                      type="button"
                      onClick={() => setReveal(!reveal)}
                    >
                      {reveal ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
                {activate && invite?.qr && <Enrollment qr={invite.qr} secret={invite.secret} />}
                {(needOtp || (activate && invite?.qr)) && <AuthenticatorField />}
              </>
            )}
            <ErrorLine error={error} />
            <Button type="submit" busy={busy}>
              {login ? 'Entrar' : activate ? 'Ativar e entrar' : 'Continuar'}
              {!busy && <ArrowRight size={18} />}
            </Button>
          </form>
          {(!data.first || activate) && (
            <div className="access-secondary">
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => change(login || data.first ? 'code' : 'login')}
              >
                {login && <KeyRound size={16} />}
                {login
                  ? 'Tenho um código de ativação'
                  : data.first
                    ? 'Usar outro código'
                    : 'Voltar ao login'}
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
