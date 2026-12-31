'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Mail, ShieldCheck } from 'lucide-react'
import { Wait } from './common'

export function EmailLogin({ mailtrap }: { mailtrap?: boolean }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [sent, setSent] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, lock] = useState(false)
  const [wait, setWait] = useState(0)
  const codeRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait((v) => Math.max(0, v - 1)), 1000)
    return () => clearTimeout(timer)
  }, [wait])
  useEffect(() => {
    if (sent) codeRef.current?.focus()
  }, [sent])
  async function submit(verify: boolean) {
    if (busy) return
    setError('')
    setNotice('')
    lock(true)
    try {
      const address = email.trim()
      const response = await fetch(verify ? '/api/auth/verify' : '/api/auth/code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          verify ? { email: address, code, name: name.trim() || undefined } : { email: address },
        ),
      })
      const payload = await response.json()
      if (!response.ok || !payload.ok) {
        if (response.status === 429) setWait(Math.max(1, Number(response.headers.get('Retry-After')) || 60))
        setError(payload.error || 'Não foi possível continuar. Tente de novo.')
        return
      }
      if (verify) {
        location.reload()
        return
      }
      if (sent) setNotice('Novo código enviado. Use o mais recente.')
      setSent(true)
      setCode('')
      setWait(60)
    } catch {
      setError('Falha de conexão. Confira sua rede e tente novamente.')
    } finally {
      lock(false)
    }
  }
  return (
    <form
      className="email-login stack"
      onSubmit={(e) => {
        e.preventDefault()
        void submit(sent)
      }}
    >
      <div className="mail-head">
        {sent ? <ShieldCheck size={32} /> : <Mail size={32} />}
        <h2>{sent ? 'Confira seu e-mail' : 'Entrar ou criar conta'}</h2>
        {mailtrap ? (
          <p>
            {sent ? (
              <>
                Procure <b>{email.trim()}</b> na caixa do <b>Mailtrap</b>. O código vale por 10 minutos.
              </>
            ) : (
              <>
                Neste teste, o código chega à caixa do <b>Mailtrap</b>.
              </>
            )}
          </p>
        ) : sent ? (
          <p>
            Enviamos um código de 6 dígitos para <b>{email.trim()}</b>. Ele vale por 10 minutos.
          </p>
        ) : (
          <p>Você vai receber um código de 6 dígitos por e-mail.</p>
        )}
      </div>
      {!sent ? (
        <label>
          Seu e-mail
          <input
            required
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            placeholder="voce@exemplo.com"
            value={email}
            disabled={busy}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
      ) : (
        <>
          <label>
            Código de 6 dígitos
            <input
              className="otp-input"
              ref={codeRef}
              name="otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              required
              value={code}
              placeholder="000000"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </label>
          <label>
            Nome para o primeiro acesso
            <input
              autoComplete="name"
              minLength={2}
              maxLength={60}
              value={name}
              placeholder="Nome ou apelido (opcional)"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        </>
      )}
      {error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <small className="lime" role="status">
          {notice}
        </small>
      )}
      <button className="primary full" disabled={busy || (sent && code.length !== 6)}>
        {sent ? 'Verificar e entrar' : 'Receber código'}
        {busy ? <Wait /> : <ArrowRight size={18} />}
      </button>
      {sent && (
        <div className="row between wrap">
          <button
            type="button"
            className="text-btn"
            disabled={busy}
            onClick={() => {
              setSent(false)
              setError('')
              setNotice('')
              setCode('')
            }}
          >
            Trocar e-mail
          </button>
          <button
            type="button"
            className="text-btn"
            disabled={busy || wait > 0}
            onClick={() => void submit(false)}
          >
            {wait ? 'Reenviar em ' + wait + 's' : 'Reenviar código'}
          </button>
        </div>
      )}
    </form>
  )
}
