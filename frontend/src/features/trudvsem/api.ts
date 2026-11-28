import { ApiError, authenticatedRequest } from '../../shared/api/client'
import { authUrl } from '../session/auth'

export interface PortalVacancy {
  externalId: string
  title: string
  region: string
  category: string
  salaryMin: number | null
  salaryMax: number | null
  importedVacancyId: number | null
}

export interface CompanyPreview {
  company: { name: string | null; inn: string | null; ogrn: string | null } | null
  items: PortalVacancy[]
}

export const skipReasons = {
  already_imported: 'Уже в ваших вакансиях',
  not_found: 'Вакансия больше не найдена на портале',
  invalid: 'Данные вакансии не подходят для импорта',
} as const

export interface ImportResult {
  created: { id: number; title: string }[]
  skipped: { externalId: string; reason: keyof typeof skipReasons }[]
}

export type InboundEmail = { enabled: true; address: string } | { enabled: false; address: null }

export interface TrudvsemRepository {
  preview(company?: string, signal?: AbortSignal): Promise<CompanyPreview>
  importDrafts(company: string | undefined, ids: string[]): Promise<ImportResult>
  inboundEmail(signal?: AbortSignal): Promise<InboundEmail>
  rotateEmail(): Promise<InboundEmail>
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError('contract')
  return value as Record<string, unknown>
}

function string(value: unknown) {
  if (typeof value !== 'string') throw new ApiError('contract')
  return value
}

function integer(value: unknown, minimum: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum)
    throw new ApiError('contract')
  return value
}

function parsePreview(body: unknown): CompanyPreview {
  const data = record(body)
  const company = data.company === null ? null : record(data.company)
  if (!Array.isArray(data.items)) throw new ApiError('contract')
  return {
    company: company && {
      name: company.name == null ? null : string(company.name),
      inn: company.inn == null ? null : string(company.inn),
      ogrn: company.ogrn == null ? null : string(company.ogrn),
    },
    items: data.items.map((raw: unknown) => {
      const item = record(raw)
      return {
        externalId: string(item.externalId),
        title: string(item.title),
        category: string(item.category),
        region: string(item.region),
        salaryMin: item.salaryMin === null ? null : integer(item.salaryMin, 0),
        salaryMax: item.salaryMax === null ? null : integer(item.salaryMax, 0),
        importedVacancyId:
          item.importedVacancyId === null ? null : integer(item.importedVacancyId, 1),
      }
    }),
  }
}

function parseImport(body: unknown): ImportResult {
  const data = record(body)
  if (!Array.isArray(data.created) || !Array.isArray(data.skipped)) throw new ApiError('contract')
  return {
    created: data.created.map((raw: unknown) => {
      const item = record(raw)
      return { id: integer(item.id, 1), title: string(item.title) }
    }),
    skipped: data.skipped.map((raw: unknown) => {
      const item = record(raw)
      if (typeof item.reason !== 'string' || !Object.hasOwn(skipReasons, item.reason))
        throw new ApiError('contract')
      return {
        externalId: string(item.externalId),
        reason: item.reason as keyof typeof skipReasons,
      }
    }),
  }
}

function parseEmail(body: unknown): InboundEmail {
  const data = record(body)
  if (data.enabled === false && data.address === null) return { enabled: false, address: null }
  if (data.enabled === true && typeof data.address === 'string' && data.address.trim())
    return { enabled: true, address: data.address }
  throw new ApiError('contract')
}

export function createTrudvsemRepository(
  base: string,
  token: string,
  expire: () => void,
): TrudvsemRepository {
  const root = authUrl(base, '/api', import.meta.env.PROD)
  const send = authenticatedRequest(token, expire)
  // The portal can take 25 seconds before the backend starts writing drafts.
  const portal = authenticatedRequest(token, expire, 60000)
  return {
    async preview(company, signal) {
      const query = company ? '?' + new URLSearchParams({ company }) : ''
      return parsePreview(await portal(root + '/trudvsem/company-vacancies' + query, { signal }))
    },
    async importDrafts(company, ids) {
      if (!ids.length || ids.length > 50) throw new ApiError('contract')
      return parseImport(
        await portal(root + '/vacancies/import/trudvsem', {
          method: 'POST',
          body: JSON.stringify({ company, ids }),
        }),
      )
    },
    async inboundEmail(signal) {
      return parseEmail(await send(root + '/me/inbound-email', { signal }))
    },
    async rotateEmail() {
      return parseEmail(await send(root + '/me/inbound-email/rotate', { method: 'POST' }))
    },
  }
}

export function portalError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'Интеграция с «Работой России» пока недоступна на сервере.'
    if (error.status === 502) return 'Портал «Работа России» не ответил. Попробуйте ещё раз.'
    if (error.kind === 'unauthorized')
      return 'Сессия завершилась. Откройте приложение заново из MAX.'
    if (error.kind === 'network')
      return 'Не удалось получить ответ. Проверьте подключение и повторите запрос.'
  }
  return 'Не удалось получить данные интеграции. Попробуйте ещё раз.'
}
