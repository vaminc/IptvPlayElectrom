import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

const sharedAlias = { '@shared': resolve('src/shared') }

/**
 * O index.html de desenvolvimento precisa de 'unsafe-inline'/'unsafe-eval' para o
 * HMR do Vite. No bundle de produção nada disso é necessário, então trocamos o
 * meta da CSP por uma versão estrita durante o build.
 */
const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: http: https:",
  "media-src 'self' blob: data: http: https:",
  "connect-src 'self' http: https: ws: wss: blob:",
  'worker-src \'self\' blob:',
  "font-src 'self' data:"
].join('; ')

function strictCsp(): Plugin {
  return {
    name: 'iptv-electrom-strict-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const pattern = /<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/
      if (!pattern.test(html)) return html
      return html.replace(
        pattern,
        () => `<meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`
      )
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: sharedAlias }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: sharedAlias }
  },
  renderer: {
    resolve: {
      alias: {
        ...sharedAlias,
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react(), strictCsp()]
  }
})
