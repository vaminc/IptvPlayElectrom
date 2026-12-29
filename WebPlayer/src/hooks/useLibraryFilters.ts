import { useEffect, useMemo, useRef, useState } from 'react'
import type { Category } from '@shared/types'

export interface LibraryFilters<T> {
  categoryId: string
  selectCategory: (id: string) => void
  categorySearch: string
  setCategorySearch: (value: string) => void
  search: string
  setSearch: (value: string) => void
  collapsed: boolean
  toggleCollapsed: () => void
  visibleCategories: Category[]
  filtered: T[]
}

export interface LibraryFilterOptions<T> {
  favoriteIds?: Set<string>
  favoriteIdOf?: (item: T) => number | string
}

/**
 * Estado de navegação compartilhado por Filmes e Séries: categoria ativa,
 * busca em categorias, busca no catálogo e painel recolhido.
 * Tudo é filtrado em memória — o catálogo é carregado uma única vez no login.
 */
export function useLibraryFilters<T extends { name: string; category_id: string; category_ids?: string[] }>(
  categories: Category[],
  items: T[],
  defaultCategoryMatch: string,
  options: LibraryFilterOptions<T> = {}
): LibraryFilters<T> {
  const [categoryId, setCategoryId] = useState(() => {
    const match = categories.find((category) =>
      category.category_name.toLowerCase().includes(defaultCategoryMatch)
    )
    return match ? match.category_id : 'all'
  })
  const [categorySearch, setCategorySearch] = useState('')
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState(false)
  const defaultAppliedRef = useRef(false)
  const { favoriteIds, favoriteIdOf } = options

  // As categorias podem chegar depois da montagem (catálogo lazy). Nesse caso,
  // aplica a categoria padrão quando elas forem carregadas.
  useEffect(() => {
    if (defaultAppliedRef.current || categories.length === 0) return
    defaultAppliedRef.current = true
    const match = categories.find((category) =>
      category.category_name.toLowerCase().includes(defaultCategoryMatch)
    )
    if (match) setCategoryId(match.category_id)
  }, [categories, defaultCategoryMatch])

  const visibleCategories = useMemo(() => {
    const query = categorySearch.trim().toLowerCase()
    if (!query) return categories
    return categories.filter((category) =>
      category.category_name.toLowerCase().includes(query)
    )
  }, [categories, categorySearch])

  const filtered = useMemo(() => {
    let byCategory: T[]
    if (categoryId === 'favorites') {
      byCategory =
        favoriteIds && favoriteIdOf
          ? items.filter((item) => favoriteIds.has(String(favoriteIdOf(item))))
          : []
    } else if (categoryId === 'all') {
      byCategory = items
    } else {
      byCategory = items.filter((item) =>
        (item.category_ids?.length ? item.category_ids : [item.category_id]).includes(categoryId)
      )
    }

    const query = search.trim().toLowerCase()
    if (!query) return byCategory
    return byCategory.filter((item) => item.name.toLowerCase().includes(query))
  }, [items, categoryId, search, favoriteIds, favoriteIdOf])

  return {
    categoryId,
    selectCategory: setCategoryId,
    categorySearch,
    setCategorySearch,
    search,
    setSearch,
    collapsed,
    toggleCollapsed: () => setCollapsed((value) => !value),
    visibleCategories,
    filtered
  }
}
