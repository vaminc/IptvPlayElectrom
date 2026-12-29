import type { MouseEvent } from 'react'

export function HeartIcon({ filled = false }: { filled?: boolean }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z" />
    </svg>
  )
}

interface FavoriteButtonProps {
  active: boolean
  onClick: (event: MouseEvent<HTMLButtonElement>) => void
  className?: string
  tabIndex?: number
  showLabel?: boolean
}

export default function FavoriteButton({
  active,
  onClick,
  className = '',
  tabIndex,
  showLabel = false
}: FavoriteButtonProps): JSX.Element {
  const label = active ? 'Remover dos favoritos' : 'Adicionar aos favoritos'

  return (
    <button
      type="button"
      className={`favorite-btn${active ? ' is-active' : ''}${showLabel ? ' with-label' : ''}${
        className ? ` ${className}` : ''
      }`}
      aria-pressed={active}
      aria-label={label}
      title={label}
      onClick={onClick}
      tabIndex={tabIndex}
    >
      <HeartIcon filled={active} />
      {showLabel ? <span>{active ? 'Favoritado' : 'Favoritar'}</span> : null}
    </button>
  )
}
