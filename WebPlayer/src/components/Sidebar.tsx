import { useEffect, useRef } from 'react'
import type { Category } from '@shared/types'
import Chevron from './Chevron'

interface SidebarProps {
  categories: Category[]
  activeId: string
  onSelect: (id: string) => void
  counts: Record<string, number>
  totalCount: number
  search: string
  onSearchChange: (value: string) => void
  collapsed: boolean
  onToggleCollapse: () => void
}

export default function Sidebar({
  categories,
  activeId,
  onSelect,
  counts,
  totalCount,
  search,
  onSearchChange,
  collapsed,
  onToggleCollapse
}: SidebarProps): JSX.Element {
  const listRef = useRef<HTMLElement>(null)
  const activeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (collapsed) return

    const frame = window.requestAnimationFrame(() => {
      const list = listRef.current
      const active = activeRef.current
      if (!list || !active) return

      const listRect = list.getBoundingClientRect()
      const activeRect = active.getBoundingClientRect()
      const itemTop = activeRect.top - listRect.top + list.scrollTop
      const target = itemTop - (list.clientHeight - active.clientHeight) / 2
      list.scrollTo({ top: Math.max(0, target), behavior: 'smooth' })
    })

    return () => window.cancelAnimationFrame(frame)
  }, [activeId, categories, collapsed])

  if (collapsed) {
    return (
      <aside className="sidebar is-collapsed">
        <div className="panel-rail">
          <button
            className="icon-btn panel-collapse"
            type="button"
            onClick={onToggleCollapse}
            title="Expandir categorias"
            aria-label="Expandir categorias"
          >
            <Chevron direction="right" />
          </button>
        </div>
      </aside>
    )
  }

  return (
    <aside className="sidebar">
      <div className="panel-header">
        <button
          className="icon-btn panel-collapse"
          type="button"
          onClick={onToggleCollapse}
          title="Recolher categorias"
          aria-label="Recolher categorias"
        >
          <Chevron direction="left" />
        </button>
        <span className="panel-title">Categorias</span>
        <input
          className="search search-sm"
          type="search"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Buscar…"
        />
      </div>

      <nav className="category-list" ref={listRef}>
        <button
          ref={activeId === 'all' ? activeRef : undefined}
          type="button"
          className={`category-item ${activeId === 'all' ? 'is-active' : ''}`}
          onClick={() => onSelect('all')}
        >
          <span className="category-name">Todos os canais</span>
          <span className="category-count">{totalCount}</span>
        </button>

        {categories.map((category) => (
          <button
            key={category.category_id}
            ref={activeId === category.category_id ? activeRef : undefined}
            type="button"
            className={`category-item ${activeId === category.category_id ? 'is-active' : ''}`}
            onClick={() => onSelect(category.category_id)}
          >
            <span className="category-name">{category.category_name}</span>
            <span className="category-count">{counts[category.category_id] ?? 0}</span>
          </button>
        ))}
      </nav>
    </aside>
  )
}
