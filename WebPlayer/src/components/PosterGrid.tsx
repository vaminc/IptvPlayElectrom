import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useVirtualRows } from '../hooks/useVirtualRows'
import FavoriteButton from './FavoriteButton'

export interface PosterItem {
  id: number | string
  title: string
  image: string
  badge?: string
}

interface PosterGridProps {
  items: PosterItem[]
  loading: boolean
  selectedId: number | string | null
  onSelect: (item: PosterItem) => void
  emptyText: string
  isFavorite?: (id: number | string) => boolean
  onToggleFavorite?: (item: PosterItem) => void
  /** Quando muda (categoria/busca), a grade volta ao topo. */
  resetKey?: string
}

/** Proporção do pôster (2:3) definida em library.css. */
const POSTER_RATIO = 1.5

function initial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?'
}

export default function PosterGrid({
  items,
  loading,
  selectedId,
  onSelect,
  emptyText,
  isFavorite,
  onToggleFavorite,
  resetKey = ''
}: PosterGridProps): JSX.Element {
  const gridRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef<HTMLDivElement>(null)
  const [metrics, setMetrics] = useState({ cols: 7, rowHeight: 200 })

  // O número de colunas vem das media queries do CSS; em vez de duplicar os
  // breakpoints aqui, lemos o grid já calculado pelo navegador.
  useLayoutEffect(() => {
    const grid = gridRef.current
    const rows = rowsRef.current
    if (!grid || !rows) return

    const measure = (): void => {
      const rowsStyle = getComputedStyle(rows)
      const gridStyle = getComputedStyle(grid)
      const template = rowsStyle.gridTemplateColumns
      if (!template || template === 'none') return

      const cols = template.split(' ').filter((value) => value.length > 0).length
      if (cols === 0) return

      const rowGap = Number.parseFloat(rowsStyle.rowGap) || 0
      const columnGap = Number.parseFloat(rowsStyle.columnGap) || 0
      const padding =
        (Number.parseFloat(gridStyle.paddingLeft) || 0) +
        (Number.parseFloat(gridStyle.paddingRight) || 0)
      const available = grid.clientWidth - padding
      if (available <= 0) return

      const columnWidth = (available - columnGap * (cols - 1)) / cols
      const rowHeight = columnWidth * POSTER_RATIO + rowGap
      if (rowHeight <= 0) return

      setMetrics((current) =>
        current.cols === cols && Math.abs(current.rowHeight - rowHeight) < 0.5
          ? current
          : { cols, rowHeight }
      )
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    const onResize = (): void => measure()
    window.addEventListener('resize', onResize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [])

  const rowCount = Math.ceil(items.length / metrics.cols)
  const { startRow, endRow, totalHeight, offsetTop, scrollToRow } = useVirtualRows(
    gridRef,
    rowCount,
    metrics.rowHeight,
    { resetKey }
  )

  useEffect(() => {
    if (selectedId === null) return
    const index = items.findIndex((item) => item.id === selectedId)
    if (index >= 0) scrollToRow(Math.floor(index / metrics.cols))
  }, [selectedId, items, metrics.cols, scrollToRow])

  const visible = items.slice(startRow * metrics.cols, endRow * metrics.cols)
  const empty = !loading && items.length === 0

  return (
    <div className="poster-grid" ref={gridRef}>
      {loading ? (
        <div className="catalog-state">
          <span className="spinner" />
          Carregando…
        </div>
      ) : null}

      {empty ? <div className="catalog-state">{emptyText}</div> : null}

      <div className="poster-grid-track" style={{ height: totalHeight }}>
        <div
          className="poster-grid-rows"
          ref={rowsRef}
          style={{ transform: `translateY(${offsetTop}px)` }}
        >
          {visible.map((item) => (
            <div key={item.id} className="poster-item">
              <button
                type="button"
                className={`poster-card ${selectedId === item.id ? 'is-active' : ''}`}
                onClick={() => onSelect(item)}
                title={item.title}
              >
                <span className="poster">
                  <span className="poster-initial">{initial(item.title)}</span>
                  {item.image ? (
                    <img
                      className="poster-img"
                      src={item.image}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      onError={(event) => {
                        event.currentTarget.style.display = 'none'
                      }}
                    />
                  ) : null}
                  {item.badge ? (
                    <span className="poster-badge" title={`Nota ${item.badge}`}>
                      ★ {item.badge}
                    </span>
                  ) : null}
                  <span className="poster-caption">{item.title}</span>
                </span>
              </button>
              {onToggleFavorite ? (
                <FavoriteButton
                  active={isFavorite?.(item.id) ?? false}
                  onClick={() => onToggleFavorite(item)}
                  className="poster-fav"
                  tabIndex={-1}
                />
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
