/**
 * Registro dos hosts autorizados a receber cabeçalhos CORS liberados.
 *
 * O Chromium aplica a mesma origem a HLS/MPEG-TS (hls.js e mpegts.js baixam
 * playlists e segmentos via XHR), então o processo principal precisa liberar
 * CORS para os servidores configurados. Liberar `*` para toda a internet
 * anularia a política de mesma origem no renderer; por isso mantemos uma lista
 * explícita, alimentada pelo login e pelas URLs de mídia montadas aqui.
 */
const allowedHosts = new Set<string>()

/** Autoriza um host (comparado sem porta) a receber CORS liberado. */
export function allowMediaHost(value: string | null | undefined): void {
  if (!value) return

  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return
    allowedHosts.add(url.hostname.toLowerCase())
  } catch {
    /* valor que não é URL: ignorado de propósito */
  }
}

export function isMediaHostAllowed(value: string): boolean {
  try {
    return allowedHosts.has(new URL(value).hostname.toLowerCase())
  } catch {
    return false
  }
}

export function clearMediaHosts(): void {
  allowedHosts.clear()
}
