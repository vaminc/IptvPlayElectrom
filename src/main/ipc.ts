import { BrowserWindow, dialog, ipcMain } from 'electron'
import { isAbsolute } from 'node:path'
import { IPC, type LoginInput } from '@shared/ipc'
import type {
  AppSettings,
  AuthInfo,
  ChannelSource,
  Result,
  StreamExtension,
  XtreamCredentials
} from '@shared/types'
import {
  clearCredentials,
  getExternalPlayer,
  loadCredentials,
  loadSavedSource,
  saveCredentials,
  saveExternalPlayer,
  saveSource
} from './store'
import {
  buildLiveUrl,
  buildSeriesUrl,
  buildVodUrl,
  getLiveCategories,
  getLiveStreams,
  getSeriesCategories,
  getSeriesDetails,
  getSeriesList,
  getShortEpg,
  getVodCategories,
  getVodDetails,
  getVodStreams,
  login
} from './xtream'
import { openInExternalPlayer } from './external-player'
import { allowMediaHost, clearMediaHosts } from './media-hosts'
import {
  clearVeloPlaySession,
  getVeloPlayLiveCategories,
  getVeloPlayLiveStreams,
  getVeloPlayLiveUrl,
  getVeloPlaySeriesCategories,
  getVeloPlaySeriesDetails,
  getVeloPlaySeriesEpisodeUrl,
  getVeloPlaySeriesList,
  getVeloPlayVodCategories,
  getVeloPlayVodDetails,
  getVeloPlayVodStreams,
  getVeloPlayVodUrl,
  loginVeloPlay,
  refreshVeloPlayLibraryCatalog,
  refreshVeloPlayLiveCatalog
} from './veloplay'

let activeCredentials: XtreamCredentials | null = null
let activeSource: ChannelSource | null = null

async function wrap<T>(operation: () => Promise<T> | T): Promise<Result<T>> {
  try {
    return { ok: true, data: await operation() }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, error: message }
  }
}

function requireSource(): ChannelSource {
  if (!activeSource) throw new Error('Sessão expirada. Faça login novamente.')
  return activeSource
}

function requireCredentials(): XtreamCredentials {
  if (!activeSource) throw new Error('Sessão expirada. Faça login novamente.')
  if (activeSource !== 'xtream' || !activeCredentials) {
    throw new Error('Este recurso está disponível apenas no modo Xtream Codes.')
  }
  return activeCredentials
}

function toAuthInfo(
  credentials: XtreamCredentials,
  info: AuthInfo
): AuthInfo {
  return {
    source: 'xtream',
    server: credentials.server,
    username: credentials.username,
    userInfo: info.userInfo,
    serverInfo: info.serverInfo
  }
}

async function performLogin(input: LoginInput): Promise<AuthInfo> {
  const result = await login(input.server, input.username, input.password)
  activeCredentials = result.credentials
  activeSource = 'xtream'
  clearVeloPlaySession()
  allowMediaHost(result.credentials.server)

  if (input.remember === false) {
    await clearCredentials()
  } else {
    await saveCredentials(result.credentials)
  }

  return toAuthInfo(result.credentials, result)
}

async function performVeloPlayLogin(): Promise<AuthInfo> {
  const info = await loginVeloPlay()
  activeCredentials = null
  activeSource = 'veloplay'
  clearMediaHosts()
  await saveSource('veloplay')
  return info
}

/** Toda URL de mídia entregue ao renderer passa a ter CORS liberado. */
function registerMediaUrl(url: string, ...extra: Array<string | null | undefined>): string {
  allowMediaHost(url)
  for (const value of extra) allowMediaHost(value)
  return url
}

async function readSettings(): Promise<AppSettings> {
  return { externalPlayer: await getExternalPlayer() }
}

