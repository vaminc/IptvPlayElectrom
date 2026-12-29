import type {
  AppSettings,
  AuthInfo,
  Category,
  EpgListing,
  LiveStream,
  Result,
  SeriesDetails,
  SeriesItem,
  StreamExtension,
  VodDetails,
  VodStream,
  XtreamCredentials
} from './types'

export interface LoginInput {
  server: string
  username: string
  password: string
  remember: boolean
}

export interface WindowControlsApi {
  minimize(): void
  toggleMaximize(): void
  close(): void
  isMaximized(): Promise<boolean>
  onMaximizedChange(listener: (maximized: boolean) => void): () => void
}

export interface IpcApi {
  windowControls: WindowControlsApi

  login(input: LoginInput): Promise<Result<AuthInfo>>
  veloplayLogin(): Promise<Result<AuthInfo>>
  restore(): Promise<Result<AuthInfo | null>>
  savedCredentials(): Promise<Result<XtreamCredentials | null>>
  logout(): Promise<Result<null>>

  liveCategories(): Promise<Result<Category[]>>
  liveStreams(categoryId?: string): Promise<Result<LiveStream[]>>
  shortEpg(streamId: number | string, limit?: number): Promise<Result<EpgListing[]>>
  streamUrl(
    streamId: number | string,
    extension?: StreamExtension,
    directSource?: string
  ): Promise<Result<string>>

  vodCategories(): Promise<Result<Category[]>>
  vodStreams(categoryId?: string): Promise<Result<VodStream[]>>
  vodInfo(vodId: number | string): Promise<Result<VodDetails>>
  vodUrl(streamId: number | string, extension: string): Promise<Result<string>>

  seriesCategories(): Promise<Result<Category[]>>
  seriesList(categoryId?: string): Promise<Result<SeriesItem[]>>
  seriesInfo(seriesId: number): Promise<Result<SeriesDetails>>
  seriesUrl(episodeId: string | number, extension: string): Promise<Result<string>>

  refreshCatalog(scope?: 'live' | 'library'): Promise<Result<null>>

  settings(): Promise<Result<AppSettings>>
  setExternalPlayer(path: string): Promise<Result<AppSettings>>
  chooseExternalPlayer(): Promise<Result<AppSettings>>
  openExternal(url: string): Promise<Result<null>>
}

export const IPC = {
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',
  windowMaximizedChanged: 'window:maximized-changed',
  login: 'xtream:login',
  veloplayLogin: 'veloplay:login',
  restore: 'xtream:restore',
  savedCredentials: 'xtream:saved-credentials',
  logout: 'xtream:logout',
  liveCategories: 'xtream:live-categories',
  liveStreams: 'xtream:live-streams',
  shortEpg: 'xtream:short-epg',
  streamUrl: 'xtream:stream-url',
  vodCategories: 'xtream:vod-categories',
  vodStreams: 'xtream:vod-streams',
  vodInfo: 'xtream:vod-info',
  vodUrl: 'xtream:vod-url',
  seriesCategories: 'xtream:series-categories',
  seriesList: 'xtream:series-list',
  seriesInfo: 'xtream:series-info',
  seriesUrl: 'xtream:series-url',
  settings: 'settings:get',
  setExternalPlayer: 'settings:set-external-player',
  chooseExternalPlayer: 'settings:choose-external-player',
  openExternal: 'player:open-external',
  refreshCatalog: 'content:refresh-catalog'
} as const
