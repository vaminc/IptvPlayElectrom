import { useEffect, useMemo, useState } from 'react'
import type { LiveStream, StreamExtension } from '@shared/types'
import { xtream } from '../services/xtream'
import { veloPlay } from '../services/veloplay'
import { useContent } from '../context/ContentContext'
import { useEpg } from '../hooks/useEpg'
import { useToast } from '../context/ToastContext'
import Sidebar from '../components/Sidebar'
import ChannelGrid from '../components/ChannelGrid'
import MediaPlayer from '../components/MediaPlayer'
import EpgPanel from '../components/EpgPanel'
import Chevron from '../components/Chevron'

function streamCategories(stream: LiveStream): string[] {
  const ids = stream.category_ids?.length ? stream.category_ids : [stream.category_id]
  return ids.map((id) => String(id))
}

function RefreshIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-2.6-6.4" />
      <path d="M21 4v5h-5" />
    </svg>
  )
}

export default function LiveScreen(): JSX.Element {
  const toast = useToast()
  const content = useContent()
  const categories = content.liveCategories
  const streams = content.liveStreams

  const [categoryId, setCategoryId] = useState(() => {
    const match = categories.find((category) =>
      category.category_name.toLowerCase().includes('globo')
    )
    return match ? match.category_id : 'all'
  })
  const [categorySearch, setCategorySearch] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<LiveStream | null>(null)
  const [extension, setExtension] = useState<StreamExtension>('m3u8')
  const [url, setUrl] = useState<string | null>(null)
  const [epgExpanded, setEpgExpanded] = useState(false)
  const [categoriesCollapsed, setCategoriesCollapsed] = useState(false)
  const [channelsCollapsed, setChannelsCollapsed] = useState(false)

  const { listings, loading: loadingEpg } = useEpg(
    selected?.stream_id ?? null,
    toast,
    content.source !== 'veloplay'
  )

  const counts = useMemo(() => {
    const map: Record<string, number> = {}
    for (const stream of streams) {
      for (const categoryId of streamCategories(stream)) {
        map[categoryId] = (map[categoryId] ?? 0) + 1
      }
    }
    return map
  }, [streams])

  useEffect(() => {
    if (!selected) {
      setUrl(null)
      return
    }

    let cancelled = false
    ;(async () => {
      const result =
        content.source === 'veloplay'
          ? await veloPlay.liveUrl(selected.stream_id)
          : await xtream.liveUrl(
              selected.stream_id,
              extension,
              selected.direct_source || undefined
            )
      if (cancelled) return
      if (result.ok) setUrl(result.data)
      else {
        setUrl(null)
        toast(result.error)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [selected, extension, content.source, toast])

  function handleSelect(stream: LiveStream): void {
    setSelected(stream)
    setEpgExpanded(false)
  }

  function toggleCategories(): void {
    const next = !categoriesCollapsed
    setCategoriesCollapsed(next)
    if (next) setChannelsCollapsed(false)
  }

  function toggleChannels(): void {
    const next = !channelsCollapsed
    setChannelsCollapsed(next)
    if (next) setCategoriesCollapsed(false)
  }

  const visibleCategories = useMemo(() => {
    const query = categorySearch.trim().toLowerCase()
    if (!query) return categories
    return categories.filter((category) =>
      category.category_name.toLowerCase().includes(query)
    )
  }, [categories, categorySearch])

  const filtered = useMemo(() => {
    const byCategory =
      categoryId === 'all'
        ? streams
        : streams.filter((stream) => streamCategories(stream).includes(categoryId))

    const query = search.trim().toLowerCase()
    if (!query) return byCategory
    return byCategory.filter((stream) => stream.name.toLowerCase().includes(query))
  }, [streams, categoryId, search])

  const browserClass = `live-browser ${categoriesCollapsed ? 'is-categories-collapsed' : ''} ${
    channelsCollapsed ? 'is-channels-collapsed' : ''
  }`
    .replace(/\s+/g, ' ')
    .trim()

  return (
    <div className="screen live-screen">
      <div className={browserClass}>
        <Sidebar
          categories={visibleCategories}
          activeId={categoryId}
          onSelect={setCategoryId}
          counts={counts}
          totalCount={streams.length}
          search={categorySearch}
          onSearchChange={setCategorySearch}
          collapsed={categoriesCollapsed}
          onToggleCollapse={toggleCategories}
        />

        <main className={`catalog ${channelsCollapsed ? 'is-collapsed' : ''}`}>
          {channelsCollapsed ? (
            <div className="panel-rail">
              <button
                className="icon-btn panel-collapse"
                type="button"
                onClick={toggleChannels}
                title="Expandir canais"
                aria-label="Expandir canais"
              >
                <Chevron direction="left" />
              </button>
            </div>
          ) : (
            <>
              <div className="panel-header">
                <span className="panel-title">Canais</span>
                <input
                  className="search search-sm"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar…"
                />
                <button
                  className="icon-btn panel-collapse"
                  type="button"
                  onClick={toggleChannels}
                  title="Recolher canais"
                  aria-label="Recolher canais"
                >
                  <Chevron direction="right" />
                </button>
              </div>

              <div className="live-subheader">
                <span className="catalog-count">{filtered.length} canais</span>
                <button
                  className="icon-btn"
                  type="button"
                  onClick={() => void content.refresh('live')}
                  disabled={content.refreshing}
                  aria-label="Atualizar"
                  title="Atualizar"
                >
                  <RefreshIcon />
                </button>
              </div>

              <ChannelGrid
                streams={filtered}
                loading={content.loading}
                selectedId={selected?.stream_id ?? null}
                onSelect={handleSelect}
                resetKey={`${categoryId}|${search}`}
              />
            </>
          )}
        </main>
      </div>

      <section className={`now-playing ${epgExpanded ? 'is-epg-expanded' : ''}`.trim()}>
        <MediaPlayer
          url={url}
          title={selected?.name ?? null}
          label="Ao vivo"
          placeholder="Selecione um canal para começar"
          extension={extension}
          cacheBustManifests={content.source === 'veloplay'}
          onExtensionChange={content.source === 'veloplay' ? undefined : setExtension}
        />
        <EpgPanel
          listings={listings}
          loading={loadingEpg}
          channelName={selected?.name ?? null}
          expanded={epgExpanded}
          onToggle={() => setEpgExpanded((value) => !value)}
        />
      </section>
    </div>
  )
}
