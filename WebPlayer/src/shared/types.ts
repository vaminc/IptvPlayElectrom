export interface XtreamCredentials {
  server: string
  username: string
  password: string
}

export interface XtreamUserInfo {
  username: string
  auth: number
  status: string
  exp_date: string | null
  is_trial: string
  active_cons: string
  created_at: string
  max_connections: string
  allowed_output_formats: string[]
}

export interface XtreamServerInfo {
  url: string
  port: string
  https_port: string
  server_protocol: string
  rtmp_port: string
  timezone: string
  timestamp_now: number
  time_now: string
}

export type ChannelSource = 'xtream' | 'veloplay'

export interface AuthInfo {
  source: ChannelSource
  server: string
  username: string
  userInfo: XtreamUserInfo
  serverInfo: XtreamServerInfo | null
}

export interface Category {
  category_id: string
  category_name: string
  parent_id: number
}

export interface LiveStream {
  num: number
  name: string
  stream_type: string
  stream_id: number | string
  stream_icon: string
  epg_channel_id: string | null
  added: string
  category_id: string
  /** Categorias adicionais (usado por fontes com canais em mais de uma categoria). */
  category_ids?: string[]
  custom_sid: string
  tv_archive: number
  direct_source: string
  tv_archive_duration: number
}

export interface EpgListing {
  id: string
  epg_id: string
  title: string
  lang: string
  start: string
  end: string
  description: string
  channel_id: string
  start_timestamp: string
  stop_timestamp: string
}

export interface VodStream {
  num: number
  name: string
  stream_id: number | string
  stream_icon: string
  rating: string
  rating_5based: number
  added: string
  category_id: string
  /** Categorias adicionais (fontes com múltiplas categorias por item). */
  category_ids?: string[]
  container_extension: string
  direct_source: string
}

export interface VodDetails {
  stream_id: number | string
  name: string
  container_extension: string
  movie_image: string
  cover_big: string
  plot: string
  genre: string
  duration: string
  rating: string
  release_date: string
  cast: string
  director: string
  backdrop_path: string[]
}

export interface SeriesItem {
  num: number
  name: string
  series_id: number
  cover: string
  plot: string
  cast: string
  director: string
  genre: string
  release_date: string
  rating: string
  rating_5based: number
  backdrop_path: string[]
  youtube_trailer: string
  episode_run_time: string
  category_id: string
  /** Categorias adicionais (fontes com múltiplas categorias por item). */
  category_ids?: string[]
}

export interface SeriesSeason {
  season_number: number
  name: string
  cover: string
  episode_count: number
}

export interface SeriesEpisode {
  id: string | number
  episode_num: number
  season: number
  title: string
  container_extension: string
  plot: string
  image: string
  duration: string
}

export interface SeriesDetails {
  name: string
  cover: string
  plot: string
  cast: string
  director: string
  genre: string
  release_date: string
  rating: string
  seasons: SeriesSeason[]
  episodes: SeriesEpisode[]
}

export type StreamExtension = 'm3u8' | 'ts'

export interface LoginInput {
  server: string
  username: string
  password: string
  remember: boolean
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string }