export function registerIpcHandlers(): void {
  ipcMain.on(IPC.windowMinimize, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  ipcMain.on(IPC.windowToggleMaximize, (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  })

  ipcMain.on(IPC.windowClose, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  ipcMain.handle(IPC.windowIsMaximized, (event) => {
    return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false
  })

  ipcMain.handle(IPC.login, (_event, input: LoginInput) => wrap(() => performLogin(input)))

  ipcMain.handle(IPC.veloplayLogin, () => wrap(performVeloPlayLogin))

  ipcMain.handle(IPC.restore, () =>
    wrap(async () => {
      const source = await loadSavedSource()
      if (source === 'veloplay') return performVeloPlayLogin()

      const saved = await loadCredentials()
      if (!saved) return null
      return performLogin({
        server: saved.server,
        username: saved.username,
        password: saved.password,
        remember: true
      })
    })
  )

  ipcMain.handle(IPC.savedCredentials, () =>
    wrap(async () => loadCredentials())
  )

  ipcMain.handle(IPC.logout, () =>
    wrap(async () => {
      activeCredentials = null
      activeSource = null
      clearMediaHosts()
      clearVeloPlaySession()
      return null
    })
  )

  ipcMain.handle(IPC.liveCategories, () =>
    wrap(async () => {
      if (requireSource() === 'veloplay') return getVeloPlayLiveCategories()
      return getLiveCategories(requireCredentials())
    })
  )

  ipcMain.handle(IPC.liveStreams, (_event, categoryId?: string) =>
    wrap(async () => {
      if (requireSource() === 'veloplay') return getVeloPlayLiveStreams()
      return getLiveStreams(requireCredentials(), categoryId || undefined)
    })
  )

  ipcMain.handle(IPC.shortEpg, (_event, streamId: number | string, limit?: number) =>
    wrap(async () => {
      if (requireSource() === 'veloplay') return []
      return getShortEpg(requireCredentials(), Number(streamId), limit ?? 12)
    })
  )

  ipcMain.handle(
    IPC.streamUrl,
    (_event, streamId: number | string, extension: StreamExtension = 'm3u8', directSource?: string) =>
      wrap(async () => {
        if (requireSource() === 'veloplay') {
          return registerMediaUrl(await getVeloPlayLiveUrl(streamId))
        }
        return registerMediaUrl(
          buildLiveUrl(requireCredentials(), Number(streamId), extension, directSource),
          directSource
        )
      })
  )

  ipcMain.handle(IPC.vodCategories, () =>
    wrap(async () => {
      if (requireSource() === 'veloplay') return getVeloPlayVodCategories()
      return getVodCategories(requireCredentials())
    })
  )

  ipcMain.handle(IPC.vodStreams, (_event, categoryId?: string) =>
    wrap(async () => {
      if (requireSource() === 'veloplay') return getVeloPlayVodStreams()
      return getVodStreams(requireCredentials(), categoryId || undefined)
    })
  )

  ipcMain.handle(IPC.vodInfo, (_event, vodId: number | string) =>
    wrap(async () => {
      if (requireSource() === 'veloplay') return getVeloPlayVodDetails(vodId)
      return getVodDetails(requireCredentials(), Number(vodId))
    })
  )

  ipcMain.handle(IPC.vodUrl, (_event, streamId: number | string, extension: string) =>
    wrap(async () => {
      if (requireSource() === 'veloplay') {
        return registerMediaUrl(await getVeloPlayVodUrl(streamId))
      }
      return registerMediaUrl(buildVodUrl(requireCredentials(), Number(streamId), extension))
    })
  )

  ipcMain.handle(IPC.seriesCategories, () =>
    wrap(async () => {
      if (requireSource() === 'veloplay') return getVeloPlaySeriesCategories()
      return getSeriesCategories(requireCredentials())
    })
  )

  ipcMain.handle(IPC.seriesList, (_event, categoryId?: string) =>
    wrap(async () => {
      if (requireSource() === 'veloplay') return getVeloPlaySeriesList()
      return getSeriesList(requireCredentials(), categoryId || undefined)
    })
  )

  ipcMain.handle(IPC.seriesInfo, (_event, seriesId: number) =>
    wrap(async () => {
      if (requireSource() === 'veloplay') return getVeloPlaySeriesDetails(seriesId)
      return getSeriesDetails(requireCredentials(), seriesId)
    })
  )

  ipcMain.handle(IPC.seriesUrl, (_event, episodeId: string | number, extension: string) =>
    wrap(async () => {
      if (requireSource() === 'veloplay') {
        return registerMediaUrl(await getVeloPlaySeriesEpisodeUrl(episodeId))
      }
      return registerMediaUrl(buildSeriesUrl(requireCredentials(), episodeId, extension))
    })
  )

  ipcMain.handle(IPC.refreshCatalog, (_event, scope: 'live' | 'library' = 'live') =>
    wrap(async () => {
      if (requireSource() === 'veloplay') {
        if (scope === 'library') refreshVeloPlayLibraryCatalog()
        else refreshVeloPlayLiveCatalog()
      }
      return null
    })
  )

  ipcMain.handle(IPC.settings, () => wrap(readSettings))

  ipcMain.handle(IPC.setExternalPlayer, (_event, path: string) =>
    wrap(async () => {
      const trimmed = path.trim()
      if (trimmed && !isAbsolute(trimmed)) {
        throw new Error('Informe o caminho completo do executável do player externo.')
      }
      await saveExternalPlayer(trimmed)
      return readSettings()
    })
  )

  ipcMain.handle(IPC.chooseExternalPlayer, () =>
    wrap(async () => {
      const current = await getExternalPlayer()
      const result = await dialog.showOpenDialog({
        title: 'Selecionar player externo (mpv/vlc)',
        defaultPath: current ?? undefined,
        properties: ['openFile'],
        filters:
          process.platform === 'win32'
            ? [{ name: 'Executáveis', extensions: ['exe'] }]
            : [{ name: 'Todos os arquivos', extensions: ['*'] }]
      })

      if (!result.canceled && result.filePaths[0]) {
        await saveExternalPlayer(result.filePaths[0])
      }

      return readSettings()
    })
  )

  ipcMain.handle(IPC.openExternal, (_event, url: string) =>
    wrap(async () => {
      const player = await getExternalPlayer()
      allowMediaHost(url)
      openInExternalPlayer(url, player)
      return null
    })
  )
}
