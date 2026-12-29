import { useEffect, useMemo, useRef, useState } from 'react'
import type { VodDetails, VodStream } from '@shared/types'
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
}

function movieFavoriteId(movie: VodStream): number | string {
  return movie.stream_id
}

export default function MoviesScreen(): JSX.Element {
  const toast = useToast()

  const content = useContent()
  const { ensureLibrary } = content
  const favorites = useFavorites(content.source, 'movies')
  const library = useLibraryFilters(content.vodCategories, content.vodStreams, 'terror', {
    favoriteIds: favorites.favoriteIds,
    favoriteIdOf: movieFavoriteId
  })
  const { categoryId, filtered } = library

  const favoriteCount = useMemo(
    () =>
      content.vodStreams.filter((movie) => favorites.favoriteIds.has(String(movie.stream_id)))
        .length,
    [content.vodStreams, favorites.favoriteIds]
  )

  useEffect(() => {
    void ensureLibrary()
  }, [ensureLibrary])

  const [selected, setSelected] = useState<VodStream | null>(null)
  const [details, setDetails] = useState<VodDetails | null>(null)
  const [loadingDetails, setLoadingDetails] = useState(false)
  const [starting, setStarting] = useState(false)
  const [player, setPlayer] = useState<PlayerState | null>(null)
  const requestRef = useRef(0)

  useEffect(() => {
    setSelected(null)
    setDetails(null)
  }, [categoryId])

  const posters: PosterItem[] = useMemo(
    () =>
      filtered.map((movie) => ({
        id: movie.stream_id,
        title: movie.name,
        image: movie.stream_icon,
        badge: movie.rating || undefined
      })),
    [filtered]
  )

  async function selectMovie(movie: VodStream): Promise<void> {
    setSelected(movie)
    setDetails(null)
    const token = ++requestRef.current
    setLoadingDetails(true)

    const result = await xtream.vodInfo(movie.stream_id)
    if (requestRef.current !== token) return
    setLoadingDetails(false)

    if (result.ok) setDetails(result.data)
    else toast(result.error)
  }

  function handlePosterSelect(item: PosterItem): void {
    const movie = filtered.find((entry) => entry.stream_id === item.id)
    if (movie) void selectMovie(movie)
  }

  async function resolveUrl(): Promise<string | null> {
    const streamId = details?.stream_id ?? selected?.stream_id
    if (!streamId) return null

    const extension = details?.container_extension || selected?.container_extension || 'mp4'
    const result = await xtream.vodUrl(streamId, extension)
    if (!result.ok) {
      toast(result.error)
      return null
    }
    return result.data
  }

  async function play(): Promise<void> {
    if (starting) return
    setStarting(true)
    try {
      const url = await resolveUrl()
      if (!url) return
      setPlayer({ url, title: details?.name || selected?.name || 'Filme' })
    } finally {
      setStarting(false)
    }
  }

  async function playExternal(): Promise<void> {
    if (starting) return
    setStarting(true)
    try {
      const url = await resolveUrl()
      if (!url) return
      const result = await xtream.openExternal(url)
      if (!result.ok) toast(result.error)
    } finally {
      setStarting(false)
    }
  }

  async function openExternal(): Promise<void> {
    if (!player) return
    const result = await xtream.openExternal(player.url)
    if (!result.ok) toast(result.error)
  }

  const cover = details?.cover_big || details?.movie_image || selected?.stream_icon || ''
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
        allLabel="Todos os filmes"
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
            placeholder="Buscar filme…"
          />
          <span className="catalog-count">
            {filtered.length} {filtered.length === 1 ? 'filme' : 'filmes'}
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
          selectedId={selected?.stream_id ?? null}
          onSelect={handlePosterSelect}
          emptyText={
            categoryId === 'favorites' ? 'Nenhum filme favorito.' : 'Nenhum filme encontrado.'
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
                onClick={() => {
                  setSelected(null)
                  setDetails(null)
                }}
                aria-label="Voltar"
                title="Voltar"
              >
                <Chevron direction="left" />
                <span>Voltar</span>
              </button>
              <strong>{details?.name || selected.name}</strong>
            </div>

            <div className="library-detail-body">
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

              <div className="library-detail-info">
                <h2 className="detail-title">{details?.name || selected.name}</h2>

                <div className="detail-meta">
                  {details?.rating ? <span className="pill">Nota {details.rating}</span> : null}
                  {details?.duration ? <span className="pill">{details.duration}</span> : null}
                  {details?.genre ? <span className="pill">{details.genre}</span> : null}
                  {details?.release_date ? (
                    <span className="pill">{details.release_date}</span>
                  ) : null}
                </div>

                {loadingDetails ? <p className="detail-hint">Carregando detalhes…</p> : null}

                {details?.plot ? <p className="detail-plot">{details.plot}</p> : null}
                {details?.cast ? (
                  <p className="detail-plot">
                    <strong>Elenco:</strong> {details.cast}
                  </p>
                ) : null}
                {details?.director ? (
                  <p className="detail-plot">
                    <strong>Direção:</strong> {details.director}
                  </p>
                ) : null}

                <div className="detail-actions">
                  <button
                    className="btn btn-primary"
                    type="button"
                    onClick={() => void play()}
                    disabled={loadingDetails || starting}
                  >
                    Assistir
                  </button>
                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={() => void playExternal()}
                    disabled={loadingDetails || starting}
                  >
                    Player externo
                  </button>
                  <FavoriteButton
                    active={favorites.isFavorite(selected.stream_id)}
                    onClick={() => favorites.toggleFavorite(selected.stream_id)}
                    showLabel
                  />
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {player ? (
        <FullPlayer
          url={player.url}
          title={player.title}
          label="Filme"
          onClose={() => setPlayer(null)}
          onOpenExternal={openExternal}
        />
      ) : null}
    </div>
  )
}
