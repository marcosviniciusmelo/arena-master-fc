'use client'
import { useEffect, useState } from 'react'
import { BellRing, BellPlus, Share, X } from 'lucide-react'
import { useGame } from './common'

type Stage = 'hidden' | 'loading' | 'install' | 'unsupported' | 'blocked' | 'ready' | 'enabled' | 'failed'
type Setup = {
  registration: ServiceWorkerRegistration
  key: Uint8Array<ArrayBuffer>
  current: PushSubscription | null
}

async function settings(type: 'status' | 'subscribe' | 'unsubscribe', subscription: PushSubscription | null) {
  const response = await fetch('/api/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, subscription }),
  })
  if (!response.ok) throw Error('push')
  return (await response.json()) as { publicKey: string; enabled: boolean }
}

export function useOfferPush(userId?: string) {
  const [stage, setStage] = useState<Stage>('hidden')
  const [setup, setSetup] = useState<Setup>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [dismissed, setDismissed] = useState(true)
  const [attempt, retry] = useState(0)
  const preference = 'arena:push-hint:' + userId
  function dismiss() {
    setDismissed(true)
    try {
      localStorage.setItem(preference, '1')
    } catch {}
  }

  useEffect(() => {
    setSetup(undefined)
    setError('')
    if (!userId) return setStage('hidden')
    try {
      setDismissed(localStorage.getItem(preference) === '1')
    } catch {}
    const ios =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    const installed =
      matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone
    if (ios && !installed) return setStage('install')
    if (
      !window.isSecureContext ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    )
      return setStage('unsupported')
    if (Notification.permission === 'denied') return setStage('blocked')
    let active = true
    setStage('loading')
    async function check() {
      await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      const registration = await navigator.serviceWorker.ready
      let current = await registration.pushManager.getSubscription()
      if (!active) return
      const { enabled, publicKey } = await settings('status', current)
      if (!active) return
      const encoded = publicKey.replace(/-/g, '+').replace(/_/g, '/')
      const key = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
      // A restored installation may still be bound to the previous database's key.
      const previous = current?.options.applicationServerKey
      if (
        previous &&
        (previous.byteLength !== key.length || new Uint8Array(previous).some((v, i) => v !== key[i]))
      ) {
        await current?.unsubscribe()
        current = null
      }
      if (!active) return
      setSetup({ registration, key, current })
      setStage(enabled && current && Notification.permission === 'granted' ? 'enabled' : 'ready')
    }
    void check().catch(() => {
      if (active) setStage('failed')
    })
    return () => {
      active = false
    }
  }, [userId, preference, attempt])

  async function toggle() {
    if (saving) return
    if (!setup) return retry((n) => n + 1)
    const { registration, key, current } = setup
    setSaving(true)
    setError('')
    try {
      if (stage === 'enabled' && current) {
        await settings('unsubscribe', current)
        await current.unsubscribe().catch(() => false)
        setSetup({ ...setup, current: null })
        setStage('ready')
      } else {
        // iOS requires the permission prompt to start directly on the user's tap.
        const permission =
          Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
        if (permission === 'denied') return setStage('blocked')
        if (permission !== 'granted') return setError('Permita as notificações para receber ofertas.')
        const sub =
          current ??
          (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
        setSetup({ ...setup, current: sub })
        await settings('subscribe', sub)
        setStage('enabled')
      }
      dismiss()
    } catch {
      if (Notification.permission === 'denied') setStage('blocked')
      else setError('Não foi possível salvar. Tente de novo.')
    } finally {
      setSaving(false)
    }
  }
  return { stage, saving, error, toggle, dismiss, dismissed }
}

export function PushSettings({ hint = false }: { hint?: boolean }) {
  const {
    push: { stage, saving, error, toggle, dismissed, dismiss },
  } = useGame()
  if (stage === 'hidden' || (hint && (dismissed || !['ready', 'install'].includes(stage)))) return null
  const enabled = stage === 'enabled'
  const label = stage === 'failed' ? 'Tentar de novo' : enabled ? 'Desativar' : 'Ativar'
  const details = {
    enabled: 'Avisos ativos neste aparelho.',
    ready: 'Receba propostas mesmo com o jogo fechado.',
    install: (
      <>
        No Safari, toque em <Share size={13} aria-label="Compartilhar" /> e em{' '}
        <b>Adicionar à Tela de Início</b>. Abra o ARENA pelo ícone para ativar.
      </>
    ),
    blocked: 'Libere as notificações do ARENA nos ajustes deste aparelho e reabra o jogo.',
    unsupported: 'Use um navegador compatível com notificações e acesse pelo endereço HTTPS.',
    loading: 'Verificando este aparelho…',
    failed: 'Não foi possível verificar este aparelho.',
  }
  return (
    <section
      className={'push-setting' + (enabled ? ' is-enabled' : '') + (hint ? ' push-hint' : '')}
      aria-label="Avisos neste aparelho"
    >
      {enabled ? <BellRing size={20} aria-hidden /> : <BellPlus size={20} aria-hidden />}
      <div className="push-copy">
        <strong>Ofertas no celular</strong>
        <small role="status">{error || details[stage]}</small>
      </div>
      {['enabled', 'ready', 'failed'].includes(stage) && (
        <button type="button" className="push-action" disabled={saving} onClick={toggle}>
          {saving ? 'Aguarde…' : label}
        </button>
      )}
      {hint && (
        <button
          type="button"
          className="push-close"
          aria-label="Dispensar sugestão de notificações"
          onClick={dismiss}
        >
          <X size={17} />
        </button>
      )}
    </section>
  )
}
