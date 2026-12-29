import { useEffect, useRef, useState } from 'react'
import type { EpgListing } from '@shared/types'
import { xtream } from '../services/xtream'

interface EpgState {
  listings: EpgListing[]
  loading: boolean
}

export function useEpg(
  streamId: number | string | null,
  onError: (message: string) => void,
  enabled = true
): EpgState {
  const [listings, setListings] = useState<EpgListing[]>([])
  const [loading, setLoading] = useState(false)
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  useEffect(() => {
    if (streamId === null || !enabled) {
      setListings([])
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)

    ;(async () => {
      const result = await xtream.shortEpg(streamId, 12)
      if (cancelled) return
      setLoading(false)
      if (result.ok) setListings(result.data)
      else {
        setListings([])
        onErrorRef.current(result.error)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [streamId, enabled])

  return { listings, loading }
}
