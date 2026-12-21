import { useState } from 'react'
import { KeyRound, ShieldCheck } from 'lucide-react'
import { api, errText, text, usePortal } from './portal.tsx'
import { Button, ErrorLine, Field, FormModal, Info } from './ui.tsx'

type Setup = { qr: string; secret: string; challenge: string }
export function Enrollment({ qr, secret }: { qr: string; secret: string }) {
  return (
    <div className="qr">
      <strong>Cadastre no seu autenticador</strong>
      <img src={qr} width={184} height={184} alt="QR code para autenticação em dois fatores" />
      <details>
        <summary>Chave manual</summary>
        <code>{secret}</code>
      </details>
    </div>
  )
}
export function AuthenticatorField() {
  return (
    <Field label="Código do autenticador" full>
      <input
        name="otp"
        inputMode="numeric"
        pattern="[0-9]{6}"
        autoComplete="one-time-code"
        placeholder="000000"
        maxLength={6}
        required
      />
    </Field>
  )
}
export function AccountDialog() {
  const p = usePortal()
  const [setup, setSetup] = useState<Setup>(),
    [pending, setPending] = useState(false),
    [error, setError] = useState('')
  const initial = p.security.initialPassword
  const start = async () => {
    setPending(true)
    setError('')
    try {
      setSetup(await api<Setup>('/account/authenticator', {}))
    } catch (e) {
      setError(errText(e))
    } finally {
      setPending(false)
    }
  }
  return (
    <FormModal
      title="Senha e segurança"
      description={p.me.username ? 'Usuário · ' + p.me.username : p.me.email}
      submit="Salvar alterações"
      disabled={pending}
      onSave={async (fd) => {
        const pass = String(fd.get('newPassword') || '')
        if (pass !== String(fd.get('confirm') || '')) throw new Error('As novas senhas não coincidem.')
        await p.mutate(
          '/account/security',
          {
            currentPassword: String(fd.get('currentPassword')),
            newPassword: pass || undefined,
            name: text(fd, 'name'),
            email: text(fd, 'email') || undefined,
            otp: text(fd, 'otp'),
            challenge: setup?.challenge,
          },
          'POST',
          'Conta atualizada. As outras sessões foram encerradas.',
        )
      }}
    >
      {initial && (
        <div className="wide">
          <Info tone="orange" icon={KeyRound}>
            A senha inicial ainda está ativa. Escolha uma senha pessoal antes de cadastrar dados reais.
          </Info>
        </div>
      )}
      <Field label="Nome completo" full>
        <input
          name="name"
          autoComplete="name"
          defaultValue={p.me.name}
          maxLength={100}
          minLength={2}
          required
        />
      </Field>
      {p.me.username && (
        <Field
          label="E-mail da conta"
          full
          hint="Opcional. Você pode continuar entrando com seu usuário."
        >
          <input
            type="email"
            autoComplete="email"
            name="email"
            maxLength={180}
            defaultValue={p.me.email}
            required={!!p.me.email}
          />
        </Field>
      )}
      <Field label="Senha atual" full>
        <input
          name="currentPassword"
          autoComplete="current-password"
          type="password"
          maxLength={200}
          required
        />
      </Field>
      <Field label="Nova senha" hint="Mínimo de 12 caracteres.">
        <input
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={200}
          required={initial}
        />
      </Field>
      <Field label="Confirmar nova senha">
        <input
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={200}
          required={initial}
        />
      </Field>
      {p.me.role !== 'client' && !p.security.twoFactor && (
        <div className="wide stack">
          {setup ? (
            <>
              <Enrollment qr={setup.qr} secret={setup.secret} />
              <p className="muted small">
                O QR vale por 10 minutos. A ativação só ocorre após salvar as alterações.
              </p>
            </>
          ) : (
            <Info icon={ShieldCheck}>
              O acesso por HTTPS exige autenticação em dois fatores para a equipe.
            </Info>
          )}
          <Button
            variant="secondary"
            icon={ShieldCheck}
            busy={pending}
            onClick={() => (setup ? setSetup(undefined) : void start())}
          >
            {setup ? 'Cancelar ativação' : 'Ativar autenticador'}
          </Button>
          <ErrorLine error={error} />
        </div>
      )}
      {(p.security.twoFactor || setup) && <AuthenticatorField />}
    </FormModal>
  )
}
