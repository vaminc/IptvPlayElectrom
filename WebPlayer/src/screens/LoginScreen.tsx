import { useEffect, useState, type FormEvent } from 'react'
import type { ChannelSource, LoginInput, XtreamCredentials } from '@shared/types'

interface LoginScreenProps {
  onSubmit: (input: LoginInput) => Promise<string | null>
  onVeloPlay: () => Promise<string | null>
  initial?: XtreamCredentials | null
}

function ServerIcon(): JSX.Element {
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
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a15 15 0 0 1 0 18" />
      <path d="M12 3a15 15 0 0 0 0 18" />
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

function LockIcon(): JSX.Element {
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
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  )
}

function EyeIcon(): JSX.Element {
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
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function EyeOffIcon(): JSX.Element {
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
      <path d="m3 3 18 18" />
      <path d="M10.6 6.2A10.9 10.9 0 0 1 12 6c6.5 0 10 6 10 6a18 18 0 0 1-3.2 3.8" />
      <path d="M6.6 6.6A17.7 17.7 0 0 0 2 12s3.5 7 10 7a10.7 10.7 0 0 0 4.4-.9" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  )
}

export default function LoginScreen({ onSubmit, onVeloPlay, initial }: LoginScreenProps): JSX.Element {
  const [source, setSource] = useState<ChannelSource>('xtream')
  const [server, setServer] = useState(initial?.server ?? '')
  const [username, setUsername] = useState(initial?.username ?? '')
  const [password, setPassword] = useState(initial?.password ?? '')
  const [remember, setRemember] = useState(true)
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!initial) return
    setServer(initial.server)
    setUsername(initial.username)
    setPassword(initial.password)
  }, [initial])

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const message =
      source === 'veloplay'
        ? await onVeloPlay()
        : await onSubmit({ server, username, password, remember })
    setBusy(false)
    if (message) setError(message)
  }

  function selectSource(next: ChannelSource): void {
    setSource(next)
    setError(null)
  }

  return (
    <div className="login-screen">
      <div className="login-card">
        <aside className="login-aside">
          <div className="login-brand">
            <span className="brand-mark">▶</span>
            <strong>IPTV Electrom</strong>
          </div>

          <h2>Sua TV ao vivo, em um só lugar.</h2>
          <p>
            Conecte sua conta Xtream Codes ou entre com o VeloTv para assistir a canais, filmes
            e séries.
          </p>

          <ul className="login-features">
            <li>Canais ao vivo com EPG</li>
            <li>Filmes e séries sob demanda</li>
            <li>Player integrado HLS e MPEG-TS</li>
            <li>Direto no navegador, sem instalar nada</li>
          </ul>

          <p className="login-aside-foot">
            A sessão fica salva apenas neste navegador.
          </p>
        </aside>

        <form className="login-form" onSubmit={handleSubmit}>
          <h2 className="login-form-title">Acessar conta</h2>

          <div className="chips login-source-tabs" role="tablist" aria-label="Fonte de canais">
            <button
              type="button"
              role="tab"
              aria-selected={source === 'xtream'}
              className={`chip ${source === 'xtream' ? 'is-active' : ''}`}
              onClick={() => selectSource('xtream')}
            >
              Xtream Codes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={source === 'veloplay'}
              className={`chip ${source === 'veloplay' ? 'is-active' : ''}`}
              onClick={() => selectSource('veloplay')}
            >
              VeloTv
            </button>
          </div>

          {source === 'xtream' ? (
            <>
              <label className="field">
                <span>Servidor</span>
                <div className="input-icon">
                  <ServerIcon />
                  <input
                    type="text"
                    value={server}
                    onChange={(event) => setServer(event.target.value)}
                    placeholder="http://servidor:8080"
                    autoFocus
                    spellCheck={false}
                    required
                  />
                </div>
              </label>

              <div className="field-row">
                <label className="field">
                  <span>Usuário</span>
                  <div className="input-icon">
                    <UserIcon />
                    <input
                      type="text"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="seu_usuario"
                      spellCheck={false}
                      autoComplete="username"
                      required
                    />
                  </div>
                </label>

                <label className="field">
                  <span>Senha</span>
                  <div className="input-icon input-icon-toggle">
                    <LockIcon />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="••••••••"
                      autoComplete="current-password"
                      required
                    />
                    <button
                      className="toggle-password"
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                    </button>
                  </div>
                </label>
              </div>

              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                />
                Lembrar-me
              </label>
            </>
          ) : (
            <div className="velo-intro">
              <strong>Canais ao vivo do VeloTv</strong>
              <p>
                O WebPlayer consulta o catálogo pelo backend PHP e cria uma sessão de convidado
                automaticamente, sem usuário ou senha do Xtream.
              </p>
              <ul className="velo-steps">
                <li>Catálogo de canais, filmes e séries carregado pelo WebPlayer</li>
                <li>Transmissão em HLS com escolha automática de qualidade</li>
                <li>Filmes e séries disponíveis na mesma fonte VeloTv</li>
              </ul>
            </div>
          )}

          {error ? <div className="login-error">{error}</div> : null}

          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Conectando…' : source === 'veloplay' ? 'Entrar com VeloTv' : 'Entrar'}
          </button>

          {source === 'xtream' ? (
            <p className="login-hint">
              {remember
                ? 'A senha fica salva no armazenamento local deste navegador (localStorage). Evite usar em computadores compartilhados.'
                : 'A senha não será guardada: você precisará entrar novamente ao recarregar a página.'}
            </p>
          ) : (
            <p className="login-hint">
              Fonte alternativa com canais, filmes e séries. Nenhuma credencial do Xtream é usada
              neste modo.
            </p>
          )}
        </form>
      </div>
    </div>
  )
}
