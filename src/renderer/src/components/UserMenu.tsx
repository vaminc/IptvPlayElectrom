import type { AuthInfo } from '@shared/types'
import { formatDate } from '../format'

interface UserMenuProps {
  auth: AuthInfo
}

function text(value: unknown): string {
  if (value === null || value === undefined) return '—'
  const result = String(value).trim()
  return result && result !== 'null' ? result : '—'
}

function formatDateTime(value: string | number | null | undefined): string {
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds <= 0) return '—'
  return new Date(seconds * 1000).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  })
}

function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="user-row">
      <span className="user-row-label">{label}</span>
      <span className="user-row-value">{value}</span>
    </div>
  )
}

export default function UserMenu({ auth }: UserMenuProps): JSX.Element {
  const { userInfo, serverInfo } = auth
  const isVeloPlay = auth.source === 'veloplay'
  const active = isVeloPlay || /active/i.test(userInfo.status)
  const formats = Array.isArray(userInfo.allowed_output_formats)
    ? userInfo.allowed_output_formats.join(', ')
    : ''

  return (
    <div className="user-popover" role="dialog" aria-label="Dados do usuário">
      <div className="user-popover-head">
        <span className="user-avatar">{auth.username.charAt(0).toUpperCase()}</span>
        <div className="user-popover-id">
          <strong>{auth.username}</strong>
          <span className={`status-pill ${active ? 'is-ok' : 'is-warn'}`}>
            {isVeloPlay ? 'Ao vivo' : userInfo.status}
          </span>
        </div>
      </div>

      {isVeloPlay ? (
        <>
          <div className="user-section-title">Fonte</div>
          <div className="user-grid">
            <Row label="Fonte" value="VeloTv" />
            <Row label="Sessão" value="Convidado" />
            <Row label="API" value={text(serverInfo?.url ?? auth.server)} />
            <Row label="Streams" value="HLS" />
          </div>
        </>
      ) : (
        <>
          <div className="user-section-title">Conta</div>
          <div className="user-grid">
            <Row label="Usuário" value={text(userInfo.username)} />
            <Row label="Autenticado" value={Number(userInfo.auth) === 1 ? 'Sim' : 'Não'} />
            <Row label="Expira em" value={userInfo.exp_date ? formatDate(userInfo.exp_date) : 'Ilimitado'} />
            <Row label="Trial" value={Number(userInfo.is_trial) === 1 ? 'Sim' : 'Não'} />
            <Row label="Conexões ativas" value={text(userInfo.active_cons)} />
            <Row label="Máx. conexões" value={text(userInfo.max_connections)} />
            <Row label="Criado em" value={formatDateTime(userInfo.created_at)} />
            {formats ? <Row label="Formatos" value={formats} /> : null}
          </div>

          <div className="user-section-title">Servidor</div>
          <div className="user-grid">
            <Row label="Host" value={text(auth.server)} />
            {serverInfo ? (
              <>
                <Row label="URL" value={text(serverInfo.url)} />
                <Row label="Hora do servidor" value={text(serverInfo.time_now)} />
                <Row label="Timestamp" value={text(serverInfo.timestamp_now)} />
              </>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
