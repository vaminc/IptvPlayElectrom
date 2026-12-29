import type {
  AuthInfo,
  Category,
  EpgListing,
  LiveStream,
  LoginInput,
  Result,
  SeriesDetails,
  SeriesEpisode,
  SeriesItem,
  SeriesSeason,
  StreamExtension,
  VodDetails,
  VodStream,
  XtreamCredentials,
  XtreamServerInfo,
  XtreamUserInfo
} from '@shared/types'
import { callXtream, mediaUrl } from './api'
import { setSavedSource } from './source'

/**
 * Cliente Xtream Codes para o navegador.
 *
 * Mesmo contrato do app desktop (todas as funções devolvem Result<T>), mas as
 * requisições passam pelo api.php e a sessão vive em memória + localStorage.
 */
const STORAGE_KEY = 'iptv-electrom.web.credentials'

let session: XtreamCredentials | null = null

async function wrap<T>(operation: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await operation() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

function normalizeServer(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) throw new Error('Informe o servidor (URL do Xtream Codes).')

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`

  let url: URL
  try {
    url = new URL(withProtocol)
  } catch {
    throw new Error('URL do servidor inválida.')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('O servidor precisa usar http ou https.')
  }

  const path = url.pathname.replace(/\/+$/, '')
  return `${url.protocol}//${url.host}${path}`
}

function requireSession(): XtreamCredentials {
  if (!session) throw new Error('Sessão expirada. Faça login novamente.')
  return session
}

async function apiJson(
  action?: string,
  params?: Record<string, string | number | undefined>
): Promise<unknown> {
  const credentials = requireSession()
  return callXtream({
    server: credentials.server,
    username: credentials.username,
    password: credentials.password,
    action,
    params
  })
}

function asArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[]
  if (value && typeof value === 'object') return [value as T]
  return []
}

function decodeEpgText(value: string | null | undefined): string {
  const text = (value ?? '').trim()
  if (text.length < 8 || /\s/.test(text) || text.length % 4 !== 0) return value ?? ''
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return value ?? ''

  try {
    const binary = atob(text)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const decoded = new TextDecoder('utf-8').decode(bytes)

    if (!decoded || decoded.length < 2) return value ?? ''
    if (/[\u0000-\u0008\u000E-\u001F\uFFFD]/.test(decoded)) return value ?? ''
    if (!/[A-Za-zÀ-ÿ0-9]/.test(decoded)) return value ?? ''
    return decoded
  } catch {
    return value ?? ''
  }
}

function str(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return fallback
  return String(value)
}

function firstImage(value: unknown): string {
  if (Array.isArray(value)) return value.length > 0 ? str(value[0]) : ''
  return str(value)
}

function normalizeExtension(extension: string | undefined): string {
  const ext = (extension ?? '').replace(/^\./, '').trim()
  return ext || 'mp4'
}

// ---------------------------------------------------------------------------
// Credenciais lembradas (localStorage)
// ---------------------------------------------------------------------------

function readStoredCredentials(): XtreamCredentials | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null

    const parsed = JSON.parse(raw) as Partial<XtreamCredentials>
    if (!parsed.server || !parsed.username || !parsed.password) return null

    return { server: parsed.server, username: parsed.username, password: parsed.password }
  } catch {
    return null
  }
}

function storeCredentials(credentials: XtreamCredentials): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(credentials))
  } catch {
    /* modo privado / storage cheio: segue sem lembrar */
  }
}

function clearStoredCredentials(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* sem storage disponível */
  }
}

// ---------------------------------------------------------------------------
// Sessão
// ---------------------------------------------------------------------------

