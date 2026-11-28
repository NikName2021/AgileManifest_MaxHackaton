import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@maxhub/max-ui'
import { Link } from 'react-router-dom'
import { Loading } from '../features/candidate/ui'
import { useSession } from '../features/session/context'
import {
  portalError,
  skipReasons,
  type CompanyPreview,
  type ImportResult,
  type TrudvsemRepository,
} from '../features/trudvsem/api'
import { formatSalary } from '../features/vacancies/model'
import { ApiError } from '../shared/api/client'
import { useResourceClient } from '../shared/api/useResource'
import { Input } from '../shared/ui/Input'
import '../features/trudvsem/trudvsem.css'

export function TrudvsemImportPage() {
  const { trudvsem } = useSession()
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Импорт вакансий</h1>
          <p>Найдите вакансии своей компании на «Работе России» и сохраните их как черновики.</p>
        </div>
      </div>
      {trudvsem ? (
        <CompanyImport api={trudvsem} />
      ) : (
        <p>Импорт доступен в кабинете работодателя в MAX.</p>
      )}
    </>
  )
}

function CompanyImport({ api }: { api: TrudvsemRepository }) {
  const [company, setCompany] = useState('')
  const [preview, setPreview] = useState<CompanyPreview>()
  const [selected, setSelected] = useState<string[]>([])
  const [result, setResult] = useState<ImportResult>()
  const [busy, setBusy] = useState<'search' | 'import' | null>(null)
  const [error, setError] = useState('')
  const [fieldError, setFieldError] = useState('')
  const searchRequest = useRef<AbortController | null>(null)
  const client = useResourceClient()
  useEffect(() => () => searchRequest.current?.abort(), [])

  async function search(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const id = company.replace(/\s/g, '')
    if (id && !/^(?:\d{10}|\d{12}|\d{13}|\d{15})$/.test(id)) {
      setFieldError('ИНН содержит 10 или 12 цифр, ОГРН — 13 или 15.')
      return
    }
    setPreview(undefined)
    setResult(undefined)
    setFieldError('')
    setError('')
    setBusy('search')
    const controller = new AbortController()
    searchRequest.current = controller
    try {
      const data = await api.preview(id || undefined, controller.signal)
      if (controller.signal.aborted) return
      setCompany(id || data.company?.inn || data.company?.ogrn || '')
      setPreview(data)
      setSelected(
        data.items.filter((item) => item.importedVacancyId === null).map((item) => item.externalId),
      )
    } catch (cause) {
      if (controller.signal.aborted) return
      if (cause instanceof ApiError && cause.status === 400 && cause.fields.includes('company')) {
        setFieldError(
          id ? 'Проверьте ИНН или ОГРН.' : 'Для первого поиска введите ИНН или ОГРН компании.',
        )
      } else setError(portalError(cause))
    } finally {
      if (!controller.signal.aborted) setBusy(null)
    }
  }

  async function importDrafts() {
    if (busy || !preview || !selected.length) return
    setBusy('import')
    setError('')
    try {
      setResult(await api.importDrafts(company || undefined, selected))
    } catch (cause) {
      // A lost response may follow a partial or complete write. Reconcile with a fresh preview.
      setPreview(undefined)
      setError(portalError(cause) + ' Повторите поиск, чтобы увидеть уже созданные черновики.')
    } finally {
      void client.invalidateQueries({ queryKey: ['resource', 'employer:vacancies'], exact: true })
      setBusy(null)
    }
  }

  const available = preview?.items.filter((item) => item.importedVacancyId === null) ?? []
  const titles = new Map(preview?.items.map((item) => [item.externalId, item.title]))
  return (
    <div className="portal-import" data-refresh-lock={!!busy}>
      <form className="settings-panel portal-stack" onSubmit={search}>
        <label htmlFor="portal-company">
          <strong>ИНН или ОГРН компании</strong>
        </label>
        <Input
          id="portal-company"
          inputMode="numeric"
          value={company}
          disabled={!!busy}
          aria-invalid={!!fieldError}
          aria-describedby={fieldError ? 'portal-company-error' : 'portal-company-hint'}
          onChange={(event) => {
            setCompany(event.target.value)
            setPreview(undefined)
            setResult(undefined)
            setFieldError('')
            setError('')
          }}
        />
        <small id="portal-company-hint" className="field-hint">
          После первого импорта можно оставить поле пустым и искать по сохранённому ИНН.
        </small>
        {fieldError && (
          <p className="field-error" role="alert" id="portal-company-error">
            {fieldError}
          </p>
        )}
        <Button type="submit" variant="secondary" disabled={!!busy}>
          Найти вакансии
        </Button>
      </form>
      {busy === 'search' && (
        <Loading label="Ищем вакансии на портале. Это может занять до полуминуты…" />
      )}
      {error && (
        <p className="vacancy-notice is-error" role="alert">
          {error}
        </p>
      )}
      {result ? (
        <section className="settings-panel portal-stack">
          <h2>Результат импорта</h2>
          <p role="status">
            Создано черновиков: {result.created.length}. Пропущено: {result.skipped.length}.
          </p>
          {!!result.created.length && (
            <ul className="portal-list">
              {result.created.map((item) => (
                <li key={item.id}>
                  <Link className="text-link" to={`/vacancies/${item.id}/edit`}>
                    {item.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {!!result.skipped.length && (
            <ul className="portal-list">
              {result.skipped.map((item) => (
                <li key={item.externalId}>
                  {titles.get(item.externalId) ?? item.externalId} · {skipReasons[item.reason]}
                </li>
              ))}
            </ul>
          )}
          <Link className="text-link" to="/vacancies?status=draft">
            К черновикам
          </Link>
        </section>
      ) : (
        preview && (
          <section className="settings-panel portal-stack" aria-label="Вакансии с портала">
            <h2>{preview.company?.name || 'Вакансии на портале'}</h2>
            {preview.items.length === 0 ? (
              <p role="status">По этому ИНН или ОГРН вакансий для импорта не найдено.</p>
            ) : (
              <>
                <p>
                  Найдено вакансий: {preview.items.length}. Доступно для импорта: {available.length}
                  .
                </p>
                {available.length > 0 && (
                  <label className="portal-choice">
                    <input
                      type="checkbox"
                      disabled={!!busy}
                      checked={selected.length === available.length}
                      ref={(input) => {
                        if (input)
                          input.indeterminate =
                            selected.length > 0 && selected.length < available.length
                      }}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked ? available.map((item) => item.externalId) : [],
                        )
                      }
                    />
                    Выбрать все доступные
                  </label>
                )}
                <ul className="portal-list">
                  {preview.items.map((item) => (
                    <li key={item.externalId}>
                      <label className="portal-choice">
                        <input
                          type="checkbox"
                          aria-label={item.title}
                          checked={selected.includes(item.externalId)}
                          disabled={!!busy || item.importedVacancyId !== null}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, item.externalId]
                                : selected.filter((id) => id !== item.externalId),
                            )
                          }
                        />
                        <span>
                          <strong>{item.title}</strong>
                          <small>
                            {[
                              item.region,
                              item.category,
                              formatSalary(item.salaryMin, item.salaryMax),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        </span>
                      </label>
                      {item.importedVacancyId !== null && (
                        <Link className="text-link" to={`/vacancies/${item.importedVacancyId}`}>
                          Уже в ваших вакансиях
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
                {available.length > 0 && (
                  <Button
                    className="primary-button"
                    disabled={!!busy || selected.length === 0}
                    onClick={() => void importDrafts()}
                  >
                    {busy === 'import'
                      ? 'Создаём черновики…'
                      : `Создать черновики · ${selected.length}`}
                  </Button>
                )}
                {busy === 'import' && <Loading label="Получаем данные и создаём черновики…" />}
              </>
            )}
          </section>
        )
      )}
    </div>
  )
}
