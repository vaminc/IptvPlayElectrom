import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'

export function openInExternalPlayer(url: string, playerPath: string | null): void {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('URL de stream inválida.')
  }

  if (!playerPath) {
    throw new Error('Nenhum player externo configurado. Defina o caminho do mpv ou VLC nas configurações.')
  }

  if (!isAbsolute(playerPath)) {
    throw new Error('O player externo precisa ser um caminho completo.')
  }

  if (!existsSync(playerPath)) {
    throw new Error(`Player externo não encontrado: ${playerPath}`)
  }

  if (statSync(playerPath).isDirectory()) {
    throw new Error('O caminho configurado aponta para uma pasta, não para um executável.')
  }

  const child = spawn(playerPath, [url], {
    detached: true,
    stdio: 'ignore'
  })

  child.on('error', () => {
    /* erro de spawn assíncrono: não derruba o app */
  })
  child.unref()
}
