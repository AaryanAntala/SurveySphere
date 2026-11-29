import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

/**
 * A dropdown anchored to its trigger. Opens below (or above, near the bottom of the screen),
 * aligned to the trigger's left or right edge. Closes on outside click, Escape, or picking an item.
 */
export function Menu({
  trigger,
  children,
  align = 'right',
  className = '',
  label,
}: {
  trigger: (p: { open: boolean; toggle: () => void; id: string }) => ReactNode
  children: ReactNode | ((close: () => void) => ReactNode)
  align?: 'left' | 'right'
  className?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)
  const [up, setUp] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const id = useId()
  const close = () => setOpen(false)

  useEffect(() => {
    if (!open) return
    const r = root.current?.getBoundingClientRect()
    setUp(!!r && r.bottom > window.innerHeight - 320 && r.top > 320)
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        ;(root.current?.querySelector('[aria-haspopup]') as HTMLElement | null)?.focus()
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    requestAnimationFrame(() => {
      const pop = root.current?.querySelector('[role="menu"]')
      ;((pop?.querySelector('[aria-checked="true"]') ?? pop?.querySelector('button, a')) as HTMLElement | null)?.focus()
    })
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className={`menu ${className}`} ref={root}>
      {trigger({ open, toggle: () => setOpen((o) => !o), id })}
      {open && (
        <div
          id={id}
          role="menu"
          aria-label={label}
          className="menu-pop"
          data-align={align}
          data-up={up}
          onClick={(e) => (e.target as HTMLElement).closest('button, a') && close()}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  )
}