async function performLogin(input: LoginInput): Promise<AuthInfo> {
  if (!input.username) throw new Error('Informe o usuário.')
  if (!input.password) throw new Error('Informe a senha.')

  const base = normalizeServer(input.server)
  const data = (await callXtream({
    server: base,
    username: input.username,
    password: input.password
  })) as { user_info?: XtreamUserInfo; server_info?: XtreamServerInfo; message?: string } | null

  const userInfo = data?.user_info
  if (!userInfo) {
    throw new Error(data?.message || 'Resposta inválida do servidor Xtream Codes.')
  }

  if (Number(userInfo.auth) !== 1) {
    throw new Error('Usuário ou senha inválidos.')
  }

  if (userInfo.status && /disabled|banned|expired|inactive/i.test(userInfo.status)) {
    throw new Error(`Conta indisponível (${userInfo.status}).`)
  }

  const credentials: XtreamCredentials = {
    server: base,
    username: input.username,
    password: input.password
  }
  session = credentials
  setSavedSource('xtream')

  if (input.remember === false) clearStoredCredentials()
  else storeCredentials(credentials)

  return {
    source: 'xtream',
    server: base,
    username: input.username,
    userInfo,
    serverInfo: data?.server_info ?? null
  }
}

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

async function getLiveCategories(): Promise<Category[]> {
  const data = await apiJson('get_live_categories')
  return asArray<Category>(data).filter((item) => item && item.category_id !== undefined)
}

async function getLiveStreams(categoryId?: string): Promise<LiveStream[]> {
  const data = await apiJson('get_live_streams', { category_id: categoryId })
  return asArray<LiveStream>(data)
    .filter((item) => item && item.stream_id !== undefined)
    .map((item) => {
      // Alguns provedores Xtream devolvem category_ids como números (por exemplo
      // [2579]), embora as categorias usem category_id em texto. O contrato do
      // frontend é string[], então normalizamos os dois formatos aqui.
      const primaryCategory = str(item.category_id)
      const extraCategories = Array.isArray(item.category_ids)
        ? item.category_ids.map((value: unknown) => str(value)).filter((value) => value !== '')
        : []
      const categoryIds = Array.from(
        new Set(primaryCategory ? [primaryCategory, ...extraCategories] : extraCategories)
      )

      return {
        ...item,
        category_id: categoryIds[0] ?? '',
        category_ids: categoryIds.length > 0 ? categoryIds : undefined
      }
    })
}

async function getShortEpg(streamId: number | string, limit = 12): Promise<EpgListing[]> {
  const data = (await apiJson('get_short_epg', { stream_id: streamId, limit })) as {
    epg_listings?: unknown
  } | null

  const listings = asArray<EpgListing>(data?.epg_listings)
  return listings
    .filter((item) => item && item.title !== undefined)
    .map((item) => ({
      ...item,
      title: decodeEpgText(item.title),
      description: decodeEpgText(item.description)
    }))
    .sort((a, b) => Number(a.start_timestamp) - Number(b.start_timestamp))
}

async function getVodCategories(): Promise<Category[]> {
  const data = await apiJson('get_vod_categories')
  return asArray<Category>(data).filter((item) => item && item.category_id !== undefined)
}

async function getVodStreams(categoryId?: string): Promise<VodStream[]> {
  const data = await apiJson('get_vod_streams', { category_id: categoryId })
  return asArray<VodStream>(data)
    .filter((item) => item && item.stream_id !== undefined)
    .map((item) => ({
      num: Number(item.num ?? 0),
      name: str(item.name),
      stream_id: Number(item.stream_id),
      stream_icon: str(item.stream_icon),
      rating: str(item.rating),
      rating_5based: Number(item.rating_5based ?? 0),
      added: str(item.added),
      category_id: str(item.category_id),
      container_extension: normalizeExtension(str(item.container_extension)),
      direct_source: str(item.direct_source)
    }))
}

