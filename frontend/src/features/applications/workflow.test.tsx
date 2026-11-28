import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { ApplicationsPage } from '../../pages/ApplicationsPage'
import { createPreviewSession } from '../../mocks/session'
import { SessionContext, type Session } from '../session/context'
import { ApiError } from '../../shared/api/client'
import type { StatusResult } from './api'

vi.mock('@maxhub/max-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@maxhub/max-ui')>()),
  Button: ({
    children,
    asChild,
    variant,
    size,
    iconBefore,
    iconAfter,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    asChild?: boolean
    variant?: string
    size?: string
    iconBefore?: ReactNode
    iconAfter?: ReactNode
  }) => {
    void variant
    void size
    void iconBefore
    void iconAfter
    return asChild ? children : <button {...props}>{children}</button>
  },
}))
beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value() {
        this.setAttribute('open', '')
      },
    },
    close: {
      configurable: true,
      value() {
        this.removeAttribute('open')
      },
    },
  })
  HTMLElement.prototype.scrollIntoView = vi.fn()
})
function start(session: Session, path = '/applications') {
  const router = createMemoryRouter(
    [
      { path: '/applications', element: <ApplicationsPage /> },
      { path: '/vacancies/:id', element: <h1>Карточка вакансии</h1> },
    ],
    { initialEntries: [path] },
  )
  render(
    <SessionContext value={session}>
      <RouterProvider router={router} />
    </SessionContext>,
  )
  return router
}
async function seeded() {
  const session = createPreviewSession()
  await session.loadApplicationExamples!()
  return session
}
async function openFirst() {
  fireEvent.click((await screen.findAllByRole('button', { name: /Открыть отклик:/ }))[0])
  return within(screen.getByRole('dialog'))
}
function chooseStatus(value: string) {
  const labels: Record<string, string> = {
    new: 'Новый',
    contacted: 'На связи',
    invited: 'Приглашён',
    hired: 'Нанят',
    rejected: 'Отказ',
  }
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Изменить этап' })).getByRole('button', {
      name: labels[value],
    }),
  )
}

