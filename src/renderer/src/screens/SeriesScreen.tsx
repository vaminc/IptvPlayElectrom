import { useEffect, useMemo, useRef, useState } from 'react'
import type { SeriesDetails, SeriesEpisode, SeriesItem } from '@shared/types'
import { xtream } from '../services/xtream'
import { useContent } from '../context/ContentContext'
import { useToast } from '../context/ToastContext'
import { useLibraryFilters } from '../hooks/useLibraryFilters'
import { useFavorites } from '../hooks/useFavorites'
import CategorySidebar from '../components/CategorySidebar'
import PosterGrid, { type PosterItem } from '../components/PosterGrid'
import FavoriteButton from '../components/FavoriteButton'
import FullPlayer from '../components/FullPlayer'
import Chevron from '../components/Chevron'

interface PlayerState {
  url: string
  title: string
  label: string
  episode: SeriesEpisode
}

function seriesFavoriteId(item: SeriesItem): number | string {
  return item.series_id
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export default function SeriesScreen(): JSX.Element {
  const toast = useToast()

  const content = useContent()
  const { ensureLibrary } = content
  const favorites = useFavorites(content.source, 'series')
  const library = useLibraryFilters(content.seriesCategories, content.series, 'netflix', {
    favoriteIds: favorites.favoriteIds,
    favoriteIdOf: seriesFavoriteId
  })
  const { categoryId, filtered } = library

  const favoriteCount = useMemo(
    () =>
      content.series.filter((item) => favorites.favoriteIds.has(String(item.series_id))).length,
    [content.series, favorites.favoriteIds]
  )

  useEffect(() => {
    void ensureLibrary()
  }, [ensureLibrary])

  const [selected, setSelected] = useState<SeriesItem | null>(null)
  const [details, setDetails] = useState<SeriesDetails | null>(null)
  const [loadingDetails, setLoadingDetails] = useState(false)
  const [starting, setStarting] = useState(false)
  const [activeSeason, setActiveSeason] = useState<number | null>(null)
  const [player, setPlayer] = useState<PlayerState | null>(null)
  const requestRef = useRef(0)

  useEffect(() => {
    setSelected(null)
    setDetails(null)
    setActiveSeason(null)
  }, [categoryId])

  const posters: PosterItem[] = useMemo(
    () =>
      filtered.map((item) => ({
        id: item.series_id,
        title: item.name,
        image: item.cover,
        badge: item.rating || undefined
      })),
    [filtered]
  )

  const seasonEpisodes = useMemo(() => {
    if (!details || activeSeason === null) return []
    return details.episodes.filter((episode) => episode.season === activeSeason)
  }, [details, activeSeason])

  const episodeIndex = useMemo(() => {
    if (!player || !details) return -1
    return details.episodes.findIndex((episode) => String(episode.id) === String(player.episode.id))
  }, [player, details])

  const prevEpisode =
    details && episodeIndex > 0 ? details.episodes[episodeIndex - 1] : null

  const nextEpisode =
    details && episodeIndex >= 0 && episodeIndex < details.episodes.length - 1
      ? details.episodes[episodeIndex + 1]
      : null

  async function selectSeries(item: SeriesItem): Promise<void> {
    setSelected(item)
    setDetails(null)
    setActiveSeason(null)

    const token = ++requestRef.current
    setLoadingDetails(true)

    const result = await xtream.seriesInfo(item.series_id)
    if (requestRef.current !== token) return
    setLoadingDetails(false)

    if (!result.ok) {
      toast(result.error)
      return
    }

    setDetails(result.data)
    const firstSeason =
      result.data.seasons[0]?.season_number ?? result.data.episodes[0]?.season ?? null
    setActiveSeason(firstSeason)
  }

  function handlePosterSelect(item: PosterItem): void {
    const series = filtered.find((entry) => entry.series_id === item.id)
    if (series) void selectSeries(series)
  }

  function closeDetail(): void {
    setSelected(null)
    setDetails(null)
    setActiveSeason(null)
  }

  async function playEpisode(episode: SeriesEpisode): Promise<void> {
    if (starting) return
    setStarting(true)
    try {
      const result = await xtream.seriesUrl(episode.id, episode.container_extension || 'mp4')
      if (!result.ok) {
        toast(result.error)
        return
      }

      // Mantém a temporada exibida em sincronia quando se avança pelo player.
      setActiveSeason(episode.season)

      const name = details?.name || selected?.name || 'Série'
      setPlayer({
        url: result.data,
        title: `${name} | ${episode.title}`,
        label: `T:${pad(episode.season)} EP:${pad(episode.episode_num)}`,
        episode
      })
    } finally {
      setStarting(false)
    }
  }

  async function playEpisodeExternal(episode: SeriesEpisode): Promise<void> {
    if (starting) return
    setStarting(true)
    try {
      const result = await xtream.seriesUrl(episode.id, episode.container_extension || 'mp4')
      if (!result.ok) {
        toast(result.error)
        return
      }
      const opened = await xtream.openExternal(result.data)
      if (!opened.ok) toast(opened.error)
    } finally {
      setStarting(false)
    }
  }

  async function playFirst(): Promise<void> {
    const episode = seasonEpisodes[0] ?? details?.episodes[0]
    if (!episode) {
      toast('Nenhum episódio disponível.')
      return
    }
    await playEpisode(episode)
  }

  async function openExternal(): Promise<void> {
    if (!player) return
    const result = await xtream.openExternal(player.url)
    if (!result.ok) toast(result.error)
  }

  const cover = details?.cover || selected?.cover || ''
  const layoutClass = `screen library-screen ${
    library.collapsed ? 'is-categories-collapsed' : ''
  }`.trim()

  return (
    <div className={layoutClass}>
      <CategorySidebar
        categories={library.visibleCategories}
        activeId={library.categoryId}
        onSelect={library.selectCategory}
        search={library.categorySearch}
        onSearchChange={library.setCategorySearch}
        allLabel="Todas as séries"
        favoritesCount={favoriteCount}
        collapsed={library.collapsed}
        onToggleCollapse={library.toggleCollapsed}
      />

      <section className="library-content">
        <div className="catalog-toolbar">
          <input
            className="search"
            type="search"
            value={library.search}
            onChange={(event) => library.setSearch(event.target.value)}
            placeholder="Buscar série…"
          />
          <span className="catalog-count">
            {filtered.length} {filtered.length === 1 ? 'série' : 'séries'}
          </span>
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => void content.refresh('library')}
            disabled={content.refreshing}
          >
            {content.refreshing ? 'Atualizando…' : 'Atualizar'}
          </button>
        </div>

        <PosterGrid
          items={posters}
          loading={content.libraryLoading}
          selectedId={selected?.series_id ?? null}
          onSelect={handlePosterSelect}
          emptyText={
            categoryId === 'favorites' ? 'Nenhuma série favorita.' : 'Nenhuma série encontrada.'
          }
          isFavorite={favorites.isFavorite}
          onToggleFavorite={(item) => favorites.toggleFavorite(item.id)}
          resetKey={`${library.categoryId}|${library.search}`}
        />

        {selected ? (
          <div className="library-detail">
            <div className="library-detail-head">
              <button
                className="btn btn-ghost detail-back"
                type="button"
                onClick={closeDetail}
                aria-label="Voltar"
                title="Voltar"
              >
                <Chevron direction="left" />
                <span>Voltar</span>
              </button>
              <strong>{details?.name || selected.name}</strong>
            </div>

            <div className="library-detail-body series-detail-body">
              <div className="library-detail-info">
                <h2 className="detail-title">{details?.name || selected.name}</h2>

                <div className="detail-meta">
                  {details?.rating ? <span className="pill">Nota {details.rating}</span> : null}
                  {details?.genre ? <span className="pill">{details.genre}</span> : null}
                  {details?.release_date ? (
                    <span className="pill">{details.release_date}</span>
                  ) : null}
                </div>

                {loadingDetails ? <p className="detail-hint">Carregando episódios…</p> : null}

                {details?.plot ? <p className="detail-plot">{details.plot}</p> : null}

                <div className="detail-actions">
                  <button
                    className="btn btn-primary"
                    type="button"
                    onClick={() => void playFirst()}
                    disabled={loadingDetails || starting || !details}
                  >
                    Assistir
                  </button>
                  <FavoriteButton
                    active={favorites.isFavorite(selected.series_id)}
                    onClick={() => favorites.toggleFavorite(selected.series_id)}
                    showLabel
                  />
                </div>

                {details && details.seasons.length > 0 ? (
                  <div className="chips chips-tight">
                    {details.seasons.map((season) => (
                      <button
                        key={season.season_number}
                        type="button"
                        className={`chip ${activeSeason === season.season_number ? 'is-active' : ''}`}
                        onClick={() => setActiveSeason(season.season_number)}
                      >
                        {`T:${pad(season.season_number)}`}
                      </button>
                    ))}
                  </div>
                ) : null}

                {details && seasonEpisodes.length > 0 ? (
                  <div className="episode-list">
                    {seasonEpisodes.map((episode) => (
                      <div className="episode-item" key={String(episode.id)}>
                        <button
                          type="button"
                          className="episode-main"
                          onClick={() => void playEpisode(episode)}
                          title={episode.title}
                        >
                          <span className="episode-code">
                            T:{pad(episode.season)} EP:{pad(episode.episode_num)}
                          </span>
                          <span className="episode-sep">|</span>
                          <span className="episode-title">{episode.title}</span>
                          <span className="episode-play">▶</span>
                        </button>
                        <button
                          type="button"
                          className="episode-external"
                          onClick={() => void playEpisodeExternal(episode)}
                          title="Abrir no player externo"
                          aria-label="Abrir no player externo"
                        >
                          ↗
                        </button>
                      </div>
                    ))}
                  </div>
                ) : details && !loadingDetails ? (
                  <p className="detail-hint">Nenhum episódio disponível.</p>
                ) : null}
              </div>

              <div className="library-detail-cover">
                {cover ? (
                  <img
                    src={cover}
                    alt=""
                    decoding="async"
                    onError={(event) => {
                      event.currentTarget.style.display = 'none'
                    }}
                  />
                ) : (
                  <span className="detail-initial">{selected.name.charAt(0).toUpperCase()}</span>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {player ? (
        <FullPlayer
          url={player.url}
          title={player.title}
          label={player.label}
          onClose={() => setPlayer(null)}
          onOpenExternal={openExternal}
          onPrev={prevEpisode ? () => void playEpisode(prevEpisode) : undefined}
          onNext={nextEpisode ? () => void playEpisode(nextEpisode) : undefined}
        />
      ) : null}
    </div>
  )
}
