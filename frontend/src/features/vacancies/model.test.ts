import { describe, expect, it } from 'vitest'
import { cardTextLength, errorText, formValues, formatSalary, validateForm } from './model'
import { ApiError } from '../../shared/api/client'
import type { Vacancy } from '../../entities/hiring'

describe('vacancy form validation', () => {
  it('requires an explicit category and keeps legacy Other as a catalog selection', () => {
    const result = validateForm({ ...formValues(), title: 'Повар' })
    expect(result.errors.category).toBeTruthy()
    expect(result.input.category).not.toBe('Другое')
    expect(
      formValues({ category: 'Другое', categoryDetail: 'Ремонт обуви' } as Vacancy).category,
    ).toBe('Другое')
  })
  it('accepts a crew target and refuses zero, fractions and excessive targets', () => {
    for (const headcount of ['0', '-1', '1.5', '1001'])
      expect(
        validateForm({ ...formValues(), title: 'Сборщик', headcount }).errors.headcount,
      ).toBeTruthy()
    expect(
      validateForm({ ...formValues(), title: 'Сборщик', headcount: '15' }).input.headcount,
    ).toBe(15)
    expect(formValues({ headcount: 15 } as Vacancy).headcount).toBe('15')
  })
  it('distinguishes missing bot chat from a conflict and unknown card delivery', () => {
    expect(errorText(new ApiError('server', 409, 'employer_chat_missing'))).toContain(
      'Сначала начните личный чат',
    )
    expect(errorText(new ApiError('server', 502, 'card_delivery_unknown'))).toContain(
      'Она могла прийти в чат',
    )
    expect(errorText(new ApiError('server', 409, 'conflict'))).toContain(
      'Статус вакансии уже изменился',
    )
  })
  it('rejects a blank title, decimals, negative and overflowing salaries', () => {
    for (const value of ['-1', '1.5', '1e4', '2147483648', 'abc']) {
      expect(
        validateForm({ ...formValues(), title: ' ', salary_min: value }).errors,
      ).toHaveProperty('salary_min')
    }
    expect(validateForm(formValues()).errors.title).toBeTruthy()
  })
  it('trims text, normalizes spaces and sends null for an empty boundary', () => {
    const { input, errors } = validateForm({
      ...formValues(),
      title: ' Повар ',
      category: 'Общепит',
      salary_min: '50 000',
      contact_info: ' @ivan_max ',
    })
    expect(errors).toEqual({})
    expect(input).toMatchObject({
      title: 'Повар',
      salary_min: 50000,
      salary_max: null,
      contact_info: '@ivan_max',
      description: null,
    })
  })
  it('preserves a contact imported by the portal while validating manually entered replacements', () => {
    const imported = 'hr@example.org'
    const form = { ...formValues(), title: 'Бариста', category: 'Общепит', contact_info: imported }
    expect(validateForm(form, 10, imported).errors).toEqual({})
    expect(
      validateForm({ ...form, contact_info: 'other@example.org' }, 10, imported).errors
        .contact_info,
    ).toBeTruthy()
  })
  it('keeps zero and rejects inverted ranges and long contacts', () => {
    expect(
      validateForm({ ...formValues(), title: 'Повар', salary_min: '0' }).input.salary_min,
    ).toBe(0)
    expect(
      validateForm({
        ...formValues(),
        salary_min: '200',
        salary_max: '100',
        contact_info: 'a'.repeat(301),
      }).errors,
    ).toMatchObject({ salary_max: expect.any(String), contact_info: expect.any(String) })
  })
  it('formats one-sided salaries without inventing a period', () => {
    expect(formatSalary(null, null)).toBe('По договорённости')
    expect(formatSalary(0, null)).toBe('от 0 ₽')
    expect(formatSalary(null, 50000)).toMatch(/^до 50\s000 ₽$/)
    expect(formatSalary(50000, 50000)).toMatch(/^50\s000 ₽$/)
  })
  it('counts the complete escaped MAX card rather than just its description', () => {
    const v: Vacancy = {
      id: 1,
      title: 'Повар',
      regionCode: 'Тула',
      category: 'general',
      schedule: 'seasonal',
      salaryMin: null,
      salaryMax: null,
      description: 'я'.repeat(3950),
      contactInfo: 'Контакт',
      status: 'draft',
      cardMessageId: null,
      createdAt: '2026-09-26',
    }
    expect(cardTextLength(v)).toBeGreaterThan(4000)
    expect(cardTextLength({ ...v, description: '*'.repeat(2000) })).toBeGreaterThan(4000)
  })
})
