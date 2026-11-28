import { CONTACT_HINT, normalizeContactList } from '../../shared/contacts'
import type { Vacancy, VacancyStatus } from '../../entities/hiring'
import type { VacancyInput } from './api'
import { ApiError } from '../../shared/api/client'
import { displayedBadges } from '../badges/api'

export const statusLabels: Record<VacancyStatus, string> = {
  draft: 'Черновик',
  published: 'Опубликована',
  closed: 'Закрыта',
}
export const scheduleLabels: Record<Vacancy['schedule'], string> = {
  seasonal: 'Сезонная работа',
  temporary: 'Временная работа',
  permanent: 'Постоянная работа',
}
export const fieldLabels = {
  badges: 'Условия и преимущества',
  headcount: 'Сколько человек нужно',
  student_friendly: 'Подходит студентам',
  title: 'Название вакансии',
  region_code: 'Город или регион',
  category: 'Сфера деятельности',
  schedule: 'Тип занятости',
  salary_min: 'Зарплата от, ₽',
  salary_max: 'Зарплата до, ₽',
  description: 'Описание работы',
  contact_info: 'Контакт для связи',
}
export type VacancyForm = Omit<
  VacancyInput,
  | 'salary_min'
  | 'salary_max'
  | 'description'
  | 'contact_info'
  | 'headcount'
  | 'student_friendly'
  | 'badges'
