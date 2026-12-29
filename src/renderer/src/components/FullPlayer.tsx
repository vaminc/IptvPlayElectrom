import MediaPlayer from './MediaPlayer'

interface FullPlayerProps {
  url: string
  title: string
  label: string
  onClose: () => void
  onOpenExternal: () => void
  onPrev?: () => void
  onNext?: () => void
}

export default function FullPlayer({
  url,
  title,
  label,
  onClose,
  onOpenExternal,
  onPrev,
  onNext
}: FullPlayerProps): JSX.Element {
  return (
    <div className="full-player" role="dialog" aria-modal="true" aria-label={title}>
      <div className="full-player-inner">
        <MediaPlayer
          url={url}
          title={title}
          label={label}
          onOpenExternal={onOpenExternal}
          onClose={onClose}
          onPrev={onPrev}
          onNext={onNext}
          overlayHeader
        />
      </div>
    </div>
  )
}
