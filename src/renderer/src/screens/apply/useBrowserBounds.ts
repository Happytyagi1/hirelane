import { useEffect, type RefObject } from 'react'
import { useOverlayOpen } from '../../lib/overlay'

/** Keeps the native browser view on top of `ref`, and hides it when covered or gone. */
export function useBrowserBounds(ref: RefObject<HTMLElement | null>, lane: string): void {
  const covered = useOverlayOpen()

  useEffect(() => {
    const el = ref.current
    if (!el || covered) return
    let last = ''
    let frame = 0

    const send = () => {
      const box = el.getBoundingClientRect()
      const left = Math.round(box.left)
      const top = Math.round(box.top)
      const rect = { x: left, y: top, width: Math.round(box.right) - left, height: Math.round(box.bottom) - top }
      const key = JSON.stringify(rect)
      if (key === last || rect.width <= 0 || rect.height <= 0) return
      last = key
      void window.hirelane.setBrowserBounds(rect, lane)
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(send)
    }

    send()
    const observer = new ResizeObserver(schedule)
    observer.observe(el)
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      void window.hirelane.setBrowserBounds(null)
    }
  }, [ref, covered, lane])
}