async function getVodDetails(vodId: number | string): Promise<VodDetails> {
  const data = (await apiJson('get_vod_info', { vod_id: vodId })) as {
    info?: Record<string, unknown>
    movie_data?: Record<string, unknown>
  } | null

  const info = data?.info ?? {}
  const movie = data?.movie_data ?? {}

  return {
    stream_id: Number(movie.stream_id ?? vodId),
    name: str(movie.name ?? info.name),
    container_extension: normalizeExtension(str(movie.container_extension)),
    movie_image: firstImage(info.movie_image ?? info.cover_big),
    cover_big: firstImage(info.cover_big ?? info.movie_image),
    plot: str(info.plot ?? info.description),
    genre: str(info.genre),
    duration: str(info.duration),
    rating: str(info.rating),
    release_date: str(info.releaseDate ?? info.release_date ?? info.releasedate),
    cast: str(info.cast ?? info.actors),
    director: str(info.director),
    backdrop_path: Array.isArray(info.backdrop_path)
      ? info.backdrop_path.map((value) => str(value))
      : info.backdrop_path
        ? [str(info.backdrop_path)]
        : []
  }
}

async function getSeriesCategories(): Promise<Category[]> {
  const data = await apiJson('get_series_categories')
  return asArray<Category>(data).filter((item) => item && item.category_id !== undefined)
}

async function getSeriesList(categoryId?: string): Promise<SeriesItem[]> {
  const data = await apiJson('get_series', { category_id: categoryId })
  return asArray<Record<string, unknown>>(data)
    .filter((item) => item && item.series_id !== undefined)
    .map((item) => ({
      num: Number(item.num ?? 0),
      name: str(item.name),
      series_id: Number(item.series_id),
      cover: firstImage(item.cover ?? item.cover_big),
      plot: str(item.plot),
      cast: str(item.cast),
      director: str(item.director),
      genre: str(item.genre),
      release_date: str(item.release_date ?? item.releaseDate),
      rating: str(item.rating),
      rating_5based: Number(item.rating_5based ?? 0),
      backdrop_path: Array.isArray(item.backdrop_path)
        ? item.backdrop_path.map((value) => str(value))
        : item.backdrop_path
          ? [str(item.backdrop_path)]
          : [],
      youtube_trailer: str(item.youtube_trailer),
      episode_run_time: str(item.episode_run_time),
      category_id: str(item.category_id)
    }))
}

async function getSeriesDetails(seriesId: number): Promise<SeriesDetails> {
  const data = (await apiJson('get_series_info', { series_id: seriesId })) as {
    info?: Record<string, unknown>
    seasons?: unknown
    episodes?: Record<string, unknown>
  } | null

  const info = data?.info ?? {}

  const seasons: SeriesSeason[] = asArray<Record<string, unknown>>(data?.seasons)
    .map((season) => ({
      season_number: Number(season.season_number ?? 0),
      name: str(season.name, `Temporada ${Number(season.season_number ?? 0)}`),
      cover: str(season.cover ?? season.cover_big),
      episode_count: Number(season.episode_count ?? 0)
    }))
    .sort((a, b) => a.season_number - b.season_number)

  const episodes: SeriesEpisode[] = []
  const rawEpisodes = data?.episodes

  if (rawEpisodes && typeof rawEpisodes === 'object') {
    for (const [seasonKey, value] of Object.entries(rawEpisodes)) {
      for (const episode of asArray<Record<string, unknown>>(value)) {
        const episodeInfo = (episode.info ?? {}) as Record<string, unknown>
        episodes.push({
          id: str(episode.id, ''),
          episode_num: Number(episode.episode_num ?? 0),
          season: Number(episode.season ?? seasonKey ?? 0),
          title: str(episode.title, `Episódio ${Number(episode.episode_num ?? 0)}`),
          container_extension: normalizeExtension(str(episode.container_extension)),
          plot: str(episodeInfo.plot),
          image: firstImage(episodeInfo.movie_image),
          duration: str(episodeInfo.duration)
        })
      }
    }
  }

  episodes.sort((a, b) => a.season - b.season || a.episode_num - b.episode_num)

  let finalSeasons = seasons
  if (finalSeasons.length === 0 && episodes.length > 0) {
    const numbers = [...new Set(episodes.map((episode) => episode.season))].sort((a, b) => a - b)
    finalSeasons = numbers.map((seasonNumber) => ({
      season_number: seasonNumber,
      name: `Temporada ${seasonNumber}`,
      cover: '',
      episode_count: episodes.filter((episode) => episode.season === seasonNumber).length
    }))
  }

  return {
    name: str(info.name),
    cover: firstImage(info.cover ?? info.cover_big ?? info.movie_image),
    plot: str(info.plot),
    cast: str(info.cast),
    director: str(info.director),
    genre: str(info.genre),
    release_date: str(info.releaseDate ?? info.release_date ?? info.releasedate),
    rating: str(info.rating),
    seasons: finalSeasons,
    episodes
  }
}

