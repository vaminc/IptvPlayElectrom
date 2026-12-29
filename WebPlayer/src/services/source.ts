export type SavedSource = 'xtream' | 'veloplay'

const STORAGE_KEY = 'iptv-electrom.web.source'

export function getSavedSource(): SavedSource {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'veloplay' ? 'veloplay' : 'xtream'
  } catch {
    return 'xtream'
  }
}

export function setSavedSource(source: SavedSource): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, source)
  } catch {
    /* armazenamento indisponível */
  }
}
