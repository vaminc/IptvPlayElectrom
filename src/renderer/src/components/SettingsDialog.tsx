import { useEffect, useState } from 'react'
import { useSettings } from '../context/SettingsContext'

interface SettingsDialogProps {
  open: boolean
  onClose: () => void
  onSaved: (message: string) => void
}

export default function SettingsDialog({
  open,
  onClose,
  onSaved
}: SettingsDialogProps): JSX.Element | null {
  const { externalPlayer, saveExternalPlayer, chooseExternalPlayer } = useSettings()
  const [player, setPlayer] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) setPlayer(externalPlayer ?? '')
  }, [open, externalPlayer])

  if (!open) return null

  async function choose(): Promise<void> {
    setBusy(true)
    const path = await chooseExternalPlayer()
    setBusy(false)
    if (path !== null) {
      setPlayer(path)
      onSaved('Player externo atualizado.')
    }
  }

  async function save(): Promise<void> {
    setBusy(true)
    await saveExternalPlayer(player.trim())
    setBusy(false)
    onSaved('Configurações salvas.')
    onClose()
  }

  return (
    <div className="modal-overlay" onClick={onClose} role="presentation">
      <div
        className="modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <h2>Configurações</h2>

        <label className="field">
          <span>Player externo (mpv/VLC)</span>
          <input
            type="text"
            value={player}
            onChange={(event) => setPlayer(event.target.value)}
            placeholder="C:\Program Files\mpv\mpv.exe"
            spellCheck={false}
          />
        </label>

        <p className="modal-hint">
          Usado como fallback quando o codec do conteúdo não é suportado no app (ex.: HEVC ou
          áudio AC3).
        </p>

        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" onClick={choose} disabled={busy}>
            Escolher arquivo…
          </button>
          <div className="modal-actions-right">
            <button className="btn btn-outline" type="button" onClick={onClose} disabled={busy}>
              Cancelar
            </button>
            <button className="btn btn-primary" type="button" onClick={save} disabled={busy}>
              Salvar
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