// ---------------------------------------------------------------------------
// URLs de stream
// ---------------------------------------------------------------------------

async function buildLiveUrl(
  streamId: number | string,
  extension: StreamExtension = 'm3u8',
  directSource?: string
): Promise<string> {
  const credentials = requireSession()

  if (directSource && /^https?:\/\//i.test(directSource)) return mediaUrl(directSource)

  const user = encodeURIComponent(credentials.username)
  const pass = encodeURIComponent(credentials.password)
  return mediaUrl(`${credentials.server}/live/${user}/${pass}/${streamId}.${extension}`)
}

async function buildVodUrl(streamId: number | string, extension: string): Promise<string> {
  const credentials = requireSession()
  const user = encodeURIComponent(credentials.username)
  const pass = encodeURIComponent(credentials.password)
  return mediaUrl(`${credentials.server}/movie/${user}/${pass}/${streamId}.${normalizeExtension(extension)}`)
}

async function buildSeriesUrl(episodeId: string | number, extension: string): Promise<string> {
  const credentials = requireSession()
  const user = encodeURIComponent(credentials.username)
  const pass = encodeURIComponent(credentials.password)
  return mediaUrl(
    `${credentials.server}/series/${user}/${pass}/${episodeId}.${normalizeExtension(extension)}`
  )
}

// ---------------------------------------------------------------------------
// API pública (mesmo formato do app desktop)
// ---------------------------------------------------------------------------

export const xtream = {
  login: (input: LoginInput) => wrap(() => performLogin(input)),

  restore: () =>
    wrap(async () => {
      const saved = readStoredCredentials()
      if (!saved) return null
      return performLogin({ ...saved, remember: true })
    }),

  savedCredentials: () => wrap(async () => readStoredCredentials()),

  logout: () =>
    wrap(async () => {
      session = null
      return null
    }),

  liveCategories: () => wrap(() => getLiveCategories()),
  liveStreams: (categoryId?: string) => wrap(() => getLiveStreams(categoryId)),
  shortEpg: (streamId: number | string, limit?: number) => wrap(() => getShortEpg(streamId, limit)),
  liveUrl: (streamId: number | string, extension?: StreamExtension, directSource?: string) =>
    wrap(() => buildLiveUrl(streamId, extension, directSource)),

  vodCategories: () => wrap(() => getVodCategories()),
  vodStreams: (categoryId?: string) => wrap(() => getVodStreams(categoryId)),
  vodInfo: (vodId: number | string) => wrap(() => getVodDetails(vodId)),
  vodUrl: (streamId: number | string, extension: string) => wrap(() => buildVodUrl(streamId, extension)),

  seriesCategories: () => wrap(() => getSeriesCategories()),
  seriesList: (categoryId?: string) => wrap(() => getSeriesList(categoryId)),
  seriesInfo: (seriesId: number) => wrap(() => getSeriesDetails(seriesId)),
  seriesUrl: (episodeId: string | number, extension: string) =>
    wrap(() => buildSeriesUrl(episodeId, extension))
}
