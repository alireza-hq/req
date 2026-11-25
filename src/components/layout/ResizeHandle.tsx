import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

type ResizeHandleProps = {
  label: string
  axis: 'x' | 'y'
  value: number
  min: number
  max: number
  controls: string
  onChange: (value: number) => void
}

export function ResizeHandle({
  label,
  axis,
  value,
  min,
  max,
  controls,
  onChange,
}: ResizeHandleProps) {
  const drag = useRef<{ pointer: number; origin: number; value: number; units: number } | null>(
    null,
  )
  const horizontalMotion = axis === 'x'

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return
    const height = event.currentTarget.parentElement?.clientHeight ?? 1
    drag.current = {
      pointer: event.pointerId,
      origin: horizontalMotion ? event.clientX : event.clientY,
      value,
      units: horizontalMotion ? 1 : 100 / Math.max(height - event.currentTarget.offsetHeight, 1),
    }
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (start?.pointer !== event.pointerId) return
    const position = horizontalMotion ? event.clientX : event.clientY
    onChange(start.value + (position - start.origin) * start.units)
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer === event.pointerId) drag.current = null
  }

  function resizeWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    const amount = horizontalMotion ? 12 : 3
    let next: number
    switch (event.key) {
      case horizontalMotion ? 'ArrowLeft' : 'ArrowUp':
        next = value - amount
        break
      case horizontalMotion ? 'ArrowRight' : 'ArrowDown':
        next = value + amount
        break
      case 'Home':
        next = min
        break
      case 'End':
        next = max
        break
      default:
        return
    }
    event.preventDefault()
    onChange(next)
  }

  return (
    <div
      aria-controls={controls}
      aria-label={label}
      aria-orientation={horizontalMotion ? 'vertical' : 'horizontal'}
      aria-valuemax={max}
      aria-valuemin={min}
      aria-valuenow={value}
      aria-valuetext={`${value}${horizontalMotion ? ' pixels' : '%'}`}
      className="resize-handle"
      data-axis={axis}
      onKeyDown={resizeWithKeyboard}
      onLostPointerCapture={stop}
      onPointerCancel={stop}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={stop}
      role="separator"
      tabIndex={0}
    />
  )
}
