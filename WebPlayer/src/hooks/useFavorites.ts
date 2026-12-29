import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChannelSource } from '@shared/types'

export type FavoriteKind = 'movies' | 'series'

const STORAGE_PREFIX = 'iptv-electrom.web.favorites.v1.'
const CHANGE_EVENT = 'iptv-electrom:favorites-changed'

function keyFor(source: ChannelSource, kind: FavoriteKind): string {
  return `${STORAGE_PREFIX}${source}.${kind}`
}

function readIds(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.map((id) => String(id)))
  } catch {
    return new Set()
  }
}

export interface FavoritesState {
  favoriteIds: Set<string>
  isFavorite: (id: number | string) => boolean
  toggleFavorite: (id: number | string) => void
}

export function useFavorites(source: ChannelSource, kind: FavoriteKind): FavoritesState {
  const key = keyFor(source, kind)
  const [ids, setIds] = useState<Set<string>>(() => readIds(key))
  const idsRef = useRef(ids)

  const apply = useCallback((next: Set<string>): void => {
    idsRef.current = next
    setIds(next)
  }, [])

  useEffect(() => {
    apply(readIds(key))
  }, [apply, key])

  useEffect(() => {
    const reload = (): void => apply(readIds(key))
    const onStorage = (event: StorageEvent): void => {
      if (event.key === null || event.key === key) reload()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(CHANGE_EVENT, reload)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(CHANGE_EVENT, reload)
    }
  }, [apply, key])

  const toggleFavorite = useCallback((id: number | string): void => {
    const value = String(id)
    const next = new Set(idsRef.current)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    apply(next)
    let persisted = false
    try {
      window.localStorage.setItem(key, JSON.stringify([...next]))
      persisted = true
    } catch {
      /* sem storage disponível: mantém apenas na sessão */
    }
    if (persisted) window.dispatchEvent(new Event(CHANGE_EVENT))
  }, [apply, key])

  const isFavorite = useCallback((id: number | string): boolean => ids.has(String(id)), [ids])

  return { favoriteIds: ids, isFavorite, toggleFavorite }
}
