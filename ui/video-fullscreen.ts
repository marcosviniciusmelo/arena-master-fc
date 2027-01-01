'use client'

import { useEffect, useRef, useState } from 'react'

// Keep the original canvas mounted. Some mobile browsers cannot fullscreen
// arbitrary elements, so the same pitch can also fill the page using CSS.
export function useVideoFullscreen() {
  const pitch = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(false)
  const [visible, setVisible] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  function reveal() {
    setVisible(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setVisible(false), 2200)
  }

  function enter() {
    const el = pitch.current
    if (!el || active) return
    setActive(true)
    reveal()
    if (el.requestFullscreen && document.fullscreenEnabled) {
      // A rejected request (e.g. embedded browser) keeps the viewport fallback.
      void el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
    }
  }

  function leave() {
    if (pitch.current && document.fullscreenElement === pitch.current) {
      void document.exitFullscreen().catch(() => {})
    }
    setActive(false)
  }

  useEffect(() => {
    const el = pitch.current
    if (!active || !el) return
    const dialog = el.closest('dialog')
    const enterButton = el.querySelector<HTMLButtonElement>('.af-full')
    const canvas = el.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')
    ;(canvas ?? el).focus({ preventScroll: true })
    function sync() {
      if (document.fullscreenElement !== el) setActive(false)
    }
    function dismiss(e: Event) {
      e.preventDefault()
      e.stopPropagation()
      leave()
    }
    const shortcut = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss(e)
      if (e.key === 'Tab') {
        reveal()
        const focusable = Array.from(
          el.querySelectorAll<HTMLElement>('canvas[tabindex="0"], .af-video-controls button'),
        )
        const index = focusable.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        const next =
          index < 0
            ? e.shiftKey
              ? focusable.length - 1
              : 0
            : (index + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length
        focusable[next]?.focus()
      }
    }
    document.addEventListener('fullscreenchange', sync)
    window.addEventListener('keydown', shortcut, true)
    dialog?.addEventListener('cancel', dismiss, true)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      window.removeEventListener('keydown', shortcut, true)
      dialog?.removeEventListener('cancel', dismiss, true)
      window.clearTimeout(timer.current)
      enterButton?.focus({ preventScroll: true })
    }
  }, [active])

  return { pitch, active, visible, reveal, enter, leave }
}
