import type { LoginInput } from '@shared/ipc'
import type { StreamExtension } from '@shared/types'

export const xtream = {
  login: (input: LoginInput) => window.api.login(input),
  veloplayLogin: () => window.api.veloplayLogin(),
  restore: () => window.api.restore(),
  savedCredentials: () => window.api.savedCredentials(),
  logout: () => window.api.logout(),

  liveCategories: () => window.api.liveCategories(),
  liveStreams: (categoryId?: string) => window.api.liveStreams(categoryId),
  shortEpg: (streamId: number | string, limit?: number) => window.api.shortEpg(streamId, limit),
  liveUrl: (streamId: number | string, extension?: StreamExtension, directSource?: string) =>
    window.api.streamUrl(streamId, extension, directSource),

  vodCategories: () => window.api.vodCategories(),
  vodStreams: (categoryId?: string) => window.api.vodStreams(categoryId),
  vodInfo: (vodId: number | string) => window.api.vodInfo(vodId),
  vodUrl: (streamId: number | string, extension: string) => window.api.vodUrl(streamId, extension),

  seriesCategories: () => window.api.seriesCategories(),
  seriesList: (categoryId?: string) => window.api.seriesList(categoryId),
  seriesInfo: (seriesId: number) => window.api.seriesInfo(seriesId),
  seriesUrl: (episodeId: string | number, extension: string) =>
    window.api.seriesUrl(episodeId, extension),

  refreshCatalog: (scope?: 'live' | 'library') => window.api.refreshCatalog(scope),

  settings: () => window.api.settings(),
  setExternalPlayer: (path: string) => window.api.setExternalPlayer(path),
  chooseExternalPlayer: () => window.api.chooseExternalPlayer(),
  openExternal: (url: string) => window.api.openExternal(url)
}
