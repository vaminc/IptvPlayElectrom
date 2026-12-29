import type { Category } from '@shared/types'
import Chevron from './Chevron'
import { HeartIcon } from './FavoriteButton'

interface CategorySidebarProps {
  categories: Category[]
  activeId: string
  onSelect: (id: string) => void
  search: string
  onSearchChange: (value: string) => void
  allLabel?: string
  favoritesCount?: number
  collapsed: boolean
  onToggleCollapse: () => void
}

export default function CategorySidebar({
  categories,
  activeId,
  onSelect,
  search,
  onSearchChange,
  allLabel = 'Todos',
  favoritesCount,
  collapsed,
  onToggleCollapse
}: CategorySidebarProps): JSX.Element {
  if (collapsed) {
    return (
      <aside className="library-sidebar is-collapsed">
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
    <aside className="library-sidebar">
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

      <nav className="category-list">
        <button
          type="button"
          className={`category-item ${activeId === 'all' ? 'is-active' : ''}`}
          onClick={() => onSelect('all')}
        >
          <span className="category-name">{allLabel}</span>
        </button>

        {favoritesCount !== undefined ? (
          <button
            type="button"
            className={`category-item ${activeId === 'favorites' ? 'is-active' : ''}`}
            onClick={() => onSelect('favorites')}
          >
            <span className="category-name category-name-with-icon">
              <HeartIcon filled={activeId === 'favorites'} />
              Favoritos
            </span>
            <span className="category-count">{favoritesCount}</span>
          </button>
        ) : null}

        {categories.map((category) => (
          <button
            key={category.category_id}
            type="button"
            className={`category-item ${activeId === category.category_id ? 'is-active' : ''}`}
            onClick={() => onSelect(category.category_id)}
          >
            <span className="category-name">{category.category_name}</span>
          </button>
        ))}
      </nav>
    </aside>
  )
}
