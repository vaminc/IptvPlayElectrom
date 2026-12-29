import { app, safeStorage } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { ChannelSource } from '@shared/types'

export interface StoredCredentials {
  server: string
  username: string
  password: string
}

interface StoredConfig {
  source?: ChannelSource
  server?: string
  username?: string
  passwordEncrypted?: string
  passwordPlain?: string
  externalPlayer?: string
}

let cache: StoredConfig | null = null

function configPath(): string {
  return join(app.getPath('userData'), 'config.json')
}

async function readConfig(): Promise<StoredConfig> {
  if (cache) return cache
  try {
    const raw = await readFile(configPath(), 'utf8')
    cache = JSON.parse(raw) as StoredConfig
  } catch {
    cache = {}
  }
  return cache
}

async function writeConfig(config: StoredConfig): Promise<void> {
  cache = config
  const path = configPath()
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify(config, null, 2), 'utf8')
}

export async function saveCredentials(credentials: StoredCredentials): Promise<void> {
  const config = { ...(await readConfig()) }
  config.source = 'xtream'
  config.server = credentials.server
  config.username = credentials.username
  delete config.passwordPlain
  delete config.passwordEncrypted

  if (safeStorage.isEncryptionAvailable()) {
    config.passwordEncrypted = safeStorage.encryptString(credentials.password).toString('base64')
  } else {
    config.passwordPlain = credentials.password
  }

  await writeConfig(config)
}

export async function loadCredentials(): Promise<StoredCredentials | null> {
  const config = await readConfig()
  if (!config.server || !config.username) return null

  let password: string | null = null
  if (config.passwordEncrypted) {
    try {
      password = safeStorage.decryptString(Buffer.from(config.passwordEncrypted, 'base64'))
    } catch {
      password = null
    }
  } else if (config.passwordPlain) {
    password = config.passwordPlain
  }

  if (!password) return null
  return { server: config.server, username: config.username, password }
}

export async function clearCredentials(): Promise<void> {
  const config = { ...(await readConfig()) }
  delete config.server
  delete config.username
  delete config.passwordEncrypted
  delete config.passwordPlain
  config.source = 'xtream'
  await writeConfig(config)
}

export async function saveSource(source: ChannelSource): Promise<void> {
  const config = { ...(await readConfig()) }
  config.source = source
  await writeConfig(config)
}

export async function loadSavedSource(): Promise<ChannelSource> {
  const config = await readConfig()
  return config.source === 'veloplay' ? 'veloplay' : 'xtream'
}

export async function getExternalPlayer(): Promise<string | null> {
  const config = await readConfig()
  return config.externalPlayer ?? null
}

export async function saveExternalPlayer(path: string): Promise<void> {
  const config = { ...(await readConfig()) }
  if (path) config.externalPlayer = path
  else delete config.externalPlayer
  await writeConfig(config)
}
