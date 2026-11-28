import type { Vacancy } from '../../entities/hiring'
import { ApiError, authenticatedRequest } from '../../shared/api/client'
import { authUrl } from '../session/auth'
import { fetchPoster } from '../poster/api'
import { parseBadges } from '../badges/api'

export interface VacancyInput {
  badges?: string[]
  headcount?: number | null
  student_friendly?: boolean
  title: string
  region_code: string
  category: string
  schedule: Vacancy['schedule']
  salary_min: number | null
  salary_max: number | null
  description: string | null
  contact_info: string | null
}

export interface VacancyRepository {
  poster?(id: number, signal?: AbortSignal): Promise<Blob>
  list(signal?: AbortSignal): Promise<Vacancy[]>
  get(id: number, signal?: AbortSignal): Promise<Vacancy>
  create(input: VacancyInput): Promise<Vacancy>
  update(id: number, input: VacancyInput): Promise<Vacancy>
  publish(id: number): Promise<Vacancy>
  close(id: number): Promise<Vacancy>
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}
function salary(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
}
function applyUrl(value: unknown): string | null | undefined {
  if (value == null) return value as null | undefined
  if (typeof value !== 'string') throw new ApiError('contract')
  try {
    const url = new URL(value)
    if (
      !['https://max.ru', 'https://web.max.ru'].includes(url.origin) ||
      url.username ||
      url.password
    )
      throw new Error()
    return url.href
  } catch {
    throw new ApiError('contract')
  }
}
export function parseVacancy(value: unknown): Vacancy {
  if (!value || typeof value !== 'object') throw new ApiError('contract')
  const v = value as Record<string, unknown>
  if (
    v.headcount !== undefined &&
    v.headcount !== null &&
    (typeof v.headcount !== 'number' ||
      !Number.isInteger(v.headcount) ||
      v.headcount < 1 ||
      v.headcount > 1000)
  )
    throw new ApiError('contract')
  if (
    typeof v.id !== 'number' ||
    !Number.isSafeInteger(v.id) ||
    v.id <= 0 ||
    typeof v.title !== 'string' ||
    !v.title.trim() ||
    typeof v.regionCode !== 'string' ||
    typeof v.category !== 'string' ||
    !['seasonal', 'temporary', 'permanent'].includes(String(v.schedule)) ||
    !['draft', 'published', 'closed'].includes(String(v.status)) ||
    !salary(v.salaryMin) ||
    !salary(v.salaryMax) ||
    (v.studentFriendly !== undefined && typeof v.studentFriendly !== 'boolean') ||
    (v.externalSource !== undefined && !nullableString(v.externalSource)) ||
    !nullableString(v.description) ||
    !nullableString(v.contactInfo) ||
    !nullableString(v.cardMessageId) ||
    typeof v.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(v.createdAt))
  )
    throw new ApiError('contract')
  return {
    ...(v.headcount !== undefined ? { headcount: v.headcount as number | null } : {}),
    id: v.id,
    ...(v.externalSource !== undefined ? { externalSource: v.externalSource } : {}),
    title: v.title,
    regionCode: v.regionCode,
    category: v.category,
    categoryDetail:
      v.categoryDetail == null
        ? null
        : nullableString(v.categoryDetail)
          ? v.categoryDetail
          : (() => {
              throw new ApiError('contract')
            })(),
    schedule: v.schedule as Vacancy['schedule'],
    status: v.status as Vacancy['status'],
    salaryMin: v.salaryMin,
    salaryMax: v.salaryMax,
    description: v.description,
    contactInfo: v.contactInfo,
    cardMessageId: v.cardMessageId,
    createdAt: v.createdAt,
    studentFriendly: v.studentFriendly as boolean | undefined,
    badges: v.badges === undefined ? undefined : parseBadges(v.badges),
    applyUrl: applyUrl(v.applyUrl),
  }
}

export function createVacancyRepository(
  base: string,
  token: string,
  onUnauthorized: () => void,
): VacancyRepository {
  const endpoint = authUrl(base, '/api/vacancies', import.meta.env.PROD)
  const send = authenticatedRequest(token, onUnauthorized)
  const request = (path: string, options?: RequestInit) => send(endpoint + path, options)
  function idPath(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new ApiError('contract')
    return `/${id}`
  }
  return {
    poster: (id, signal) => fetchPoster(base, token, onUnauthorized, id, signal),
    async list(signal) {
      const body = await request('', { signal })
      if (!Array.isArray(body)) throw new ApiError('contract')
      return body.map(parseVacancy)
    },
    async get(id, signal) {
      return parseVacancy(await request(idPath(id), { signal }))
    },
    async create(input) {
      return parseVacancy(await request('', { method: 'POST', body: JSON.stringify(input) }))
    },
    async update(id, input) {
      return parseVacancy(
        await request(idPath(id), { method: 'PATCH', body: JSON.stringify(input) }),
      )
    },
    async publish(id) {
      return parseVacancy(await request(`${idPath(id)}/publish`, { method: 'POST' }))
    },
    async close(id) {
      return parseVacancy(await request(`${idPath(id)}/close`, { method: 'POST' }))
    },
  }
}
