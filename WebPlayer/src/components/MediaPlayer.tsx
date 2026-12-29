import { useEffect, useRef, useState, type ReactNode } from 'react'
import type HlsPlayer from 'hls.js'
import type { StreamExtension } from '@shared/types'
import Chevron from './Chevron'

interface MpegtsPlayerLike {
  attachMediaElement(element: HTMLMediaElement): void
  load(): void
  play(): Promise<void>
  destroy(): void
  on(event: string, listener: (...args: unknown[]) => void): void
}

interface MpegtsLike {
  createPlayer(config: Record<string, unknown>, mediaConfig?: Record<string, unknown>): MpegtsPlayerLike
  getFeatureList(): { mseLivePlayback?: boolean }
  Events: { ERROR: string }
  isSupported(): boolean
}

/**
 * O CDN do VeloTv devolve o manifesto HLS ao vivo com Cache-Control de 4 horas.
 * Sem um parâmetro novo, o hls.js relê a mesma janela de 20 s e o canal trava.
 * Só altera manifestos sem query (URLs assinadas ficam intactas).
 */
function manifestCacheBuster(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl, window.location.href)
    if (!parsed.pathname.toLowerCase().endsWith('.m3u8')) return null
    const params = Array.from(parsed.searchParams.keys())
    if (params.some((name) => name !== '_cb' && !name.startsWith('_HLS_'))) return null
    parsed.searchParams.set(
      '_cb',
      `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    )
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * O WebView do Android só entrega fullscreen confiável para mídia e, em alguns
 * aparelhos, passa a página inteira como custom view. Nesses casos usamos um
 * fullscreen por CSS no próprio player, que preserva os controles da interface.
 */
function isAndroidWebView(): boolean {
  const userAgent = navigator.userAgent
  return /Android/i.test(userAgent) && /; wv\)/i.test(userAgent)
}

export interface MediaPlayerProps {
  url: string | null
  title: string | null
  label: string
  placeholder?: string
  extension?: StreamExtension
  onExtensionChange?: (extension: StreamExtension) => void
  onClose?: () => void
  onPrev?: () => void
  onNext?: () => void
  overlayHeader?: boolean
  overlay?: ReactNode
  overlayOpen?: boolean
  cacheBustManifests?: boolean
}

function ExpandIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
    </svg>
  )
}

function CompressIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 8h3a2 2 0 0 0 2-2V3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M21 16h-3a2 2 0 0 0-2 2v3" />
    </svg>
  )
}

function PlayIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M8 5.5v13l10-6.5z" />
    </svg>
  )
}

function PauseIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
    </svg>
  )
}

export default function MediaPlayer({
  url,
  title,
  label,
  placeholder = 'Selecione algo para começar',
  extension,
  onExtensionChange,
  onClose,
  onPrev,
  onNext,
  overlayHeader = false,
  overlay,
  overlayOpen = false,
  cacheBustManifests = false
}: MediaPlayerProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const volumeTimerRef = useRef<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [headerVisible, setHeaderVisible] = useState(true)
  const [volume, setVolume] = useState(1)
  const [volumeVisible, setVolumeVisible] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const handleWheel = (event: WheelEvent): void => {
      const video = videoRef.current
      if (!video) return

      event.preventDefault()
      const step = event.deltaY < 0 ? 0.05 : -0.05
      const next = Math.min(1, Math.max(0, Math.round((video.volume + step) * 100) / 100))
      video.volume = next
      if (next > 0 && video.muted) video.muted = false

      setVolume(next)
      setVolumeVisible(true)
      if (volumeTimerRef.current !== null) window.clearTimeout(volumeTimerRef.current)
      volumeTimerRef.current = window.setTimeout(() => setVolumeVisible(false), 1500)
    }

    root.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      root.removeEventListener('wheel', handleWheel)
      if (volumeTimerRef.current !== null) window.clearTimeout(volumeTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const onChange = (): void => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => {
    if (!overlayHeader) return

    setHeaderVisible(true)
    let timer = window.setTimeout(() => setHeaderVisible(false), 3000)

    const show = (): void => {
      setHeaderVisible(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setHeaderVisible(false), 3000)
    }

    const root = rootRef.current
    root?.addEventListener('mousemove', show)
    root?.addEventListener('mouseenter', show)
    root?.addEventListener('pointerdown', show)

    return () => {
      window.clearTimeout(timer)
      root?.removeEventListener('mousemove', show)
      root?.removeEventListener('mouseenter', show)
      root?.removeEventListener('pointerdown', show)
    }
  }, [overlayHeader, url])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !url) return

    setError(null)
    setPlaying(false)

    let hls: HlsPlayer | null = null
    let mpeg: MpegtsPlayerLike | null = null
    let disposed = false
    let recoveries = 0

    const tryPlay = (): void => {
      if (disposed) return
      const playAttempt = video.play()
      if (playAttempt && typeof playAttempt.catch === 'function') {
        playAttempt.catch(() => {
          /* autoplay bloqueado: o usuário usa os controles */
        })
      }
    }

    const path = url.split('?')[0].split('#')[0].toLowerCase()
    const lastSegment = path.slice(path.lastIndexOf('/') + 1)
    const hasMediaExtension = /\.(?:m3u8|mp4|m4v|webm|mov|mkv|avi|ts|mpegts)$/.test(lastSegment)
    const isTs = lastSegment.endsWith('.ts') || lastSegment.endsWith('.mpegts')
    // URLs sem extensão de mídia (proxy api.php, direct_source) seguem a dica da tela.
    const isHls = lastSegment.endsWith('.m3u8') || (!hasMediaExtension && extension === 'm3u8')

    const attachNative = (): void => {
      video.src = url
      tryPlay()
    }

    const setup = async (): Promise<void> => {
      if (isHls) {
        // hls.js só é baixado quando há um stream HLS para abrir.
        const { default: HlsLib } = await import('hls.js')
        if (disposed) return

        if (HlsLib.isSupported()) {
          const instance = new HlsLib({
            enableWorker: true,
            lowLatencyMode: true,
            backBufferLength: 30,
            ...(cacheBustManifests
              ? {
                  xhrSetup: (xhr: XMLHttpRequest, requestUrl: string): void => {
                    const freshUrl = manifestCacheBuster(requestUrl)
                    if (freshUrl) xhr.open('GET', freshUrl, true)
                  }
                }
              : {})
          })
          hls = instance

          instance.on(HlsLib.Events.ERROR, (_event, data) => {
            if (disposed || !data.fatal) return

            if (recoveries < 2) {
              recoveries += 1
              if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR) instance.recoverMediaError()
              else instance.startLoad()
              return
            }

            setError(
              `Falha ao abrir o stream${data.details ? ` (${data.details})` : ''}. Tente novamente ou outro formato.`
            )
            instance.destroy()
            if (hls === instance) hls = null
          })

          instance.on(HlsLib.Events.MANIFEST_PARSED, tryPlay)
          instance.loadSource(url)
          instance.attachMedia(video)
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          attachNative()
        } else {
          setError('Este navegador não suporta HLS.')
        }
        return
      }

      if (isTs) {
        // mpegts.js fica fora do bundle inicial e só baixa quando necessário.
        const { default: mpegtsLib } = await import('mpegts.js')
        if (disposed) return
        const mpegtsApi = mpegtsLib as unknown as MpegtsLike

        if (mpegtsApi.isSupported() && mpegtsApi.getFeatureList().mseLivePlayback) {
          const instance = mpegtsApi.createPlayer(
            { type: 'mpegts', isLive: true, url },
            { enableWorker: true, liveBufferLatencyChasing: true }
          )
          mpeg = instance

          instance.on(mpegtsApi.Events.ERROR, () => {
            if (disposed) return
            setError('Falha ao abrir o stream MPEG-TS. Tente novamente ou use o formato HLS.')
            instance.destroy()
            if (mpeg === instance) mpeg = null
          })

          instance.attachMediaElement(video)
          instance.load()
          tryPlay()
          return
        }
      }

      attachNative()
    }

    void setup().catch(() => {
      if (!disposed) setError('Não foi possível carregar o player de vídeo.')
    })

    return () => {
      disposed = true
      hls?.destroy()
      hls = null
      mpeg?.destroy()
      mpeg = null
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [url, extension, attempt, cacheBustManifests])

  function toggleFullscreen(): void {
    if (isAndroidWebView()) {
      setPseudoFullscreen((value) => !value)
      return
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen()
      return
    }
    void rootRef.current?.requestFullscreen()
  }

  function togglePlayback(): void {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      const attemptPlay = video.play()
      if (attemptPlay && typeof attemptPlay.catch === 'function') {
        attemptPlay.catch(() => {
          /* reprodução bloqueada: o usuário usa os controles */
        })
      }
    } else {
      video.pause()
    }
  }

  const fullscreenActive = fullscreen || pseudoFullscreen
  const headerClass = `player-header ${
    overlayHeader && !headerVisible ? 'is-hidden' : ''
  }`.trim()

  return (
    <div
      ref={rootRef}
      className={`player ${overlayHeader ? 'has-overlay-header' : ''} ${pseudoFullscreen ? 'is-pseudo-fullscreen' : ''}`.trim()}
    >
      <div className={headerClass}>
        <div className="player-title">
          {title ? <strong>{title}</strong> : null}
          <span className="player-label">{label}</span>
        </div>

        <div className="player-controls">
          {onPrev ? (
            <button
              className="icon-btn"
              type="button"
              onClick={onPrev}
              title="Episódio anterior"
              aria-label="Episódio anterior"
            >
              <Chevron direction="left" />
            </button>
          ) : null}
          {onNext ? (
            <button
              className="icon-btn"
              type="button"
              onClick={onNext}
              title="Próximo episódio"
              aria-label="Próximo episódio"
            >
              <Chevron direction="right" />
            </button>
          ) : null}
          {onExtensionChange && extension ? (
            <label className="select-field">
              <span>Formato</span>
              <select
                value={extension}
                onChange={(event) => onExtensionChange(event.target.value as StreamExtension)}
                disabled={!url}
              >
                <option value="m3u8">HLS (.m3u8)</option>
                <option value="ts">MPEG-TS (.ts)</option>
              </select>
            </label>
          ) : null}
          {isAndroidWebView() && url ? (
            <button
              className="icon-btn tv-playpause"
              type="button"
              onClick={togglePlayback}
              title={playing ? 'Pausar' : 'Reproduzir'}
              aria-label={playing ? 'Pausar' : 'Reproduzir'}
            >
              {playing ? <PauseIcon /> : <PlayIcon />}
            </button>
          ) : null}
          <button
            className="icon-btn"
            type="button"
            onClick={toggleFullscreen}
            title={fullscreenActive ? 'Sair da tela cheia' : 'Tela cheia'}
            aria-label={fullscreenActive ? 'Sair da tela cheia' : 'Tela cheia'}
          >
            {fullscreenActive ? <CompressIcon /> : <ExpandIcon />}
          </button>
          {onClose ? (
            <button
              className="icon-btn player-close"
              type="button"
              onClick={onClose}
              aria-label="Fechar player"
              title="Fechar player"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          ) : null}
        </div>
      </div>

      <div className="player-stage">
        {url ? (
          <video
            ref={videoRef}
            className="player-video"
            controls
            autoPlay
            playsInline
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => {
              // Ignora o evento disparado ao limpar o src no cleanup.
              if (!videoRef.current?.currentSrc) return
              setError('Não foi possível reproduzir este formato neste navegador.')
            }}
          />
        ) : (
          <div className="player-placeholder">
            <span className="brand-mark">▶</span>
            <p>{placeholder}</p>
          </div>
        )}

        {volumeVisible ? (
          <div className="player-volume" aria-live="polite">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 9v6h4l5 4V5L8 9H4z" />
              {volume > 0 ? <path d="M16 9a4 4 0 0 1 0 6" /> : null}
              {volume > 0.5 ? <path d="M18.5 7a7 7 0 0 1 0 10" /> : null}
            </svg>
            <span>{Math.round(volume * 100)}%</span>
          </div>
        ) : null}

        {error ? (
          <div className="player-error">
            <p>{error}</p>
            {url ? (
              <div className="player-error-actions">
                <button
                  className="btn btn-outline"
                  type="button"
                  onClick={() => setAttempt((value) => value + 1)}
                >
                  Tentar novamente
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {overlayOpen && overlay ? <div className="player-overlay">{overlay}</div> : null}
      </div>
    </div>
  )
}
