import { app, BrowserWindow, Menu, session, shell } from 'electron'
import { join } from 'node:path'
import { IPC } from '@shared/ipc'
import { registerIpcHandlers } from './ipc'
import { isMediaHostAllowed } from './media-hosts'

let mainWindow: BrowserWindow | null = null

interface HeaderDetails {
  url: string
  responseHeaders?: Record<string, string[]>
}

/** Respostas de mídia de qualquer host (CDNs de segmentos, imagens, trailers). */
const MEDIA_CONTENT_TYPE =
  /^(?:video\/|audio\/|application\/(?:vnd\.apple\.mpegurl|x-mpegurl|dash\+xml|octet-stream))/i

function firstHeader(headers: Record<string, string[]> | undefined, name: string): string {
  if (!headers) return ''
  const key = Object.keys(headers).find((entry) => entry.toLowerCase() === name)
  const value = key ? headers[key] : undefined
  return Array.isArray(value) ? (value[0] ?? '') : ''
}

/**
 * Só libera CORS para o servidor configurado e para respostas de mídia.
 * Qualquer outro host/origem mantém a política de mesma origem do Chromium.
 */
function shouldRelaxCors(details: HeaderDetails): boolean {
  if (isMediaHostAllowed(details.url)) return true
  return MEDIA_CONTENT_TYPE.test(firstHeader(details.responseHeaders, 'content-type'))
}

function allowMediaCors(): void {
  const filter = { urls: ['http://*/*', 'https://*/*'] }

  session.defaultSession.webRequest.onHeadersReceived(filter, (details, callback) => {
    if (!shouldRelaxCors(details)) {
      callback({})
      return
    }

    const responseHeaders = { ...(details.responseHeaders ?? {}) }

    for (const key of Object.keys(responseHeaders)) {
      if (/^access-control-/i.test(key)) delete responseHeaders[key]
    }

    responseHeaders['Access-Control-Allow-Origin'] = ['*']
    responseHeaders['Access-Control-Allow-Methods'] = ['GET, HEAD, OPTIONS']
    responseHeaders['Access-Control-Allow-Headers'] = ['*']
    responseHeaders['Access-Control-Expose-Headers'] = ['*']

    callback({ responseHeaders })
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 800,
    height: 450,
    minWidth: 480,
    minHeight: 320,
    show: false,
    backgroundColor: '#0a0e13',
    title: 'IPTV Electrom',
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // O preload só usa contextBridge/ipcRenderer, que funcionam em sandbox.
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send(IPC.windowMaximizedChanged, true)
  })
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send(IPC.windowMaximizedChanged, false)
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.iptvelectrom.app')
  if (app.isPackaged) Menu.setApplicationMenu(null)
  allowMediaCors()
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