> & {
  badges: string
  headcount: string
  student_friendly: string
  salary_min: string
  salary_max: string
  description: string
  contact_info: string
}
export type FieldErrors = Partial<Record<keyof VacancyForm, string>>
export function formValues(v?: Vacancy): VacancyForm {
  return {
    badges:
      v?.badges
        ?.filter((b) => b.key !== 'students_ok')
        .map((b) => b.key)
        .join(',') ?? '',
    headcount: v?.headcount?.toString() ?? '',
    student_friendly:
      v?.studentFriendly || v?.badges?.some((b) => b.key === 'students_ok') ? 'yes' : '',
    title: v?.title ?? '',
    region_code: v?.regionCode ?? '',
    category: v?.category ?? '',
    schedule: v?.schedule ?? 'seasonal',
    salary_min: v?.salaryMin?.toString() ?? '',
    salary_max: v?.salaryMax?.toString() ?? '',
    description: v?.description ?? '',
    contact_info: v?.contactInfo ?? '',
  }
}
export function validateForm(
  form: VacancyForm,
  maxBadges = 10,
  importedContact?: string | null,
): { input: VacancyInput; errors: FieldErrors } {
  const errors: FieldErrors = {}
  const badges = [...new Set(form.badges.split(',').filter((key) => key && key !== 'students_ok'))]
  if (badges.length > maxBadges) errors.badges = `Не больше ${maxBadges} условий и преимуществ`
  const headcount = form.headcount.trim() ? Number(form.headcount) : null
  if (
    headcount !== null &&
    (!/^\d+$/.test(form.headcount.trim()) ||
      !Number.isInteger(headcount) ||
      headcount < 1 ||
      headcount > 1000)
  )
    errors.headcount = 'Введите целое число от 1 до 1000 или оставьте поле пустым.'
  for (const [key, limit] of Object.entries({
    title: 200,
    region_code: 100,
    category: 100,
    description: 4000,
    contact_info: 300,
  })) {
    const field = key as keyof VacancyForm
    if (form[field].trim().length > limit) errors[field] = `Не больше ${limit} символов.`
  }
  if (
    form.contact_info.trim() &&
    form.contact_info !== importedContact &&
    !errors.contact_info &&
    !normalizeContactList(form.contact_info)
  )
    errors.contact_info = `${CONTACT_HINT} До 3 контактов через запятую.`
  if (!form.title.trim()) errors.title = 'Укажите, кого вы ищете.'
  if (!form.category.trim()) errors.category = 'Выберите сферу из списка или «Другое».'
  function amount(key: 'salary_min' | 'salary_max') {
    const value = form[key].replace(/\s/g, '')
    if (!value) return null
    const number = Number(value)
    if (!/^\d+$/.test(value) || !Number.isInteger(number) || number > 10000000) {
      errors[key] = 'Введите целую сумму от 0 до 10 000 000 ₽.'
      return null
    }
    return number
  }
  const min = amount('salary_min'),
    max = amount('salary_max')
  if (min !== null && max !== null && min > max)
    errors.salary_max = 'Верхняя граница должна быть не меньше нижней.'
  return {
    errors,
    input: {
      badges,
      headcount,
      student_friendly: form.student_friendly === 'yes',
      title: form.title.trim(),
      region_code: form.region_code.trim(),
      category: form.category.trim(),
      schedule: form.schedule,
      salary_min: min,
      salary_max: max,
      description: form.description.trim() || null,
      contact_info: form.contact_info.trim() || null,
    },
  }
}
const money = new Intl.NumberFormat('ru-RU')
export function formatSalary(min: number | null, max: number | null): string {
  if (min !== null && max !== null)
    return min === max ? `${money.format(min)} ₽` : `${money.format(min)}–${money.format(max)} ₽`
  if (min !== null) return `от ${money.format(min)} ₽`
  if (max !== null) return `до ${money.format(max)} ₽`
  return 'По договорённости'
}
// Reserve room for the trust badge and the longest application link, as the server does.
// Keep in sync with backend/src/vacancies/cardText.ts.
export function cardTextLength(v: Vacancy): number {
  const escape = (text: string) => text.replace(/([\\`*_[\]()~>#+\-=|{}.!])/g, '\\$1')
  const link = `https://max.ru/${'x'.repeat(64)}?start=apply_2147483647_ch2147483647`
  const n = v.headcount ?? 0
  const word = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'человека' : 'человек'
  return [
    [`**${escape(v.title)}**`, '✓ Надёжный работодатель'],
    [
      `**${escape(formatSalary(v.salaryMin, v.salaryMax))}**`,
      escape([v.regionCode, scheduleLabels[v.schedule]].filter(Boolean).join(' · ')),
      n ? `Набор: ${n} ${word}` : '',
    ],
    [
      escape(
        displayedBadges(v.badges, v.studentFriendly)
          .map((b) => `${b.emoji} ${b.label}`)
          .join(' · '),
      ),
    ],
    [v.description ? escape(v.description) : ''],
    [`[Ссылка для отклика](${link})`],
  ]
    .map((block) => block.filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n').length
}
export function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Не удалось выполнить запрос. Попробуйте позже.'
  if (error.kind === 'unauthorized') return 'Сессия завершилась. Откройте приложение заново из MAX.'
  if (error.kind === 'forbidden')
    return 'Нет доступа к этой вакансии. Откройте список своих вакансий.'
  if (error.status === 404) return 'Вакансия не найдена. Возможно, она была удалена.'
  if (error.code === 'employer_chat_missing')
    return 'Сначала начните личный чат с ботом в MAX. Затем вернитесь в кабинет, обновите данные и подтвердите публикацию.'
  if (error.code === 'card_delivery_unknown')
    return 'MAX не подтвердил отправку карточки. Она могла прийти в чат: проверьте сообщения бота перед повторной отправкой.'
  if (error.status === 409) return 'Статус вакансии уже изменился. Проверьте её текущее состояние.'
  if (error.code === 'validation_error')
    return 'Проверьте выделенные поля. Сервис не принял эти значения.'
  if (error.code === 'upstream_error')
    return 'Сервис сообщил об ошибке отправки в MAX. Проверьте чат с ботом и актуальное состояние вакансии перед повторной попыткой.'
  if (error.kind === 'network') return 'Сервис не отвечает. Проверьте подключение к интернету.'
  if (error.kind === 'contract')
    return 'Сервис вернул неожиданный ответ. Обновите данные или попробуйте позже.'
  return 'Сервис временно недоступен. Попробуйте позже.'
}
