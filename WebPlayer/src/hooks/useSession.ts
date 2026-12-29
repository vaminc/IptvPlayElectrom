import { useCallback, useEffect, useState } from 'react'
import type { AuthInfo, LoginInput, XtreamCredentials } from '@shared/types'
import { xtream } from '../services/xtream'
import { veloPlay } from '../services/veloplay'
import { getSavedSource } from '../services/source'

interface SessionState {
  auth: AuthInfo | null
  booting: boolean
  error: string | null
  saved: XtreamCredentials | null
  login: (input: LoginInput) => Promise<string | null>
  loginVeloPlay: () => Promise<string | null>
  logout: () => Promise<void>
}

export function useSession(): SessionState {
  const [auth, setAuth] = useState<AuthInfo | null>(null)
  const [booting, setBooting] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<XtreamCredentials | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const savedSource = getSavedSource()
      const [restoreResult, savedResult] = await Promise.all([
        savedSource === 'veloplay' ? veloPlay.restore() : xtream.restore(),
        xtream.savedCredentials()
      ])
      if (cancelled) return
      if (!restoreResult.ok) setError(restoreResult.error)
      else if (restoreResult.data) setAuth(restoreResult.data)
      if (savedResult.ok) setSaved(savedResult.data)
      setBooting(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(async (input: LoginInput): Promise<string | null> => {
    const result = await xtream.login(input)
    if (!result.ok) return result.error
    setAuth(result.data)
    return null
  }, [])

  const loginVeloPlay = useCallback(async (): Promise<string | null> => {
    const result = await veloPlay.login()
    if (!result.ok) return result.error
    setAuth(result.data)
    return null
  }, [])

  const logout = useCallback(async (): Promise<void> => {
    await xtream.logout()
    veloPlay.clear()
    const savedResult = await xtream.savedCredentials()
    if (savedResult.ok) setSaved(savedResult.data)
    setAuth(null)
  }, [])

  return { auth, booting, error, saved, login, loginVeloPlay, logout }
}
