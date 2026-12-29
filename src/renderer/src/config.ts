export const APP_NAME = 'IPTV Electrom'

export type SocialNetwork = 'instagram' | 'youtube' | 'telegram' | 'github'

export interface SocialLink {
  id: SocialNetwork
  label: string
  href: string
}

export const SOCIAL_LINKS: SocialLink[] = [
  { id: 'instagram', label: 'Instagram', href: '#' },
  { id: 'youtube', label: 'YouTube', href: '#' },
  { id: 'telegram', label: 'Telegram', href: '#' },
  { id: 'github', label: 'GitHub', href: '#' }
]
