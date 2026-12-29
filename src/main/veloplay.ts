import { randomBytes } from 'node:crypto'
import type {
  AuthInfo,
  Category,
  LiveStream,
  SeriesDetails,
  SeriesEpisode,
  SeriesItem,
  SeriesSeason,
  VodDetails,
  VodStream,
  XtreamServerInfo,
  XtreamUserInfo
} from '@shared/types'

/**
 * Fonte VeloTv (canais ao vivo, filmes e séries).
 *
 * Todo o protocolo do app Android fica isolado aqui: registro de aparelho
 * convidado, login com JWT, leitura do catálogo e escolha do stream HLS.
 * Nenhuma credencial de usuário é necessária ou persistida.
 */
const HOST = 'https://fastcdn.bond'
const APP_KEY = 'H47eqVxPJfyFJCdd'
const USER_AGENT = 'okhttp/3.12.12'
const REQUEST_TIMEOUT_MS = 25_000
const UNCATEGORIZED_ID = '__none'
const VOD_ITEMS_PER_CATEGORY = 500

interface VeloCategory {
  id: string
  display_name: string
}

interface VeloRawCategory {
  _id?: string
  id?: string
  display_name?: string
}

interface VeloStream {
  resolution?: string
  url?: string
}

interface VeloChannel {
  _id: string
  display_name?: string
  logo?: string
  poster?: string
  streams?: VeloStream[]
}

interface VeloResponse {
  code?: number
  msg?: string
  info?: { uname?: string; passwd?: string; device_id?: string }
  token?: { access?: string }
  categories?: VeloCategory[]
  channels?: VeloChannel[]
}

interface VeloCatalog {
  categories: VeloCategory[]
  channels: Array<VeloChannel & { categoryIds: string[] }>
}

interface VeloVodAsset {
  _id: string
  _type?: string
  title?: string
  score?: number | string
  posters?: string[]
  series_status?: string
}

interface VeloVodPage {
  assets?: VeloVodAsset[]
}

interface VeloVodImage {
  type?: string
  url?: string
}

interface VeloVodPerson {
  name?: string
}

interface VeloVodChild {
  _id?: string
  seq?: number
  title?: string | null
}

interface VeloVodDetail {
  _id?: string
  _type?: string
  title?: string
  score?: number | string
  release_at?: unknown
  tags?: unknown
  description?: string
  images?: VeloVodImage[]
  directors?: VeloVodPerson[]
  actors?: VeloVodPerson[]
  children?: { total?: number; items?: VeloVodChild[] }
}

interface VeloVodSeason {
  id: string
  seasonNumber: number
  title: string
  poster: string
  rating: number
}

interface VeloVodSeriesGroup {
  seriesId: number
  name: string
  rating: number
  seasons: VeloVodSeason[]
  categoryIds: string[]
}

interface VeloVodCatalog {
  vodCategories: Category[]
  seriesCategories: Category[]
  movies: Array<VeloVodAsset & { categoryIds: string[] }>
  series: VeloVodSeriesGroup[]
  bySeriesId: Map<number, VeloVodSeriesGroup>
}

interface VeloPlaySource {
  resolution?: string
  url?: string
}

class VeloHttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'VeloHttpError'
  }
}

let tokenPromise: Promise<string> | null = null
let catalogPromise: Promise<VeloCatalog> | null = null
let catalogCache: VeloCatalog | null = null
let vodCatalogPromise: Promise<VeloVodCatalog> | null = null
let vodCatalogCache: VeloVodCatalog | null = null
const seriesDetailsCache = new Map<number, Promise<SeriesDetails>>()

function registerBody(): Record<string, string> {
  return {
    android_id: randomBytes(8).toString('hex'),
    app_key: APP_KEY,
    board: 'taro',
    brand: 'samsung',
    cpu_abi: 'arm64-v8a',
    cpu_id: '0000000000000001',
    device: 'b0q',
    disk_info: '',
    display: 'TP1A.220624.014',
    eth_mac: '02:00:00:00:00:00',
    fingerprint: 'samsung/b0q:9/x:user/release-keys',
    gw_mac: '02:00:00:00:00:00',
    hardware: 'qcom',
    host: 'Build2',
    manufacturer: 'samsung',
    ram_sz: '4,13 GB',
    rom_sz: '135 GB',
    android_sn: 'unknown',
    ver_id: '1.4.0',
    wlan_mac: '02:00:00:00:00:00'
  }
}

