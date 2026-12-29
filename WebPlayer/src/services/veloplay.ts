import type {
  AuthInfo,
  Category,
  LiveStream,
  Result,
  SeriesDetails,
  SeriesItem,
  VodDetails,
  VodStream,
  XtreamServerInfo,
  XtreamUserInfo
} from '@shared/types'
import { callVeloPlay, callVeloPlayAction, proxiedUrl } from './api'
import { setSavedSource } from './source'

export interface VeloPlayCatalog {
  categories: Category[]
  streams: LiveStream[]
}

export interface VeloPlayVodCatalog {
  vodCategories: Category[]
  vodStreams: VodStream[]
  seriesCategories: Category[]
  series: SeriesItem[]
}

let catalogPromise: Promise<VeloPlayCatalog> | null = null
let catalogCache: VeloPlayCatalog | null = null
let vodPromise: Promise<VeloPlayVodCatalog> | null = null
let vodCache: VeloPlayVodCatalog | null = null

async function wrap<T>(operation: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await operation() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function loadCatalog(force = false): Promise<VeloPlayCatalog> {
  if (force) {
    catalogPromise = null
    catalogCache = null
  }
  if (catalogCache) return catalogCache
  if (catalogPromise) return catalogPromise

  const pending = callVeloPlay(force)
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

async function loadVodCatalog(force = false): Promise<VeloPlayVodCatalog> {
  if (force) {
    vodPromise = null
    vodCache = null
  }
  if (vodCache) return vodCache
  if (vodPromise) return vodPromise

  const pending = callVeloPlayAction<Partial<VeloPlayVodCatalog>>('vod', { refresh: force })
    .then((data) => {
      const catalog: VeloPlayVodCatalog = {
        vodCategories: Array.isArray(data.vodCategories) ? data.vodCategories : [],
        vodStreams: Array.isArray(data.vodStreams) ? data.vodStreams : [],
        seriesCategories: Array.isArray(data.seriesCategories) ? data.seriesCategories : [],
        series: Array.isArray(data.series) ? data.series : []
      }
      vodCache = catalog
      return catalog
    })
    .catch((error: unknown) => {
      if (vodPromise === pending) vodPromise = null
      throw error
    })
  vodPromise = pending
  return pending
}

function buildAuthInfo(): AuthInfo {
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
    url: 'fastcdn.bond',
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

export const veloPlay = {
  login: () =>
    wrap(async () => {
      setSavedSource('veloplay')
      return buildAuthInfo()
    }),

  restore: () =>
    wrap(async () => buildAuthInfo()),

  categories: () => wrap(async () => (await loadCatalog()).categories),
  streams: () => wrap(async () => (await loadCatalog()).streams),

  vodCategories: () => wrap(async () => (await loadVodCatalog()).vodCategories),
  vodStreams: () => wrap(async () => (await loadVodCatalog()).vodStreams),
  seriesCategories: () => wrap(async () => (await loadVodCatalog()).seriesCategories),
  seriesList: () => wrap(async () => (await loadVodCatalog()).series),

  refreshLive: () =>
    wrap(async () => {
      await loadCatalog(true)
      return null
    }),

  refreshLibrary: () =>
    wrap(async () => {
      await loadVodCatalog(true)
      return null
    }),

  liveUrl: (streamId: number | string) =>
    wrap(async () => {
      const catalog = await loadCatalog()
      const stream = catalog.streams.find((item) => String(item.stream_id) === String(streamId))
      if (!stream?.direct_source) {
        throw new Error('Canal do VeloTv não encontrado ou sem stream disponível.')
      }
      return stream.direct_source
    }),

  vodInfo: (vodId: number | string) =>
    wrap(async () => callVeloPlayAction<VodDetails>('vod_info', { id: String(vodId) })),

  vodUrl: (streamId: number | string) =>
    wrap(async () => {
      const data = await callVeloPlayAction<{ url?: string }>('vod_url', {
        id: String(streamId)
      })
      if (!data?.url) throw new Error('Filme do VeloTv sem stream disponível.')
      return proxiedUrl(data.url)
    }),

  seriesInfo: (seriesId: number) =>
    wrap(async () => callVeloPlayAction<SeriesDetails>('series_info', { id: seriesId })),

  seriesUrl: (episodeId: string | number) =>
    wrap(async () => {
      const data = await callVeloPlayAction<{ url?: string }>('series_url', {
        id: String(episodeId)
      })
      if (!data?.url) throw new Error('Episódio do VeloTv sem stream disponível.')
      return proxiedUrl(data.url)
    }),

  clear: (): void => {
    catalogPromise = null
    catalogCache = null
    vodPromise = null
    vodCache = null
  }
}
