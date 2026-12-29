import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

export interface VirtualRows {
  /** Primeira linha renderizada (índice absoluto). */
  startRow: number
  /** Fim exclusivo das linhas renderizadas. */
  endRow: number
  /** Altura total do conjunto de linhas, para o espaçador. */
  totalHeight: number
  /** Deslocamento em pixels da primeira linha renderizada. */
  offsetTop: number
  scrollToRow: (row: number) => void
}

interface VirtualRowsOptions {
  overscan?: number
  /** Quando muda, a lista volta ao topo (troca de categoria/busca). */
  resetKey?: string
}

/**
 * Janela de renderização para listas/grades roláveis.
 *
 * Renderizar milhares de canais de uma vez trava a interface: o servidor Xtream
 * devolve o catálogo inteiro. Mantemos só as linhas visíveis (mais uma margem)
 * dentro de um espaçador com a altura total, então a barra de rolagem continua
 * correspondendo ao conteúdo real.
 */
export function useVirtualRows(
  containerRef: RefObject<HTMLElement>,
  rowCount: number,
  rowHeight: number,
  options: VirtualRowsOptions = {}
): VirtualRows {
  const { overscan = 3, resetKey = '' } = options
  const [range, setRange] = useState(() => ({ startRow: 0, endRow: Math.min(rowCount, 40) }))
  const frameRef = useRef(0)
  const lastResetKey = useRef(resetKey)

  const measure = useCallback(() => {
    const element = containerRef.current
    if (!element || rowHeight <= 0) return

    const startRow = Math.max(0, Math.floor(element.scrollTop / rowHeight) - overscan)
    const visibleRows = Math.ceil(element.clientHeight / rowHeight) + overscan * 2
    const endRow = Math.max(startRow, Math.min(rowCount, startRow + visibleRows))

    setRange((current) =>
      current.startRow === startRow && current.endRow === endRow
        ? current
        : { startRow, endRow }
    )
  }, [containerRef, rowCount, rowHeight, overscan])

  useEffect(() => {
    measure()
  }, [measure])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return

    const onScroll = (): void => {
      if (frameRef.current !== 0) return
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = 0
        measure()
      })
    }

    element.addEventListener('scroll', onScroll, { passive: true })
    const observer = new ResizeObserver(() => measure())
    observer.observe(element)

    return () => {
      element.removeEventListener('scroll', onScroll)
      observer.disconnect()
      if (frameRef.current !== 0) {
        window.cancelAnimationFrame(frameRef.current)
        frameRef.current = 0
      }
    }
  }, [containerRef, measure])

  useEffect(() => {
    if (lastResetKey.current === resetKey) return
    lastResetKey.current = resetKey

    const element = containerRef.current
    if (!element) return
    element.scrollTop = 0
    measure()
  }, [resetKey, containerRef, measure])

  const scrollToRow = useCallback(
    (row: number) => {
      const element = containerRef.current
      if (!element || rowHeight <= 0) return
      const target = row * rowHeight - (element.clientHeight - rowHeight) / 2
      element.scrollTo({ top: Math.max(0, target), behavior: 'smooth' })
    },
    [containerRef, rowHeight]
  )

  return {
    startRow: range.startRow,
    endRow: range.endRow,
    totalHeight: Math.max(0, rowCount) * rowHeight,
    offsetTop: range.startRow * rowHeight,
    scrollToRow
  }
}
