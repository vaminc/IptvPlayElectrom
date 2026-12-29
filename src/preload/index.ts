import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type IpcApi, type LoginInput } from '@shared/ipc'
import type { StreamExtension } from '@shared/types'

const api: IpcApi = {
  windowControls: {
    minimize: () => ipcRenderer.send(IPC.windowMinimize),
    toggleMaximize: () => ipcRenderer.send(IPC.windowToggleMaximize),
    close: () => ipcRenderer.send(IPC.windowClose),
    isMaximized: () => ipcRenderer.invoke(IPC.windowIsMaximized),
    onMaximizedChange: (listener) => {
      const handler = (_event: IpcRendererEvent, maximized: boolean): void => listener(maximized)
      ipcRenderer.on(IPC.windowMaximizedChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.windowMaximizedChanged, handler)
      }
    }
  },

  login: (input: LoginInput) => ipcRenderer.invoke(IPC.login, input),
  veloplayLogin: () => ipcRenderer.invoke(IPC.veloplayLogin),
  restore: () => ipcRenderer.invoke(IPC.restore),
  savedCredentials: () => ipcRenderer.invoke(IPC.savedCredentials),
  logout: () => ipcRenderer.invoke(IPC.logout),

  liveCategories: () => ipcRenderer.invoke(IPC.liveCategories),
  liveStreams: (categoryId?: string) => ipcRenderer.invoke(IPC.liveStreams, categoryId),
  shortEpg: (streamId: number | string, limit?: number) =>
    ipcRenderer.invoke(IPC.shortEpg, streamId, limit),
  streamUrl: (streamId: number | string, extension?: StreamExtension, directSource?: string) =>
    ipcRenderer.invoke(IPC.streamUrl, streamId, extension, directSource),

  vodCategories: () => ipcRenderer.invoke(IPC.vodCategories),
  vodStreams: (categoryId?: string) => ipcRenderer.invoke(IPC.vodStreams, categoryId),
  vodInfo: (vodId: number | string) => ipcRenderer.invoke(IPC.vodInfo, vodId),
  vodUrl: (streamId: number | string, extension: string) =>
    ipcRenderer.invoke(IPC.vodUrl, streamId, extension),

  seriesCategories: () => ipcRenderer.invoke(IPC.seriesCategories),
  seriesList: (categoryId?: string) => ipcRenderer.invoke(IPC.seriesList, categoryId),
  seriesInfo: (seriesId: number) => ipcRenderer.invoke(IPC.seriesInfo, seriesId),
  seriesUrl: (episodeId: string | number, extension: string) =>
    ipcRenderer.invoke(IPC.seriesUrl, episodeId, extension),

  refreshCatalog: (scope?: 'live' | 'library') => ipcRenderer.invoke(IPC.refreshCatalog, scope),

  settings: () => ipcRenderer.invoke(IPC.settings),
  setExternalPlayer: (path: string) => ipcRenderer.invoke(IPC.setExternalPlayer, path),
  chooseExternalPlayer: () => ipcRenderer.invoke(IPC.chooseExternalPlayer),
  openExternal: (url: string) => ipcRenderer.invoke(IPC.openExternal, url)
}

try {
  contextBridge.exposeInMainWorld('api', api)
} catch {
  // contextIsolation desativado (fallback de desenvolvimento)
  // @ts-expect-error `window` não existe nos tipos do tsconfig.node (lib sem DOM)
  window.api = api
}