async function request<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; token?: string } = {}
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const response = await fetch(`${HOST}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': 'pt-BR',
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {})
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal
    })

    const text = (await response.text()).trim()
    let payload: VeloResponse | null = null
    if (text) {
      try {
        payload = JSON.parse(text) as VeloResponse
      } catch {
        if (response.ok) throw new Error('Resposta do VeloTv não é um JSON válido.')
      }
    }

    if (!response.ok) {
      throw new VeloHttpError(
        response.status,
        payload?.msg || `O VeloTv respondeu HTTP ${response.status}.`
      )
    }

    if (!payload) throw new Error('Resposta vazia do VeloTv.')
    return payload as T
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Tempo esgotado ao contactar o VeloTv.')
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

async function authenticate(): Promise<string> {
  const registration = await request<VeloResponse>('/velo/mob/user/v1/register', {
    method: 'POST',
    body: registerBody()
  })
  const info = registration.info
  if (registration.code !== 0 || !info?.uname || !info.passwd || !info.device_id) {
    throw new Error(registration.msg || 'Não foi possível registrar a sessão convidada do VeloTv.')
  }

  const login = await request<VeloResponse>('/velo/mob/user/v1/login', {
    method: 'POST',
    body: {
      username: info.uname,
      password: info.passwd,
      device_id: info.device_id,
      canal_code: 'default'
    }
  })
  const access = login.token?.access
  if (login.code !== 0 || !access) {
    throw new Error(login.msg || 'Não foi possível entrar na sessão convidada do VeloTv.')
  }
  return access
}

function ensureToken(force = false): Promise<string> {
  if (force) tokenPromise = null
  if (tokenPromise) return tokenPromise

  const pending = authenticate().catch((error: unknown) => {
    if (tokenPromise === pending) tokenPromise = null
    throw error
  })
  tokenPromise = pending
  return pending
}

async function getWithAuth<T>(path: string): Promise<T> {
  let token = await ensureToken()
  try {
    return await request<T>(path, { token })
  } catch (error) {
    if (!(error instanceof VeloHttpError) || error.status !== 401) throw error
  }

  token = await ensureToken(true)
  return request<T>(path, { token })
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

const QUALITY_PREFERENCE = ['hd', '720p', 'hd+', '1080p', 'uhd', '4k', '360p', '480p', 'sd']

function pickStreamUrl(streams: VeloStream[] | undefined): string {
  const valid = (streams ?? []).filter(
    (stream): stream is VeloStream & { url: string } => isHttpsUrl(stream.url)
  )
  for (const quality of QUALITY_PREFERENCE) {
    const match = valid.find((stream) => (stream.resolution ?? '').toLowerCase() === quality)
    if (match) return match.url
  }
  return valid[0]?.url ?? ''
}

async function fetchCatalog(): Promise<VeloCatalog> {
  const [categoryResponse, channelResponse] = await Promise.all([
    getWithAuth<{ categories?: VeloCategory[] }>('/velo/mob/stella/v1/categories'),
    getWithAuth<{ channels?: VeloChannel[] }>('/velo/mob/stella/v1/channels?category_id=')
  ])

  const categories = categoryResponse.categories ?? []
  const channels = (channelResponse.channels ?? []).filter(
    (channel) => pickStreamUrl(channel.streams) !== ''
  )
  const memberships = new Map<string, string[]>()

  for (const category of categories) {
    try {
      const subset = await getWithAuth<{ channels?: VeloChannel[] }>(
        `/velo/mob/stella/v1/channels?category_id=${encodeURIComponent(category.id)}`
      )
      for (const channel of subset.channels ?? []) {
        const ids = memberships.get(channel._id) ?? []
        if (!ids.includes(category.id)) ids.push(category.id)
        memberships.set(channel._id, ids)
      }
    } catch {
      // Uma categoria com falha não deve impedir o catálogo inteiro.
    }
  }

  return {
    categories,
    channels: channels.map((channel) => ({
      ...channel,
      categoryIds: memberships.get(channel._id) ?? []
    }))
  }
}

async function loadCatalog(): Promise<VeloCatalog> {
  if (catalogCache) return catalogCache
  if (catalogPromise) return catalogPromise

  const pending = fetchCatalog()
    .then((catalog) => {
      catalogCache = catalog
      return catalog
    })
    .catch((error: unknown) => {
      if (catalogPromise === pending) catalogPromise = null
      throw error
    })
  catalogPromise = pending
  return pending
}

export async function loginVeloPlay(): Promise<AuthInfo> {
  await ensureToken()

  const now = Math.floor(Date.now() / 1000)
  const userInfo: XtreamUserInfo = {
    username: 'VeloTv',
    auth: 1,
    status: 'active',
    exp_date: null,
    is_trial: '0',
    active_cons: '0',
    created_at: '',
    max_connections: '',
    allowed_output_formats: ['m3u8']
  }
  const serverInfo: XtreamServerInfo = {
    url: new URL(HOST).hostname,
    port: '443',
    https_port: '443',
    server_protocol: 'https',
    rtmp_port: '',
    timezone: 'America/Sao_Paulo',
    timestamp_now: now,
    time_now: new Date(now * 1000).toISOString().slice(0, 19).replace('T', ' ')
  }

  return {
    source: 'veloplay',
    server: 'VeloTv',
    username: 'VeloTv',
    userInfo,
    serverInfo
  }
}

export async function getVeloPlayLiveCategories(): Promise<Category[]> {
  const catalog = await loadCatalog()
  const categories: Category[] = catalog.categories.map((category) => ({
    category_id: category.id,
    category_name: category.display_name,
    parent_id: 0
  }))

  if (catalog.channels.some((channel) => channel.categoryIds.length === 0)) {
    categories.push({
      category_id: UNCATEGORIZED_ID,
      category_name: 'Outros',
      parent_id: 0
    })
  }
  return categories
}

export async function getVeloPlayLiveStreams(): Promise<LiveStream[]> {
  const catalog = await loadCatalog()
  const knownCategories = new Set(catalog.categories.map((category) => category.id))

  return catalog.channels.map((channel, index) => {
    const categoryIds = channel.categoryIds.filter((id) => knownCategories.has(id))
    if (categoryIds.length === 0) categoryIds.push(UNCATEGORIZED_ID)

    return {
      num: index + 1,
      name: channel.display_name?.trim() || channel._id,
      stream_type: 'live',
      stream_id: channel._id,
      stream_icon: channel.logo || channel.poster || '',
      epg_channel_id: channel._id,
      added: '',
      category_id: categoryIds[0],
      category_ids: categoryIds,
      custom_sid: '',
      tv_archive: 0,
      direct_source: pickStreamUrl(channel.streams),
      tv_archive_duration: 0
    }
  })
}

export async function getVeloPlayLiveUrl(streamId: number | string): Promise<string> {
  const catalog = await loadCatalog()
  const channel = catalog.channels.find((item) => String(item._id) === String(streamId))
  const url = pickStreamUrl(channel?.streams)
  if (!url) throw new Error('Canal do VeloTv não encontrado ou sem stream disponível.')
  return url
}

function str(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback
  if (typeof value === 'string') return value
  return String(value)
}

function splitSeasonTitle(title: string, status?: string): { base: string; seasonNumber: number } {
  const clean = title.trim()
  const match = clean.match(/^(.*?)(?:\s*[-–—]\s*)?(?:Temp(?:orada)?\.?\s*(\d+))\s*$/iu)
  if (match && match[1].trim()) {
    return { base: match[1].trim(), seasonNumber: Number(match[2]) || 1 }
  }
  const statusMatch = (status ?? '').match(/^S(\d+)-/i)
  return {
    base: clean || 'Série',
    seasonNumber: statusMatch ? Number(statusMatch[1]) || 1 : 1
  }
}

function hashSeriesId(name: string): number {
  let hash = 2166136261
  const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  for (const char of normalized) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) || 1
}

function posterOf(asset: VeloVodAsset): string {
  return asset.posters?.[0] ?? ''
}

function pickPlayUrl(plays: VeloPlaySource[] | undefined): string {
  const valid = (plays ?? []).filter(
    (play): play is VeloPlaySource & { url: string } => isHttpsUrl(play.url)
  )
  for (const quality of QUALITY_PREFERENCE) {
    const match = valid.find((play) => (play.resolution ?? '').toLowerCase() === quality)
    if (match) return match.url
  }
  return valid[0]?.url ?? ''
}

function imageByType(asset: VeloVodDetail | null, type: string): string {
  const found = (asset?.images ?? []).find((image) => image.type === type)
  const url = found?.url
  return isHttpsUrl(url) ? url : ''
}

function peopleNames(people: VeloVodPerson[] | undefined): string {
  return (people ?? [])
    .map((person) => str(person.name).trim())
    .filter(Boolean)
    .join(', ')
}

function tagNames(tags: unknown): string {
  if (!Array.isArray(tags)) return str(tags)
  return tags
    .map((tag) => str(tag).trim())
    .filter(Boolean)
    .join(', ')
}

function mapVodDetails(asset: VeloVodDetail, fallbackId: string): VodDetails {
  const icon = imageByType(asset, 'icon')
  const poster = imageByType(asset, 'poster') || icon
  const stages = (asset.images ?? [])
    .filter((image) => image.type === 'stage' && isHttpsUrl(image.url))
    .map((image) => image.url as string)

  return {
    stream_id: asset._id ?? fallbackId,
    name: str(asset.title),
    container_extension: 'm3u8',
    movie_image: icon,
    cover_big: poster,
    plot: str(asset.description),
    genre: tagNames(asset.tags),
    duration: '',
    rating: str(asset.score),
    release_date: str(asset.release_at),
    cast: peopleNames(asset.actors),
    director: peopleNames(asset.directors),
    backdrop_path: stages
  }
}

function normalizeLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

function toCategory(category: VeloCategory): Category {
  return {
    category_id: category.id,
    category_name: category.display_name,
    parent_id: 0
  }
}

function normalizeVodCategories(raw: VeloRawCategory[] | undefined): VeloCategory[] {
  const categories: VeloCategory[] = []
  for (const category of raw ?? []) {
    const id = category._id ?? category.id
    if (!id) continue
    categories.push({ id, display_name: str(category.display_name) })
  }
  return categories
}

async function fetchCategoryChildren(parentId: string): Promise<VeloCategory[]> {
  const data = await getWithAuth<{ categories?: VeloRawCategory[] }>(
    `/velo/mob/mar/v1/categories?pid=${encodeURIComponent(parentId)}`
  )
  return normalizeVodCategories(data.categories)
}

async function fetchVodCatalog(): Promise<VeloVodCatalog> {
  const topResponse = await getWithAuth<{ categories?: VeloRawCategory[] }>(
    '/velo/mob/mar/v1/categories'
  )
  const top = normalizeVodCategories(topResponse.categories)
  const moviesRoot = top.find((category) => normalizeLabel(category.display_name) === 'filmes')
  const seriesRoot = top.find((category) => normalizeLabel(category.display_name) === 'series')
  if (!moviesRoot || !seriesRoot) {
    throw new Error('Categorias de filmes e séries do VeloTv não encontradas.')
  }

  const [movieChildren, seriesChildren] = await Promise.all([
    fetchCategoryChildren(moviesRoot.id),
    fetchCategoryChildren(seriesRoot.id)
  ])
  const movieCategoryDefs = movieChildren.filter(
    (category) => normalizeLabel(category.display_name) !== 'todos'
  )
  const seriesCategoryDefs = seriesChildren.filter(
    (category) => normalizeLabel(category.display_name) !== 'todos'
  )

  const fetchCategoryAssets = async (categoryId: string): Promise<VeloVodAsset[]> => {
    try {
      const response = await getWithAuth<VeloVodPage>(
        `/velo/mob/mar/v1/assets?id=${encodeURIComponent(categoryId)}&page=1&page_size=${VOD_ITEMS_PER_CATEGORY}`
      )
      return response.assets ?? []
    } catch {
      return []
    }
  }

  const [movieLists, seriesLists] = await Promise.all([
    Promise.all(
      movieCategoryDefs.map(async (category) => ({
        category,
        assets: await fetchCategoryAssets(category.id)
      }))
    ),
    Promise.all(
      seriesCategoryDefs.map(async (category) => ({
        category,
        assets: await fetchCategoryAssets(category.id)
      }))
    )
  ])

  const movieMap = new Map<string, { asset: VeloVodAsset; categoryIds: string[] }>()
  for (const { category, assets } of movieLists) {
    for (const asset of assets) {
      if (!asset?._id || asset._type !== 'MOVIE') continue
      let entry = movieMap.get(asset._id)
      if (!entry) {
        entry = { asset, categoryIds: [] }
        movieMap.set(asset._id, entry)
      }
      if (!entry.categoryIds.includes(category.id)) entry.categoryIds.push(category.id)
    }
  }

  const seasonMap = new Map<string, { asset: VeloVodAsset; categoryIds: string[] }>()
  for (const { category, assets } of seriesLists) {
    for (const asset of assets) {
      if (!asset?._id || (asset._type !== 'SEASON' && asset._type !== 'SERIES')) continue
      let entry = seasonMap.get(asset._id)
      if (!entry) {
        entry = { asset, categoryIds: [] }
        seasonMap.set(asset._id, entry)
      }
      if (!entry.categoryIds.includes(category.id)) entry.categoryIds.push(category.id)
    }
  }

  const groups = new Map<string, VeloVodSeriesGroup>()
  for (const { asset, categoryIds } of seasonMap.values()) {
    const title = str(asset.title).trim()
    if (!title) continue
    const { base, seasonNumber } = splitSeasonTitle(title, asset.series_status)
    const key = base.toLocaleLowerCase('pt-BR')
    let group = groups.get(key)
    if (!group) {
      group = { seriesId: 0, name: base, rating: 0, seasons: [], categoryIds: [] }
      groups.set(key, group)
    }
    for (const categoryId of categoryIds) {
      if (!group.categoryIds.includes(categoryId)) group.categoryIds.push(categoryId)
    }
    const rating = Number(asset.score) || 0
    if (rating > group.rating) group.rating = rating
    if (!group.seasons.some((season) => season.seasonNumber === seasonNumber)) {
      group.seasons.push({
        id: asset._id,
        seasonNumber,
        title,
        poster: posterOf(asset),
        rating
      })
    }
  }

  const usedIds = new Set<number>()
  const series: VeloVodSeriesGroup[] = []
  for (const group of groups.values()) {
    group.seasons.sort((a, b) => a.seasonNumber - b.seasonNumber)
    let seriesId = hashSeriesId(group.name)
    while (usedIds.has(seriesId)) seriesId = (seriesId + 1) >>> 0 || 1
    usedIds.add(seriesId)
    group.seriesId = seriesId
    series.push(group)
  }

  return {
    vodCategories: movieCategoryDefs.map(toCategory),
    seriesCategories: seriesCategoryDefs.map(toCategory),
    movies: [...movieMap.values()].map(({ asset, categoryIds }) => ({ ...asset, categoryIds })),
    series,
    bySeriesId: new Map(series.map((group) => [group.seriesId, group]))
  }
}

async function loadVodCatalog(): Promise<VeloVodCatalog> {
  if (vodCatalogCache) return vodCatalogCache
  if (vodCatalogPromise) return vodCatalogPromise

  const pending = fetchVodCatalog()
    .then((catalog) => {
      vodCatalogCache = catalog
      return catalog
    })
    .catch((error: unknown) => {
      if (vodCatalogPromise === pending) vodCatalogPromise = null
      throw error
    })
  vodCatalogPromise = pending
  return pending
}

export async function getVeloPlayVodCategories(): Promise<Category[]> {
  return (await loadVodCatalog()).vodCategories
}

export async function getVeloPlaySeriesCategories(): Promise<Category[]> {
  return (await loadVodCatalog()).seriesCategories
}

export async function getVeloPlayVodStreams(): Promise<VodStream[]> {
  const catalog = await loadVodCatalog()
  return catalog.movies.map((asset, index) => ({
    num: index + 1,
    name: str(asset.title).trim() || asset._id,
    stream_id: asset._id,
    stream_icon: posterOf(asset),
    rating: str(asset.score),
    rating_5based: (Number(asset.score) || 0) / 2,
    added: '',
    category_id: asset.categoryIds[0] ?? '',
    category_ids: asset.categoryIds,
    container_extension: 'm3u8',
    direct_source: ''
  }))
}

export async function getVeloPlaySeriesList(): Promise<SeriesItem[]> {
  const catalog = await loadVodCatalog()
  return catalog.series.map((group, index) => ({
    num: index + 1,
    name: group.name,
    series_id: group.seriesId,
    cover: group.seasons[0]?.poster ?? '',
    plot: '',
    cast: '',
    director: '',
    genre: '',
    release_date: '',
    rating: group.rating > 0 ? String(group.rating) : '',
    rating_5based: group.rating / 2,
    backdrop_path: [],
    youtube_trailer: '',
    episode_run_time: '',
    category_id: group.categoryIds[0] ?? '',
    category_ids: group.categoryIds
  }))
}

export async function getVeloPlayVodDetails(vodId: number | string): Promise<VodDetails> {
  const id = String(vodId)
  if (!id) throw new Error('Filme do VeloTv não informado.')
  const data = await getWithAuth<{ asset?: VeloVodDetail }>(
    `/velo/mob/mar/v1/asset/${encodeURIComponent(id)}/detail`
  )
  if (!data.asset) throw new Error('Filme do VeloTv não encontrado.')
  return mapVodDetails(data.asset, id)
}

async function fetchSeriesDetails(seriesId: number): Promise<SeriesDetails> {
  const catalog = await loadVodCatalog()
  const group = catalog.bySeriesId.get(seriesId)
  if (!group) throw new Error('Série do VeloTv não encontrada.')

  const seasonDetails = await Promise.all(
    group.seasons.map(async (season) => {
      try {
        const data = await getWithAuth<{ asset?: VeloVodDetail }>(
          `/velo/mob/mar/v1/asset/${encodeURIComponent(season.id)}/detail`
        )
        return { season, asset: data.asset }
      } catch {
        return { season, asset: undefined }
      }
    })
  )

  const primary = seasonDetails.find((item) => item.asset)?.asset
  const seasons: SeriesSeason[] = seasonDetails.map(({ season, asset }) => ({
    season_number: season.seasonNumber,
    name: `Temporada ${season.seasonNumber}`,
    cover: season.poster,
    episode_count:
      (asset?.children?.items ?? []).length || Number(asset?.children?.total ?? 0)
  }))

  const episodes: SeriesEpisode[] = []
  for (const { season, asset } of seasonDetails) {
    ;(asset?.children?.items ?? []).forEach((child, index) => {
      if (!child._id) return
      const episodeNumber = Number(child.seq ?? index + 1) || index + 1
      episodes.push({
        id: child._id,
        episode_num: episodeNumber,
        season: season.seasonNumber,
        title: str(child.title).trim() || `Episódio ${episodeNumber}`,
        container_extension: 'm3u8',
        plot: '',
        image: '',
        duration: ''
      })
    })
  }
  episodes.sort((a, b) => a.season - b.season || a.episode_num - b.episode_num)

  return {
    name: group.name,
    cover: imageByType(primary ?? null, 'poster') || group.seasons[0]?.poster || '',
    plot: str(primary?.description),
    cast: peopleNames(primary?.actors),
    director: peopleNames(primary?.directors),
    genre: tagNames(primary?.tags),
    release_date: str(primary?.release_at),
    rating: str(primary?.score ?? (group.rating > 0 ? group.rating : '')),
    seasons,
    episodes
  }
}

export async function getVeloPlaySeriesDetails(seriesId: number): Promise<SeriesDetails> {
  const cached = seriesDetailsCache.get(seriesId)
  if (cached) return cached

  const pending = fetchSeriesDetails(seriesId).catch((error: unknown) => {
    seriesDetailsCache.delete(seriesId)
    throw error
  })
  seriesDetailsCache.set(seriesId, pending)
  return pending
}

async function fetchPlayUrl(assetId: string): Promise<string> {
  if (!assetId) throw new Error('Conteúdo do VeloTv não informado.')
  const data = await getWithAuth<{ info?: { play?: VeloPlaySource[] } }>(
    `/velo/mob/mar/v1/asset/${encodeURIComponent(assetId)}/playinfo`
  )
  const url = pickPlayUrl(data.info?.play)
  if (!url) throw new Error('Conteúdo do VeloTv sem stream disponível.')
  return url
}

export async function getVeloPlayVodUrl(vodId: number | string): Promise<string> {
  return fetchPlayUrl(String(vodId))
}

export async function getVeloPlaySeriesEpisodeUrl(
  episodeId: string | number
): Promise<string> {
  return fetchPlayUrl(String(episodeId))
}

export function refreshVeloPlayLiveCatalog(): void {
  catalogCache = null
  catalogPromise = null
}

export function refreshVeloPlayLibraryCatalog(): void {
  vodCatalogCache = null
  vodCatalogPromise = null
  seriesDetailsCache.clear()
}

export function refreshVeloPlayCatalog(): void {
  refreshVeloPlayLiveCatalog()
  refreshVeloPlayLibraryCatalog()
}

export function clearVeloPlaySession(): void {
  tokenPromise = null
  refreshVeloPlayCatalog()
}
