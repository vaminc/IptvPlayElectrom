import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import type { Category, ChannelSource, LiveStream, SeriesItem, VodStream } from '@shared/types'
import { xtream } from '../services/xtream'
import { veloPlay } from '../services/veloplay'
import { useToast } from './ToastContext'

type ContentScope = 'live' | 'library'

interface ContentValue {
  source: ChannelSource
  loading: boolean
  libraryLoading: boolean
  refreshing: boolean
  liveCategories: Category[]
  liveStreams: LiveStream[]
  vodCategories: Category[]
  vodStreams: VodStream[]
  seriesCategories: Category[]
  series: SeriesItem[]
  ensureLibrary: (force?: boolean) => Promise<void>
  refresh: (scope?: ContentScope) => Promise<void>
}

const ContentContext = createContext<ContentValue | null>(null)

export function useContent(): ContentValue {
  const value = useContext(ContentContext)
  if (!value) throw new Error('useContent deve ser usado dentro de ContentProvider')
  return value
}

export function ContentProvider({
  children,
  source
}: {
  children: ReactNode
  source: ChannelSource
}): JSX.Element {
  const toast = useToast()

  const [loading, setLoading] = useState(true)
  const [libraryLoading, setLibraryLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [liveCategories, setLiveCategories] = useState<Category[]>([])
  const [liveStreams, setLiveStreams] = useState<LiveStream[]>([])
  const [vodCategories, setVodCategories] = useState<Category[]>([])
  const [vodStreams, setVodStreams] = useState<VodStream[]>([])
  const [seriesCategories, setSeriesCategories] = useState<Category[]>([])
  const [series, setSeries] = useState<SeriesItem[]>([])
  const libraryLoadedRef = useRef(false)
  const libraryPromiseRef = useRef<Promise<void> | null>(null)

  const loadLive = useCallback(async (): Promise<void> => {
    const [liveCats, liveItems] =
      source === 'veloplay'
        ? await Promise.all([veloPlay.categories(), veloPlay.streams()])
        : await Promise.all([xtream.liveCategories(), xtream.liveStreams()])

    if (liveCats.ok) setLiveCategories(liveCats.data)
    else toast(liveCats.error)

    if (liveItems.ok) setLiveStreams(liveItems.data)
    else toast(liveItems.error)
  }, [source, toast])

  const fetchLibrary = useCallback(async (): Promise<void> => {
    const [vodCats, vodItems, seriesCats, seriesItems] =
      source === 'veloplay'
        ? await Promise.all([
            veloPlay.vodCategories(),
            veloPlay.vodStreams(),
            veloPlay.seriesCategories(),
            veloPlay.seriesList()
          ])
        : await Promise.all([
            xtream.vodCategories(),
            xtream.vodStreams(),
            xtream.seriesCategories(),
            xtream.seriesList()
          ])

    if (vodCats.ok) setVodCategories(vodCats.data)
    else toast(vodCats.error)

    if (vodItems.ok) setVodStreams(vodItems.data)
    else toast(vodItems.error)

    if (seriesCats.ok) setSeriesCategories(seriesCats.data)
    else toast(seriesCats.error)

    if (seriesItems.ok) setSeries(seriesItems.data)
    else toast(seriesItems.error)
  }, [source, toast])

  const ensureLibrary = useCallback((force = false): Promise<void> => {
    if (force) {
      libraryLoadedRef.current = false
      libraryPromiseRef.current = null
    }
    if (libraryLoadedRef.current) return Promise.resolve()
    if (libraryPromiseRef.current) return libraryPromiseRef.current

    setLibraryLoading(true)
    const pending = fetchLibrary().finally(() => {
      libraryLoadedRef.current = true
      libraryPromiseRef.current = null
      setLibraryLoading(false)
    })
    libraryPromiseRef.current = pending
    return pending
  }, [fetchLibrary])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      await loadLive()
      if (!cancelled) setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [loadLive])

  const refresh = useCallback(async (scope: ContentScope = 'live'): Promise<void> => {
    setRefreshing(true)
    try {
      if (source === 'veloplay') {
        if (scope === 'live') await veloPlay.refreshLive()
        else await veloPlay.refreshLibrary()
      }
      if (scope === 'live') await loadLive()
      else await ensureLibrary(true)
    } finally {
      setRefreshing(false)
    }
  }, [ensureLibrary, loadLive, source])

  const value = useMemo<ContentValue>(
    () => ({
      source,
      loading,
      libraryLoading,
      refreshing,
      liveCategories,
      liveStreams,
      vodCategories,
      vodStreams,
      seriesCategories,
      series,
      ensureLibrary,
      refresh
    }),
    [
      source,
      loading,
      libraryLoading,
      refreshing,
      liveCategories,
      liveStreams,
      vodCategories,
      vodStreams,
      seriesCategories,
      series,
      ensureLibrary,
      refresh
    ]
  )

  return <ContentContext.Provider value={value}>{children}</ContentContext.Provider>
}

export function ContentGate({ children }: { children: ReactNode }): JSX.Element {
  const { loading } = useContent()

  if (loading) {
    return (
      <div className="content-loading">
        <span className="spinner" />
        <p>Carregando conteúdos…</p>
      </div>
    )
  }

  return <>{children}</>
}
