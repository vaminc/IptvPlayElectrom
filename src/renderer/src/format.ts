import type { EpgListing } from '@shared/types'

export function toDate(timestamp: string | number | null | undefined): Date | null {
  if (timestamp === null || timestamp === undefined || timestamp === '') return null
  const value = Number(timestamp)
  if (!Number.isFinite(value) || value <= 0) return null
  return new Date(value * 1000)
}

export function formatTime(timestamp: string | number): string {
  const date = toDate(timestamp)
  if (!date) return '--:--'
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export function formatDate(timestamp: string | number | null | undefined): string {
  const date = toDate(timestamp)
  if (!date) return 'Ilimitado'
  return date.toLocaleDateString('pt-BR')
}

export function isLive(listing: EpgListing, now: number): boolean {
  const start = Number(listing.start_timestamp)
  const stop = Number(listing.stop_timestamp)
  if (!Number.isFinite(start) || !Number.isFinite(stop)) return false
  return now >= start && now < stop
}

export function cleanText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}
