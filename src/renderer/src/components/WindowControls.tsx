import { useEffect, useState } from 'react'

export default function WindowControls(): JSX.Element {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const value = await window.api.windowControls.isMaximized()
      if (!cancelled) setMaximized(value)
    })()

    const unsubscribe = window.api.windowControls.onMaximizedChange((value) => {
      setMaximized(value)
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  return (
    <div className="window-controls">
      <button
        className="window-btn"
        type="button"
        onClick={() => window.api.windowControls.minimize()}
        aria-label="Minimizar"
        title="Minimizar"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M5 12h14" />
        </svg>
      </button>

      <button
        className="window-btn"
        type="button"
        onClick={() => window.api.windowControls.toggleMaximize()}
        aria-label={maximized ? 'Restaurar' : 'Maximizar'}
        title={maximized ? 'Restaurar' : 'Maximizar'}
      >
        {maximized ? (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="4" y="9" width="11" height="11" rx="1.5" />
            <path d="M8 9V6.5A1.5 1.5 0 0 1 9.5 5H18a1 1 0 0 1 1 1v8.5a1.5 1.5 0 0 1-1.5 1.5H15" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="5" y="5" width="14" height="14" rx="1.5" />
          </svg>
        )}
      </button>

      <button
        className="window-btn window-close"
        type="button"
        onClick={() => window.api.windowControls.close()}
        aria-label="Fechar"
        title="Fechar"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  )
}
