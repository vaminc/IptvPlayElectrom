import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode
} from 'react'

type ShowToast = (message: string) => void

const TOAST_DURATION_MS = 4500
const MAX_QUEUE = 5

const ToastContext = createContext<ShowToast>(() => {})

export function useToast(): ShowToast {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const [queue, setQueue] = useState<string[]>([])

  // Várias chamadas falham juntas no boot; enfileirar evita que só a última
  // mensagem apareça.
  const show = useCallback((message: string) => {
    setQueue((current) => {
      if (current[current.length - 1] === message) return current
      const next = [...current, message]
      return next.length > MAX_QUEUE ? next.slice(next.length - MAX_QUEUE) : next
    })
  }, [])

  useEffect(() => {
    if (queue.length === 0) return
    const timer = window.setTimeout(() => {
      setQueue((current) => current.slice(1))
    }, TOAST_DURATION_MS)

    return () => window.clearTimeout(timer)
  }, [queue])

  const message = queue[0] ?? null

  return (
    <ToastContext.Provider value={show}>
      {children}
      {message ? (
        <div className="toast" role="status">
          {message}
        </div>
      ) : null}
    </ToastContext.Provider>
  )
}
