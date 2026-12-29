import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LiveStream } from '@shared/types'
import { useVirtualRows } from '../hooks/useVirtualRows'

interface ChannelGridProps {
  streams: LiveStream[]
  loading: boolean
  selectedId: number | string | null
  onSelect: (stream: LiveStream) => void
  /** Quando muda (categoria/busca), a lista volta ao topo. */
  resetKey?: string
}

/** Altura padrão de uma linha (usada antes da primeira medição real). */
const DEFAULT_PITCH = 50

function initial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?'
}

export default function ChannelGrid({
  streams,
  loading,
  selectedId,
  onSelect,
  resetKey = ''
}: ChannelGridProps): JSX.Element {
  const listRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef<HTMLDivElement>(null)
  const [pitch, setPitch] = useState(DEFAULT_PITCH)

  // Altura real da linha + espaço entre linhas: mantém a janela correta mesmo
  // se o CSS mudar, em vez de repetir um número mágico aqui.
  useLayoutEffect(() => {
    const rows = rowsRef.current
    const first = rows?.firstElementChild
    if (!rows || !(first instanceof HTMLElement)) return

    const gap = Number.parseFloat(getComputedStyle(rows).rowGap) || 0
    const next = first.getBoundingClientRect().height + gap
    if (next > 0) setPitch((current) => (Math.abs(current - next) > 0.5 ? next : current))
  })

  const { startRow, endRow, totalHeight, offsetTop, scrollToRow } = useVirtualRows(
    listRef,
    streams.length,
    pitch,
    { resetKey }
  )

  useEffect(() => {
    if (selectedId === null) return
    const index = streams.findIndex((stream) => stream.stream_id === selectedId)
    if (index >= 0) scrollToRow(index)
  }, [selectedId, streams, scrollToRow])

  if (loading) {
    return (
      <div className="catalog-state">
        <span className="spinner" />
        Carregando canais…
      </div>
    )
  }

  if (streams.length === 0) {
    return <div className="catalog-state">Nenhum canal encontrado.</div>
  }

  const visible = streams.slice(startRow, endRow)

  return (
    <div className="channel-list" ref={listRef}>
      <div className="channel-list-track" style={{ height: totalHeight }}>
        <div
          className="channel-list-rows"
          ref={rowsRef}
          style={{ transform: `translateY(${offsetTop}px)` }}
        >
          {visible.map((stream) => (
            <button
              key={`${stream.stream_id}-${stream.num}`}
              type="button"
              className={`channel-row ${selectedId === stream.stream_id ? 'is-active' : ''}`}
              onClick={() => onSelect(stream)}
              title={stream.name}
            >
              <span className="channel-row-logo">
                <span className="channel-row-initial">{initial(stream.name)}</span>
                {stream.stream_icon ? (
                  <img
                    src={stream.stream_icon}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={(event) => {
                      event.currentTarget.style.display = 'none'
                    }}
                  />
                ) : null}
              </span>
              <span className="channel-row-name">{stream.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
