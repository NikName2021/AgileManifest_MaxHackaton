import { useState } from 'react'
import { Button } from '@maxhub/max-ui'
import { useResource } from '../../shared/api/useResource'
import { Modal } from '../../shared/ui/Modal'
import { Loading } from '../candidate/ui'
import { portalError, type TrudvsemRepository } from './api'

export function InboundEmailDialog({
  api,
  onClose,
}: {
  api: TrudvsemRepository
  onClose: () => void
}) {
  const email = useResource(api.inboundEmail, 'employer:inbound-email')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const data = email.result.state === 'ready' ? email.result.data : null

  async function rotate() {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      email.replace(await api.rotateEmail())
      setNotice('Адрес обновлён. Замените его в настройках пересылки.')
    } catch {
      // A request can succeed even if the response is lost. Do not offer the old address.
      setUncertain(true)
      const actual = await email.refetch()
      setUncertain(actual.isError)
      if (!actual.isError)
        setNotice(
          actual.data?.address === data?.address
            ? 'Адрес остался прежним. Можно повторить замену.'
            : 'Получен актуальный адрес. Проверьте настройки пересылки.',
        )
    } finally {
      setConfirm(false)
      setBusy(false)
    }
  }
  async function checkAddress() {
    setBusy(true)
    try {
      setUncertain((await email.refetch()).isError)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="Отклики с «Работы России»"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <div className="portal-stack" data-refresh-lock={busy}>
        {uncertain || email.refreshError ? (
          <>
            <p role="alert">Не удалось проверить текущий адрес для пересылки.</p>
            <Button variant="secondary" disabled={busy} onClick={() => void checkAddress()}>
              Проверить адрес
            </Button>
          </>
        ) : email.result.state === 'error' ? (
          <>
            <p role="alert">{portalError(email.result.error)}</p>
            <Button variant="secondary" onClick={email.reload}>
              Повторить
            </Button>
          </>
        ) : !data ? (
          <Loading label="Получаем адрес для откликов…" />
        ) : data.enabled ? (
          <>
            <p>
              Настройте в своей почте автоматическую пересылку уведомлений об откликах с «Работы
              России» на этот адрес. Если портал позволяет, укажите адрес прямо в настройках
              уведомлений.
            </p>
            <p className="portal-address">{data.address}</p>
            <p>Письма по вашим вакансиям появятся в «Откликах» с пометкой «Работа России».</p>
            {confirm ? (
              <>
                <p>
                  Заменить адрес? Старый перестанет принимать письма. Новый адрес потребуется
                  указать в пересылке.
                </p>
                <div className="portal-actions">
                  <Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>
                    Отмена
                  </Button>
                  <Button className="primary-button" disabled={busy} onClick={() => void rotate()}>
                    {busy ? 'Меняем адрес…' : 'Заменить адрес'}
                  </Button>
                </div>
              </>
            ) : (
              <div className="portal-actions">
                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(data.address)
                      setNotice('Адрес скопирован.')
                    } catch {
                      setNotice('Выделите адрес и скопируйте его вручную.')
                    }
                  }}
                >
                  Скопировать адрес
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setNotice('')
                    setConfirm(true)
                  }}
                >
                  Сменить адрес
                </Button>
              </div>
            )}
          </>
        ) : (
          <p>Приём писем пока не подключён. Адрес появится после настройки почтового шлюза.</p>
        )}
        {notice && <p role="status">{notice}</p>}
      </div>
    </Modal>
  )
}
