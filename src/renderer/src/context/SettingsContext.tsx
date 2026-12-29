import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import { xtream } from '../services/xtream'

interface SettingsValue {
  externalPlayer: string | null
  hasExternalPlayer: boolean
  saveExternalPlayer: (path: string) => Promise<void>
  chooseExternalPlayer: () => Promise<string | null>
}

const SettingsContext = createContext<SettingsValue>({
  externalPlayer: null,
  hasExternalPlayer: false,
  saveExternalPlayer: async () => {},
  chooseExternalPlayer: async () => null
})

export function useSettings(): SettingsValue {
  return useContext(SettingsContext)
}

export function SettingsProvider({ children }: { children: ReactNode }): JSX.Element {
  const [externalPlayer, setExternalPlayer] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const result = await xtream.settings()
      if (cancelled) return
      if (result.ok) setExternalPlayer(result.data.externalPlayer)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const saveExternalPlayer = useCallback(async (path: string): Promise<void> => {
    const result = await xtream.setExternalPlayer(path)
    if (result.ok) setExternalPlayer(result.data.externalPlayer)
  }, [])

  const chooseExternalPlayer = useCallback(async (): Promise<string | null> => {
    const result = await xtream.chooseExternalPlayer()
    if (!result.ok) return null
    setExternalPlayer(result.data.externalPlayer)
    return result.data.externalPlayer
  }, [])

  const value = useMemo<SettingsValue>(
    () => ({
      externalPlayer,
      hasExternalPlayer: Boolean(externalPlayer),
      saveExternalPlayer,
      chooseExternalPlayer
    }),
    [externalPlayer, saveExternalPlayer, chooseExternalPlayer]
  )

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}
