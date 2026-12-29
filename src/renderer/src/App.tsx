import { lazy, Suspense, useEffect, useState } from 'react'
import { useSession } from './hooks/useSession'
import { useToast } from './context/ToastContext'
import { ContentGate, ContentProvider } from './context/ContentContext'
import { type AppView } from './navigation'
import TopBar from './components/TopBar'
import Footer from './components/Footer'
import SettingsDialog from './components/SettingsDialog'
import WindowControls from './components/WindowControls'
import LoginScreen from './screens/LoginScreen'
import LiveScreen from './screens/LiveScreen'

const MoviesScreen = lazy(() => import('./screens/MoviesScreen'))
const SeriesScreen = lazy(() => import('./screens/SeriesScreen'))

export default function App(): JSX.Element {
  const toast = useToast()
  const { auth, booting, error, saved, login, loginVeloPlay, logout } = useSession()

  const [view, setView] = useState<AppView>('live')
  const [settingsOpen, setSettingsOpen] = useState(false)

  useEffect(() => {
    if (error) toast(error)
  }, [error, toast])

  if (booting) {
    return (
      <div className="boot">
        <span className="spinner" />
        <WindowControls />
      </div>
    )
  }

  if (!auth) {
    return (
      <div className="login-shell">
        <LoginScreen onSubmit={login} onVeloPlay={loginVeloPlay} initial={saved} />
        <WindowControls />
      </div>
    )
  }

  return (
    <ContentProvider source={auth.source}>
      <div className="app">
        <TopBar
          auth={auth}
          source={auth.source}
          view={view}
          onViewChange={setView}
          onSettings={() => setSettingsOpen(true)}
          onLogout={() => void logout()}
        />

        <main className="screen-area">
          <ContentGate>
            {view === 'live' ? <LiveScreen /> : null}
            {view !== 'live' ? (
              <Suspense
                fallback={
                  <div className="content-loading">
                    <span className="spinner" />
                    <p>Carregando…</p>
                  </div>
                }
              >
                {view === 'movies' ? <MoviesScreen /> : <SeriesScreen />}
              </Suspense>
            ) : null}
          </ContentGate>
        </main>

        <Footer />

        <SettingsDialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          onSaved={toast}
        />
      </div>
    </ContentProvider>
  )
}
