'use client'
import { useEffect, useState } from 'react'
import { Sheet } from './common'

// Keep our tag when loading another league. Next adds its own router state.
export function replaceGameUrl(url: string) {
  const tag = history.state?.arenaBack
  history.replaceState(tag ? { arenaBack: tag } : null, '', url)
}

function dismissTopLayer() {
  const dialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]')
  const top = dialogs[dialogs.length - 1]
  const video = (top ?? document).querySelector<HTMLButtonElement>('button[data-exit-video]')
  if (video) {
    video.click()
    return true
  }
  if (top) {
    // Use the same React handler as a native Android dialog dismissal.
    top.dispatchEvent(new Event('cancel', { cancelable: true }))
    return true
  }
  const minimize = document.querySelector<HTMLButtonElement>('button[data-back-minimize]')
  if (!minimize) return false
  minimize.click()
  return true
}

export function MobileBack() {
  const [confirmExit, setConfirmExit] = useState(false)
  useEffect(() => {
    const mobile = matchMedia('(pointer: coarse), (any-pointer: coarse) and (max-width: 1100px)')
    if (!mobile.matches) return
    // Reuse a single same-document entry even after reloads and league changes.
    // Pushing a new entry on every Back can cause mobile browsers to skip the page.
    if (history.state?.arenaBack !== 'play') {
      history.replaceState({ arenaBack: 'base' }, '')
      history.pushState({ arenaBack: 'play' }, '')
    }
    const restoration = history.scrollRestoration
    history.scrollRestoration = 'manual'
    function onBack(event: PopStateEvent) {
      if (event.state?.arenaBack !== 'base') return
      // Return only to our own play entry. This also restores the latest league URL.
      history.forward()
      if (!dismissTopLayer() && history.length > 2) setConfirmExit(true)
    }
    window.addEventListener('popstate', onBack)
    return () => {
      window.removeEventListener('popstate', onBack)
      history.scrollRestoration = restoration
    }
  }, [])
  if (!confirmExit) return null
  function stay() {
    setConfirmExit(false)
  }
  function leave() {
    stay()
    // Skip just the ARENA pair, without signing out or changing the league.
    history.go(history.state?.arenaBack === 'play' ? -2 : -1)
  }
  return (
    <Sheet title="Sair do jogo?" close={stay}>
      <p>Você pode perder alterações que ainda não salvou.</p>
      <button className="primary full" onClick={stay}>
        Continuar no jogo
      </button>
      <button className="secondary full" onClick={leave}>
        Sair do jogo
      </button>
    </Sheet>
  )
}
