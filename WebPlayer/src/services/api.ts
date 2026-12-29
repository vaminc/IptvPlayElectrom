import type { Category, LiveStream } from '@shared/types'

/**
 * Ponte HTTP com o backend PHP (api.php).
 *
 * No app desktop quem falava com o Xtream era o processo principal do Electron.
 * No navegador não existe esse privilégio — e o servidor Xtream normalmente não
 * envia cabeçalhos CORS — então as chamadas passam pelo api.php, que roda na
 * mesma origem da página.
 */
const ENDPOINT = new URL('./api.php', document.baseURI)
/**
 * O catálogo completo de um provedor grande passa de 30 MB de JSON, então o
 * limite é generoso: em conexões lentas 25 s não bastavam para o VOD.
 */
const TIMEOUT_MS = 60_000

export interface WebConfig {
  proxyStreams: boolean
  version: string
}

export interface ApiRequest {
  server: string
  username: string
  password: string
  action?: string
  params?: Record<string, string | number | undefined>
}

const FALLBACK_CONFIG: WebConfig = { proxyStreams: true, version: '0' }

let configPromise: Promise<WebConfig> | null = null

async function request(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Tempo esgotado ao contactar o servidor.')
    }
    throw new Error(
      'Não foi possível contactar o api.php. Confirme que o backend PHP está publicado junto do webplayer.'
    )
  } finally {
    window.clearTimeout(timer)
  }
}

function errorMessage(payload: unknown, status: number): string {
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const message = (payload as { error?: unknown }).error
    if (typeof message === 'string' && message) return message
  }
  return `O servidor do webplayer respondeu HTTP ${status}.`
}

/** Monta a URL do api.php já com a ação escolhida. */
function actionUrl(action: string): string {
  const url = new URL(ENDPOINT.toString())
  url.searchParams.set('a', action)
  return url.toString()
}

/** POST para o api.php: repassa a chamada ao player_api.php do Xtream. */
export async function callXtream(input: ApiRequest): Promise<unknown> {
  const response = await request(actionUrl('api'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input)
  })

  const text = (await response.text()).trim()

  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      throw new Error('Resposta do servidor não é um JSON válido.')
    }
  }

  if (!response.ok) {
    throw new Error(errorMessage(payload, response.status))
  }

  return payload
}

export interface VeloPlayCatalog {
  categories: Category[]
  streams: LiveStream[]
}

/** POST genérico para as ações VeloTv do api.php. */
async function postVeloPlay<T>(body: Record<string, unknown>): Promise<T> {
  const response = await request(actionUrl('veloplay'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })

  const text = (await response.text()).trim()
  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      throw new Error('Resposta do servidor não é um JSON válido.')
    }
  }

  if (!response.ok) throw new Error(errorMessage(payload, response.status))
  if (!payload || typeof payload !== 'object' || (payload as { ok?: unknown }).ok !== true) {
    throw new Error(errorMessage(payload, response.status || 502))
  }

  return (payload as { data?: T }).data as T
}

/** Catálogo VeloTv: o protocolo do app Android fica atrás do api.php. */
export async function callVeloPlay(refresh = false): Promise<VeloPlayCatalog> {
  const data = await postVeloPlay<{ categories?: unknown; streams?: unknown }>({ refresh })
  return {
    categories: Array.isArray(data?.categories) ? (data.categories as Category[]) : [],
    streams: Array.isArray(data?.streams) ? (data.streams as LiveStream[]) : []
  }
}

export async function callVeloPlayAction<T>(
  action: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  return postVeloPlay<T>({ action, ...params })
}

/** Capacidades do backend (hoje: se os streams devem passar pelo proxy). */
export function loadConfig(): Promise<WebConfig> {
  configPromise ??= fetchConfig().catch(() => FALLBACK_CONFIG)
  return configPromise
}

async function fetchConfig(): Promise<WebConfig> {
  const response = await request(actionUrl('config'))
  if (!response.ok) return FALLBACK_CONFIG

  const payload = (await response.json()) as { ok?: boolean; data?: Partial<WebConfig> }
  if (!payload?.data) return FALLBACK_CONFIG

  return {
    proxyStreams: payload.data.proxyStreams !== false,
    version: payload.data.version ?? FALLBACK_CONFIG.version
  }
}

function toBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)

  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** URL de mídia apontando para o proxy do servidor. */
export function proxiedUrl(target: string): string {
  const url = new URL(actionUrl('proxy'))
  url.searchParams.set('u', toBase64Url(target))
  return url.toString()
}

/** Passa a URL pelo proxy apenas quando o backend pede; senão devolve direta. */
export async function mediaUrl(target: string): Promise<string> {
  const config = await loadConfig()
  return config.proxyStreams ? proxiedUrl(target) : target
}
