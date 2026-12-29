import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * O index.html de desenvolvimento precisa de 'unsafe-inline'/'unsafe-eval' para
 * o HMR do Vite e o react-refresh. No bundle de produção nada disso é usado,
 * então o build troca o meta por uma CSP estrita.
 */
const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: http: https:",
  "media-src 'self' blob: data: http: https:",
  "connect-src 'self' http: https: blob:",
  "worker-src 'self' blob:",
  "font-src 'self' data:"
].join('; ')

function strictCsp(): Plugin {
  return {
    name: 'webplayer-strict-csp',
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
  // Caminhos relativos: o dist/ funciona na raiz do vhost ou em subpasta.
  base: './',
  resolve: {
    alias: {
      '@shared': resolve('src/shared')
    }
  },
  plugins: [react(), strictCsp()],
  server: {
    port: 5174,
    // Para testar com HMR basta apontar para onde o api.php está sendo servido:
    //   $env:WEBPLAYER_API = 'http://iptvelectrom.test/WebPlayer/dist'
    proxy: process.env['WEBPLAYER_API']
      ? { '/api.php': { target: process.env['WEBPLAYER_API'], changeOrigin: true } }
      : undefined
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    emptyOutDir: true
  }
})
