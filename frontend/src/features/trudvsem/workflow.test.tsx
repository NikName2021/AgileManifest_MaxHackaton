import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { TrudvsemImportPage } from '../../pages/TrudvsemImportPage'
import { createPreviewSession } from '../../mocks/session'
import { SessionContext } from '../session/context'
import { InboundEmailDialog } from './InboundEmailDialog'
import { createTrudvsemRepository } from './api'

const base = 'https://season.example/api'
const api = createTrudvsemRepository('https://season.example', 'test-token', () => {})
const inn = '0101234567'
const job = {
  externalId: 'aaaaaaaa',
  title: 'Бариста',
  region: 'Краснодарский край',
  category: 'Общепит',
  salaryMin: 45000,
  salaryMax: null,
  importedVacancyId: null,
}
function renderImport() {
  render(
    <MemoryRouter>
      <SessionContext value={{ ...createPreviewSession(), trudvsem: api }}>
        <TrudvsemImportPage />
      </SessionContext>
    </MemoryRouter>,
  )
}
function renderEmail() {
  // jsdom does not implement the native dialog methods.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value() {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value() {
        this.open = false
      },
    },
  })
  render(<InboundEmailDialog api={api} onClose={() => {}} />)
}
function search() {
  fireEvent.click(screen.getByRole('button', { name: 'Найти вакансии' }))
}
function changeCompany(value: string) {
  fireEvent.change(screen.getByLabelText('ИНН или ОГРН компании'), { target: { value } })
}

it('searches the portal, excludes existing vacancies and submits only checked IDs for draft creation', async () => {
  let finish!: (response: Response) => void
  const fetch = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve
        }),
    )
    .mockResolvedValueOnce(
      Response.json(
        {
          created: [{ id: 71, title: job.title, badges: ['shifts'] }],
          skipped: [{ externalId: 'bbbbbbbb', reason: 'already_imported' }],
        },
        { status: 201 },
      ),
    )
  vi.stubGlobal('fetch', fetch)
  renderImport()
  changeCompany(inn)
  search()
  expect(screen.getByRole('status', { name: /Ищем вакансии/ })).toBeVisible()
  expect(fetch).toHaveBeenCalledWith(
    base + '/trudvsem/company-vacancies?company=' + inn,
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
    }),
  )
  await act(async () =>
    finish(
      Response.json({
        company: { name: 'Кафе', inn, ogrn: null },
        items: [
          job,
          { ...job, externalId: 'bbbbbbbb', title: 'Повар' },
          { ...job, externalId: 'cccccccc', title: 'Кондитер', importedVacancyId: 20 },
          { ...job, externalId: 'dddddddd', title: 'Официант' },
        ],
      }),
    ),
  )
  expect(screen.getByRole('checkbox', { name: 'Кондитер' })).toBeDisabled()
  expect(screen.getByRole('link', { name: 'Уже в ваших вакансиях' })).toHaveAttribute(
    'href',
    '/vacancies/20',
  )
  fireEvent.click(screen.getByRole('checkbox', { name: 'Официант' }))
  fireEvent.click(screen.getByRole('button', { name: 'Создать черновики · 2' }))
  expect(await screen.findByText('Создано черновиков: 1. Пропущено: 1.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Бариста' })).toHaveAttribute(
    'href',
    '/vacancies/71/edit',
  )
  expect(screen.getByText('Повар · Уже в ваших вакансиях')).toBeVisible()
  expect(fetch).toHaveBeenLastCalledWith(
    base + '/vacancies/import/trudvsem',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ company: inn, ids: ['aaaaaaaa', 'bbbbbbbb'] }),
    }),
  )
})

it('uses the server-saved identifier and requires a fresh preview after an uncertain write', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ company: { inn }, items: [job] }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(
      Response.json({ company: { inn }, items: [{ ...job, importedVacancyId: 8 }] }),
    )
  vi.stubGlobal('fetch', fetch)
  renderImport()
  changeCompany('123')
  search()
  expect(fetch).not.toHaveBeenCalled()
  changeCompany('')
  search()
  expect(fetch).toHaveBeenCalledWith(base + '/trudvsem/company-vacancies', expect.anything())
  fireEvent.click(await screen.findByRole('button', { name: 'Создать черновики · 1' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Повторите поиск')
  expect(screen.queryByRole('button', { name: /Создать черновики/ })).toBeNull()
  search()
  expect(await screen.findByRole('checkbox', { name: 'Бариста' })).toBeDisabled()
})

it('rotates the inbound address only after confirmation and copies the current one', async () => {
  const old = 'old@in.example.org',
    next = 'new@in.example.org'
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ enabled: true, address: old }))
    .mockResolvedValueOnce(Response.json({ enabled: true, address: next }))
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  vi.stubGlobal('fetch', fetch)
  renderEmail()
  await screen.findByText(old)
  fireEvent.click(screen.getByRole('button', { name: 'Сменить адрес' }))
  fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
  expect(fetch).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Сменить адрес' }))
  fireEvent.click(screen.getByRole('button', { name: 'Заменить адрес' }))
  expect(await screen.findByText(next)).toBeVisible()
  expect(screen.queryByText(old)).toBeNull()
  expect(fetch).toHaveBeenLastCalledWith(
    base + '/me/inbound-email/rotate',
    expect.objectContaining({ method: 'POST' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Скопировать адрес' }))
  await screen.findByText('Адрес скопирован.')
  expect(writeText).toHaveBeenCalledWith(next)
})

it('shows the disabled mail state without copy or rotate actions', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ enabled: false, address: null })),
  )
  renderEmail()
  await screen.findByText(/Приём писем пока не подключён/)
  expect(screen.queryByRole('button', { name: 'Сменить адрес' })).toBeNull()
})
