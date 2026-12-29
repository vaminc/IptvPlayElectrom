import type { EpgListing } from '@shared/types'
import EpgList from './EpgList'
import Chevron from './Chevron'

interface EpgPanelProps {
  listings: EpgListing[]
  loading: boolean
  channelName: string | null
  expanded: boolean
  onToggle: () => void
}

export default function EpgPanel({
  listings,
  loading,
  channelName,
  expanded,
  onToggle
}: EpgPanelProps): JSX.Element {
  return (
    <div className="epg">
      <div className="epg-head">
        <h3>Programação</h3>
        <div className="epg-head-right">
          {channelName ? <span className="epg-channel">{channelName}</span> : null}
          {channelName ? (
            <button
              className="icon-btn epg-toggle"
              type="button"
              onClick={onToggle}
              title={expanded ? 'Recolher programação' : 'Expandir programação'}
              aria-label={expanded ? 'Recolher programação' : 'Expandir programação'}
            >
              <Chevron direction={expanded ? 'down' : 'up'} />
            </button>
          ) : null}
        </div>
      </div>

      {!channelName ? (
        <p className="epg-empty">Selecione um canal para ver a programação.</p>
      ) : (
        <EpgList listings={listings} loading={loading} />
      )}
    </div>
  )
}
