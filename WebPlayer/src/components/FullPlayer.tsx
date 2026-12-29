import { useEffect } from 'react'
import type { StreamExtension } from '@shared/types'
import MediaPlayer from './MediaPlayer'

interface FullPlayerProps {
  url: string
  title: string
  label: string
  extension?: StreamExtension
  onClose: () => void
  onPrev?: () => void
  onNext?: () => void
}

export default function FullPlayer({
  url,
  title,
  label,
  extension,
  onClose,
  onPrev,
  onNext
}: FullPlayerProps): JSX.Element {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !document.fullscreenElement) onClose()
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="full-player" role="dialog" aria-modal="true" aria-label={title}>
      <div className="full-player-inner">
        <MediaPlayer
          url={url}
          title={title}
          label={label}
          extension={extension}
          onClose={onClose}
          onPrev={onPrev}
          onNext={onNext}
          overlayHeader
        />
      </div>
    </div>
  )
}
