import { useEffect, useRef, useState } from 'react'
import type { AuthInfo, ChannelSource } from '@shared/types'
import { NAV_ITEMS, type AppView } from '../navigation'
import UserMenu from './UserMenu'
import WindowControls from './WindowControls'

interface TopBarProps {
  auth: AuthInfo
  source: ChannelSource
  view: AppView
  onViewChange: (view: AppView) => void
  onSettings: () => void
  onLogout: () => void
}

function NavIcon({ view }: { view: AppView }): JSX.Element {
  if (view === 'live') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="6" width="18" height="13" rx="2" />
        <path d="m8 3 4 3 4-3" />
      </svg>
    )
  }

  if (view === 'movies') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
      </svg>
    )
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 4v6M16 4v6" />
    </svg>
  )
}

function SettingsIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

function LogoutIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  )
}

function UserIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M20 21a8 8 0 0 0-16 0" />
    </svg>
  )
}

export default function TopBar({
  auth,
  source,
  view,
  onViewChange,
  onSettings,
  onLogout
}: TopBarProps): JSX.Element {
  const active = source === 'veloplay' || /active/i.test(auth.userInfo.status)
  const navItems = NAV_ITEMS
  const [userOpen, setUserOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!userOpen) return

    function handlePointerDown(event: MouseEvent): void {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setUserOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') setUserOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [userOpen])

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <span className="brand-mark">▶</span>
        <strong>IPTV Electrom</strong>
      </div>

      <nav className="nav-tabs" aria-label="Navegação principal">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-tab ${view === item.id ? 'is-active' : ''}`}
            onClick={() => onViewChange(item.id)}
          >
            <NavIcon view={item.id} />
            {item.label}
          </button>
        ))}
      </nav>

      <div className="topbar-meta">
        <span className={`status-pill ${active ? 'is-ok' : 'is-warn'}`}>
          {source === 'veloplay' ? 'VeloTv' : auth.userInfo.status}
        </span>
      </div>

      <div className="topbar-actions">
        <div className="user-menu" ref={menuRef}>
          <button
            className="icon-btn user-btn"
            type="button"
            onClick={() => setUserOpen((value) => !value)}
            title="Dados do usuário"
            aria-label="Dados do usuário"
            aria-expanded={userOpen}
          >
            <UserIcon />
          </button>
          {userOpen ? <UserMenu auth={auth} /> : null}
        </div>

        <button
          className="icon-btn"
          type="button"
          onClick={onSettings}
          aria-label="Configurações"
          title="Configurações"
        >
          <SettingsIcon />
        </button>
        <button
          className="icon-btn logout-btn"
          type="button"
          onClick={onLogout}
          aria-label="Sair"
          title="Sair"
        >
          <LogoutIcon />
        </button>
        <WindowControls />
      </div>
    </header>
  )
}