afterEach(() => vi.useRealTimers())
describe('employer applications workflow', () => {
  it('keeps a portal applicant in the funnel without offering MAX notifications or shift confirmation', async () => {
    const session = await seeded()
    const page = await session.applications.list({ limit: 20, offset: 0 })
    const external = {
      ...page.items[0],
      source: 'trudvsem',
      status: 'invited' as const,
      contact: 'candidate@example.org',
    }
    vi.spyOn(session.applications, 'list').mockResolvedValue({
      ...page,
      items: [external],
      total: 1,
    })
    const update = vi.spyOn(session.applications, 'updateStatus').mockResolvedValue({
      application: { ...external, status: 'hired' },
      notified: false,
      notification: 'no_chat',
      unchanged: false,
    })
    start(session)
    expect(await screen.findByText('Работа России')).toBeVisible()
    const dialog = await openFirst()
    expect(dialog.getByRole('link', { name: 'Написать письмо' })).toHaveAttribute(
      'href',
      'mailto:candidate@example.org',
    )
    expect(dialog.queryByRole('heading', { name: 'Выход на смену' })).toBeNull()
    chooseStatus('hired')
    expect(await dialog.findByText('Статус «Нанят» сохранён.')).toBeVisible()
    expect(update).toHaveBeenCalledWith(external.id, 'hired')
    expect(dialog.queryByText(/Попросите его нажать/)).toBeNull()
  })
  it('keeps new as a filter but never offers it as a status change', async () => {
    const session = await seeded()
    start(session, '/applications?status=new')
    const dialog = await openFirst()
    const stages = within(dialog.getByRole('group', { name: 'Изменить этап' }))
    expect(stages.queryByRole('button', { name: 'Новый' })).not.toBeInTheDocument()
    expect(stages.getAllByRole('button')).toHaveLength(4)
    chooseStatus('contacted')
    await waitFor(() =>
      expect(stages.getByRole('button', { name: 'На связи' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
    expect(stages.queryByRole('button', { name: 'Новый' })).not.toBeInTheDocument()
    const changed = await session.applications.list({ status: 'contacted', limit: 20, offset: 0 })
    await expect(
      session.applications.updateStatus(changed.items[0].id, 'new'),
    ).rejects.toMatchObject({
      kind: 'contract',
    })
  })
  it('opens vacancy details through the vacancy title in the application dialog', async () => {
    const session = await seeded()
    const page = await session.applications.list({ limit: 20, offset: 0 })
    const vacancy = page.items[0].vacancy
    const router = start(session)
    const dialog = await openFirst()
    const link = dialog.getByRole('link', { name: vacancy.title })
    expect(link).toHaveAttribute('href', `/vacancies/${vacancy.id}`)
    fireEvent.click(link)
    await screen.findByRole('heading', { name: 'Карточка вакансии' })
    expect(router.state.location.pathname).toBe(`/vacancies/${vacancy.id}`)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  it('offers separate email and profile phone actions, copies the selected contact and never changes the hiring stage', async () => {
    const session = await seeded()
    const page = await session.applications.list({ limit: 20, offset: 0 })
    const row = {
      ...page.items[0],
      contact: 'candidate@example.org',
      candidate: { ...page.items[0].candidate, phone: '+7 (900) 123-45-67' },
    }
    vi.spyOn(session.applications, 'list').mockResolvedValue({ ...page, items: [row], total: 1 })
    const update = vi.spyOn(session.applications, 'updateStatus')
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    start(session)
    const dialog = await openFirst()
    expect(dialog.getByRole('link', { name: 'Написать письмо' })).toHaveAttribute(
      'href',
      'mailto:candidate@example.org',
    )
    expect(dialog.getByRole('link', { name: 'Позвонить по телефону профиля' })).toHaveAttribute(
      'href',
      'tel:+79001234567',
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Копировать телефон профиля' }))
    await dialog.findByText('Телефон профиля скопирован.')
    expect(writeText).toHaveBeenLastCalledWith('+7 (900) 123-45-67')
    fireEvent.click(dialog.getByRole('button', { name: 'Контакт' }))
    await dialog.findByText('Скопировано')
    expect(writeText).toHaveBeenLastCalledWith('candidate@example.org')
    expect(update).not.toHaveBeenCalled()
  })
  it('opens an explicit MAX link through the bridge on click while preserving the selected stage', async () => {
    const session = await seeded()
    const page = await session.applications.list({ limit: 20, offset: 0 })
    vi.spyOn(session.applications, 'list').mockResolvedValue({
      ...page,
      items: [{ ...page.items[0], contact: 'https://max.ru/u/test-user' }],
      total: 1,
    })
    const openMaxLink = vi.fn()
    session.bridge = {
      initData: '',
      platform: 'web',
      openMaxLink,
      BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} },
    }
    const update = vi.spyOn(session.applications, 'updateStatus')
    start(session)
    const dialog = await openFirst()
    const link = dialog.getByRole('link', { name: 'Написать в MAX' })
    expect(openMaxLink).not.toHaveBeenCalled()
    expect(link).toHaveAttribute('href', 'https://max.ru/u/test-user')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(fireEvent.click(link)).toBe(false)
    expect(openMaxLink).toHaveBeenCalledExactlyOnceWith('https://max.ru/u/test-user')
    expect(update).not.toHaveBeenCalled()
    openMaxLink.mockImplementation(() => {
      throw new Error('unsupported')
    })
    expect(fireEvent.click(link)).toBe(true)
  })
  it('deduplicates differently formatted phone numbers and keeps unrecognized contacts copyable', async () => {
    const session = await seeded()
    const page = await session.applications.list({ limit: 20, offset: 0 })
    const list = vi.spyOn(session.applications, 'list').mockResolvedValue({
      ...page,
      items: [
        {
          ...page.items[0],
          contact: '8 (900) 123-45-67',
          candidate: { ...page.items[0].candidate, phone: '+79001234567' },
        },
      ],
      total: 1,
    })
    start(session)
    let dialog = await openFirst()
    expect(dialog.getAllByRole('link', { name: /Позвонить/ })).toHaveLength(1)
    expect(
      dialog.queryByRole('button', { name: 'Копировать телефон профиля' }),
    ).not.toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: 'Закрыть карточку кандидата' }))
    list.mockResolvedValue({
      ...page,
      items: [{ ...page.items[0], contact: '@candidate' }],
      total: 1,
    })
    const previousCalls = list.mock.calls.length
    fireEvent.focus(window)
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(previousCalls))
    dialog = await openFirst()
    expect(dialog.getAllByRole('link')).toEqual([
      dialog.getByRole('link', { name: page.items[0].vacancy.title }),
    ])
    expect(dialog.getByRole('button', { name: 'Контакт' })).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Контакт' })).toBeEnabled()
  })
  it('defers return refresh while a candidate dialog is open and retains the current filter', async () => {
    const session = await seeded()
    const list = vi.spyOn(session.applications, 'list')
    const router = start(session, '/applications?status=new')
    const dialog = await openFirst()
    const before = list.mock.calls.length
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    vi.useFakeTimers()
    fireEvent.focus(window)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(list).toHaveBeenCalledTimes(before)
    fireEvent.click(dialog.getByRole('button', { name: 'Закрыть карточку кандидата' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(list.mock.calls.length).toBeGreaterThan(before)
    expect(list).toHaveBeenCalledWith(
      { limit: 20, offset: 0, status: 'new' },
      expect.any(AbortSignal),
    )
    expect(router.state.location.search).toBe('?status=new')
  })
  it('loads demo only by explicit choice, paginates and resets the page on filtering without network', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const session = createPreviewSession()
    const list = vi.spyOn(session.applications, 'list')
    const router = start(session)
    await screen.findByRole('heading', { name: 'Пока нет откликов' })
    fireEvent.click(screen.getByRole('button', { name: 'Загрузить демо-отклики' }))
    await screen.findByText('1–20 из 46')
    expect(screen.getAllByRole('button', { name: /Открыть отклик:/ })).toHaveLength(20)
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    await screen.findByText('21–40 из 46')
    expect(router.state.location.search).toBe('?page=2')
    expect(list).toHaveBeenCalledWith(
      { limit: 20, offset: 20, status: undefined },
      expect.any(AbortSignal),
    )
    fireEvent.click(screen.getByRole('button', { name: /Новый/ }))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /Открыть отклик:/ })).toHaveLength(10),
    )
    expect(router.state.location.search).toBe('?status=new')
    fireEvent.click(screen.getByRole('button', { name: 'Загрузить демо-отклики' }))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /Открыть отклик:/ })).toHaveLength(10),
    )
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('filters and paginates vacancy-scoped arrays, including closed vacancies', async () => {
    const session = await seeded()
    const vacancy = (await session.vacancies.list())[0]
    await session.vacancies.close(vacancy.id)
    const read = vi.spyOn(session.applications, 'forVacancy')
    const list = vi.spyOn(session.applications, 'list')
    start(session, `/applications?vacancy=${vacancy.id}`)
    await screen.findByText('1–20 из 23')
    expect(screen.queryByRole('link', { name: 'Открыть вакансию' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    await screen.findByText('21–23 из 23')
    fireEvent.click(screen.getByRole('button', { name: /Новый/ }))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /Открыть отклик:/ })).toHaveLength(5),
    )
    expect(read).toHaveBeenCalled()
    expect(list).not.toHaveBeenCalled()
    const dialog = await openFirst()
    expect(dialog.getByText(/Вакансия закрыта/)).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'На связи' })).toBeEnabled()
  })
  it('changes the stage in one click, prevents double writes and separates saved status from failed notification', async () => {
    const session = await seeded()
    session.mode = 'max'
    const realUpdate = session.applications.updateStatus
    let resolve!: (result: StatusResult) => void
    const update = vi.spyOn(session.applications, 'updateStatus').mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done
        }),
    )
    const router = start(session, '/applications?status=new')
    const dialog = await openFirst()
    expect(dialog.getByText('Кандидат не оставил контакт для связи.')).toBeInTheDocument()
    chooseStatus('invited')
    fireEvent.click(dialog.getByRole('button', { name: 'Приглашён' }))
    expect(update).toHaveBeenCalledExactlyOnceWith(1, 'invited')
    expect(dialog.getByRole('button', { name: 'Закрыть карточку кандидата' })).toBeDisabled()
    await act(() => router.navigate('/vacancies/1'))
    expect(router.state.location.pathname).toBe('/applications')
    await act(async () => resolve(await realUpdate(1, 'invited')))
    expect(await dialog.findByRole('status')).toHaveTextContent(
      'Статус «Приглашён» сохранён. Уведомление не отправлено.',
    )
    expect(dialog.getByRole('button', { name: 'Приглашён' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Закрыть карточку кандидата' }))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /Открыть отклик:/ })).toHaveLength(9),
    )
    expect(screen.queryByRole('heading', { name: 'Анна · демо 1' })).not.toBeInTheDocument()
    expect(update).toHaveBeenCalledOnce()
  })
  it('reconciles a lost write response without repeating a notification', async () => {
    const session = await seeded()
    session.mode = 'max'
    const realUpdate = session.applications.updateStatus
    const update = vi
      .spyOn(session.applications, 'updateStatus')
      .mockImplementation(async (id, status) => {
        await realUpdate(id, status)
        throw new ApiError('network')
      })
    const read = vi.spyOn(session.applications, 'forVacancy')
    start(session)
    const dialog = await openFirst()
    chooseStatus('hired')
    await dialog.findByText(/Актуальный статус: «Нанят»/)
    expect(dialog.getByRole('button', { name: 'Нанят' })).toHaveAttribute('aria-pressed', 'true')
    expect(dialog.getByRole('button', { name: 'Нанят' })).toHaveAttribute('aria-pressed', 'true')
    expect(update).toHaveBeenCalledOnce()
    expect(read).toHaveBeenCalled()
  })
  it('blocks another write until a failed reconciliation can be read successfully', async () => {
    const session = await seeded()
    const update = vi
      .spyOn(session.applications, 'updateStatus')
      .mockRejectedValue(new ApiError('network'))
    vi.spyOn(session.applications, 'forVacancy').mockRejectedValueOnce(new ApiError('network'))
    start(session)
    const dialog = await openFirst()
    chooseStatus('contacted')
    const refresh = await dialog.findByRole('button', { name: 'Проверить текущий статус' })
    await waitFor(() => expect(refresh).toBeEnabled())
    expect(dialog.getByRole('button', { name: 'На связи' })).toBeDisabled()
    fireEvent.click(refresh)
    await dialog.findByText(/Актуальный статус: «Новый»/)
    expect(dialog.getByRole('button', { name: 'На связи' })).toBeEnabled()
    expect(update).toHaveBeenCalledOnce()
  })
  it('shows load and ownership errors with a working retry', async () => {
    const session = await seeded()
    vi.spyOn(session.applications, 'list').mockRejectedValueOnce(new ApiError('forbidden', 403))
    start(session)
    expect(await screen.findByRole('alert')).toHaveTextContent('Нет доступа к этим данным.')
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    await screen.findByText('1–20 из 46')
  })
  it('ignores late responses after changing the status filter', async () => {
    const session = await seeded()
    const original = session.applications.list
    let finish!: () => void
    const list = vi.spyOn(session.applications, 'list').mockImplementationOnce(
      (query) =>
        new Promise((resolve) => {
          finish = () => {
            void original(query).then(resolve)
          }
        }),
    )
    start(session)
    await waitFor(() => expect(list).toHaveBeenCalled())
    const signal = list.mock.calls[0][1]
    fireEvent.click(screen.getByRole('button', { name: /Новый/ }))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /Открыть отклик:/ })).toHaveLength(10),
    )
    expect(signal?.aborted).toBe(true)
    await act(async () => {
      finish()
    })
    expect(screen.getAllByRole('button', { name: /Открыть отклик:/ })).toHaveLength(10)
  })
  it('clamps an out-of-range deep link to the last page', async () => {
    const session = await seeded()
    const router = start(session, '/applications?page=999')
    await screen.findByText('41–46 из 46')
    expect(router.state.location.search).toBe('?page=3')
    expect(screen.getByRole('button', { name: 'Далее' })).toBeDisabled()
  })
  it('leaves contact selectable when clipboard access fails', async () => {
    const session = await seeded()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    start(session, '/applications?status=contacted')
    const dialog = await openFirst()
    fireEvent.click(dialog.getByRole('button', { name: 'Контакт' }))
    await dialog.findByText(/Выделите и скопируйте контакт вручную/)
    expect(dialog.getByText(/Демонстрационный контакт 2/)).toBeInTheDocument()
  })
})
