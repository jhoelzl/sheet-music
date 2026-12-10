import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { dropIndex } from '../lib/reorder'

type DragState = { pointerId: number; fromRow: number; startY: number; startScrollY: number; tops: number[]; heights: number[]; shift: number }
type View = { fromRow: number; toRow: number; offsetY: number; shift: number }

/** Pointer-based drag reordering for the rows (direct children) of a list element. */
export function useDragReorder(listRef: RefObject<HTMLElement | null>, enabled: boolean, onMove: (from: number, to: number) => void) {
  const stateRef = useRef<DragState | null>(null)
  const pointerY = useRef<number | null>(null)
  const frame = useRef<number | null>(null)
  const [drag, setDrag] = useState<View | null>(null)

  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current) }, [])

  const offsetY = (state: DragState, clientY: number) => clientY - state.startY + (window.scrollY - state.startScrollY)
  const rowAt = (state: DragState, clientY: number) =>
    dropIndex(state.fromRow, state.tops, state.heights, state.tops[state.fromRow] + state.heights[state.fromRow] / 2 + offsetY(state, clientY))
  const apply = () => {
    const state = stateRef.current
    const clientY = pointerY.current
    if (!state || clientY === null) return
    setDrag({ fromRow: state.fromRow, toRow: rowAt(state, clientY), offsetY: offsetY(state, clientY), shift: state.shift })
  }
  const autoScroll = () => {
    frame.current = null
    const clientY = pointerY.current
    if (clientY === null) return
    const margin = 90
    const max = 18
    let speed = 0
    if (clientY < margin) speed = -Math.ceil(((margin - clientY) / margin) * max)
    else if (clientY > window.innerHeight - margin) speed = Math.ceil(((clientY - (window.innerHeight - margin)) / margin) * max)
    if (!speed) return
    const before = window.scrollY
    window.scrollBy(0, speed)
    if (window.scrollY === before) return
    apply()
    frame.current = requestAnimationFrame(autoScroll)
  }
  const stop = () => {
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null }
    pointerY.current = null
    stateRef.current = null
    setDrag(null)
  }

  const handleProps = (row: number) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (!enabled || (event.pointerType === 'mouse' && event.button !== 0)) return
      const list = listRef.current
      if (!list) return
      const rows = Array.from(list.children).filter((child): child is HTMLLIElement => child instanceof HTMLLIElement)
      if (rows.length < 2 || row >= rows.length) return
      event.preventDefault()
      const listTop = list.getBoundingClientRect().top
      const rects = rows.map((element) => element.getBoundingClientRect())
      const tops = rects.map((rect) => rect.top - listTop)
      const heights = rects.map((rect) => rect.height)
      const gap = Math.max(0, tops[1] - tops[0] - heights[0])
      stateRef.current = { pointerId: event.pointerId, fromRow: row, startY: event.clientY, startScrollY: window.scrollY, tops, heights, shift: heights[row] + gap }
      event.currentTarget.setPointerCapture?.(event.pointerId)
      setDrag({ fromRow: row, toRow: row, offsetY: 0, shift: heights[row] + gap })
    },
    onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => {
      const state = stateRef.current
      if (!state || event.pointerId !== state.pointerId) return
      pointerY.current = event.clientY
      apply()
      if (frame.current === null) frame.current = requestAnimationFrame(autoScroll)
    },
    onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => {
      const state = stateRef.current
      if (!state || event.pointerId !== state.pointerId) return
      const to = rowAt(state, event.clientY)
      stop()
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
      if (to !== state.fromRow) onMove(state.fromRow, to)
    },
    onPointerCancel: (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (stateRef.current && event.pointerId === stateRef.current.pointerId) stop()
    },
  })

  /** Inline transform that slides rows out of the way of the dragged one. */
  const rowStyle = (row: number): CSSProperties | undefined => {
    if (!drag) return undefined
    if (drag.fromRow === row) return { transform: `translateY(${drag.offsetY}px)` }
    if (drag.fromRow < drag.toRow && row > drag.fromRow && row <= drag.toRow) return { transform: `translateY(${-drag.shift}px)` }
    if (drag.fromRow > drag.toRow && row >= drag.toRow && row < drag.fromRow) return { transform: `translateY(${drag.shift}px)` }
    return undefined
  }
  return { handleProps, rowStyle, draggingRow: drag?.fromRow ?? null }
}
