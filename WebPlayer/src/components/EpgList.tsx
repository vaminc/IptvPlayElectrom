import { useEffect, useState } from 'react'
import type { EpgListing } from '@shared/types'
import { cleanText, formatTime, isLive } from '../format'

interface EpgListProps {
  listings: EpgListing[]
  loading: boolean
  emptyText?: string
}

export default function EpgList({
  listings,
  loading,
  emptyText = 'Sem EPG disponível para este canal.'
}: EpgListProps): JSX.Element {
  const [now, setNow] = useState(() => Date.now() / 1000)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() / 1000), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  if (loading) {
    return <p className="epg-empty">Carregando EPG…</p>
  }

  if (listings.length === 0) {
    return <p className="epg-empty">{emptyText}</p>
  }

  return (
    <ul className="epg-list">
      {listings.map((listing) => {
        const live = isLive(listing, now)
        return (
          <li
            key={listing.id ?? `${listing.start_timestamp}-${listing.title}`}
            className={`epg-item ${live ? 'is-live' : ''}`}
          >
            <div className="epg-item-top">
              <span className="epg-time">
                {formatTime(listing.start_timestamp)} – {formatTime(listing.stop_timestamp)}
              </span>
              {live ? <span className="epg-now">Agora</span> : null}
            </div>
            <span className="epg-title">{cleanText(listing.title) || 'Sem título'}</span>
            {cleanText(listing.description) ? (
              <span className="epg-desc">{cleanText(listing.description)}</span>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
