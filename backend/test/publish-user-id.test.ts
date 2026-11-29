import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/max/client.js', async () => {
  const helpers = await import('./helpers.js');
  return { maxApi: helpers.maxApiMock };
});

import { app } from '../src/server.js';
import { settleBroadcasts } from '../src/vacancies/broadcast.js';
import { db } from '../src/db.js';
import { setBotUsername } from '../src/max/botInfo.js';
import { createUser, maxApiMock, resetDb, sendMessageMock, type TestUser } from './helpers.js';

beforeAll(async () => {
  setBotUsername('season_test_bot');
  await app.ready();
});

afterAll(async () => {
  await settleBroadcasts();
  await app.close();
  await db.$disconnect();
});

let A: TestUser;

beforeEach(async () => {
  await resetDb();
  sendMessageMock.mockClear();
  maxApiMock.sendMessageToUser.mockReset();
  maxApiMock.sendMessageToUser.mockImplementation(async () => ({}));
  // Работодатель из мини-приложения: числовой user_id в MAX, личного чата с ботом в базе нет.
  A = await createUser('A', { chatId: '', dialogChatId: null });
  await db.user.update({ where: { id: A.user.id }, data: { maxUserId: '476280938' } });
});

async function draft() {
  const res = await app.inject({ method: 'POST', url: '/api/vacancies', headers: A.auth, payload: { title: 'Бариста', region_code: 'Сочи' } });
  return res.json().id as number;
}
const publish = (id: number) => app.inject({ method: 'POST', url: `/api/vacancies/${id}/publish`, headers: A.auth });

describe('публикация карточки в личный чат по user_id', () => {
  it('карточка с кнопками уходит по user_id, чат из ответа MAX запоминается для уведомлений', async () => {
    maxApiMock.sendMessageToUser.mockImplementationOnce(async () => ({ message: { body: { mid: 'mid-1' }, recipient: { chat_id: 9001 } } }));
    const id = await draft();
    const res = await publish(id);
    expect(res.statusCode, res.body).toBe(200);

    expect(maxApiMock.sendMessageToUser).toHaveBeenCalledTimes(1);
    const [userId, text, buttons] = maxApiMock.sendMessageToUser.mock.calls[0] as unknown as [string, string, any[][]];
    expect(userId).toBe('476280938');
    expect(text).toContain('**Бариста**');
    expect(buttons).toEqual([
      [{ type: 'callback', text: 'Откликнуться', payload: `apply:${id}` }],
      [{ type: 'link', text: 'Откликнуться из другого чата', url: `https://max.ru/season_test_bot?start=apply_${id}` }],
    ]);
    // Сохранённый chatId не используется: он пустой у пользователей мини-приложения.
    expect(sendMessageMock.mock.calls.filter((c) => String(c[1]).includes('**Бариста**'))).toHaveLength(0);
    expect(await db.vacancy.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'published', cardMessageId: 'mid-1', employerChatId: '9001' });
  });

  it('MAX отказал (404) — вакансия остаётся черновиком, причина понятна', async () => {
    maxApiMock.sendMessageToUser.mockRejectedValueOnce(new Error('MAX API POST /messages -> 404: {"code":"not.found"}'));
    const id = await draft();
    const res = await publish(id);
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toMatchObject({ code: 'card_delivery_failed', message: 'MAX не смог доставить карточку в личный чат' });
    expect(await db.vacancy.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'draft', publishedAt: null, cardMessageId: null });

    // Повторная попытка после исправления работает с того же черновика.
    maxApiMock.sendMessageToUser.mockImplementationOnce(async () => ({ message: { body: { mid: 'mid-2' } } }));
    expect((await publish(id)).statusCode).toBe(200);
    expect(await db.vacancy.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'published', cardMessageId: 'mid-2', employerChatId: null });
  });

  it('вакансия из диалога бота по-прежнему уходит в свой чат', async () => {
    const id = await draft();
    await db.vacancy.update({ where: { id }, data: { employerChatId: 'group-7' } });
    expect((await publish(id)).statusCode).toBe(200);
    expect(maxApiMock.sendMessageToUser).not.toHaveBeenCalled();
    expect(sendMessageMock.mock.calls.find((c) => String(c[1]).includes('**Бариста**'))?.[0]).toBe('group-7');
  });

  it('импортированная вакансия публикуется тем же путём', async () => {
    const created = await db.vacancy.create({
      data: { employerUserId: A.user.id, title: 'Повар', regionCode: 'Сочи', category: 'Общепит', schedule: 'seasonal', status: 'draft', externalSource: 'trudvsem', externalId: 'x-40' },
    });
    maxApiMock.sendMessageToUser.mockImplementationOnce(async () => ({ message: { body: { mid: 'mid-40' } } }));
    expect((await publish(created.id)).statusCode).toBe(200);
    expect(maxApiMock.sendMessageToUser).toHaveBeenCalledWith('476280938', expect.stringContaining('**Повар**'), expect.any(Array));
  });
});
