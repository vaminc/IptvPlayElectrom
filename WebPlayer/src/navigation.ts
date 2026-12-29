export type AppView = 'live' | 'movies' | 'series'

export interface NavItem {
  id: AppView
  label: string
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'live', label: 'Ao vivo' },
  { id: 'movies', label: 'Filmes' },
  { id: 'series', label: 'Séries' }
]
