import { once } from 'node:events';
import { test, expect } from '@playwright/test';
import { initial } from '../../js/config.js';
import { buildShareURL } from '../../js/share-links.js';
import { createSite } from '../../server/app.mjs';

test('заказ на мобильном экране открывается в конструкторе из закрытого списка', async ({ browser }, testInfo) => {
  const credentials = { username: 'test-admin', password: 'test-password' };
  const server = createSite({ directory: testInfo.outputPath('orders'), user: credentials.username, password: credentials.password })
    .listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/casefolk/`;
  const context = await browser.newContext({ httpCredentials: credentials, viewport: { width: 390, height: 850 } });
  try {
    const page = await context.newPage();
    const variant = { ...initial, frame: 'terracotta', panelType: 'clear' };
    await page.goto(buildShareURL(variant, 'Терракотовая сборка', base));
    await expect(page.getByLabel('Боковая панель')).toBeHidden();
    await page.getByRole('tab', { name: /Ваша сборка/ }).click();
    await expect(page.locator('[data-summary]')).toContainText('Сетчатая');
    await page.getByRole('button', { name: 'Заказать', exact: true }).click();
    const form = page.getByRole('dialog');
    await expect(form.getByLabel('Имя', { exact: true })).toBeFocused();
    await form.getByLabel('Имя', { exact: true }).fill('Тестовый клиент');
    await form.getByRole('button', { name: 'Отправить заказ' }).click();
    await expect(form.getByRole('alert')).toHaveText('Укажите телефон или электронную почту.');
    await form.getByLabel('Электронная почта').fill('client@example.test');
    await form.getByLabel('Комментарий').fill('Связаться вечером');
    await form.getByRole('button', { name: 'Отправить заказ' }).click();
    await expect(page.locator('[data-summary-status]')).toHaveText(/Заказ №\d+ принят/);
    await expect(page.getByRole('button', { name: 'Заказать', exact: true })).toBeFocused();

    await page.goto(new URL('admin/', base).href);
    await expect(page.getByRole('heading', { name: 'Заказы', exact: true })).toBeVisible();
    await page.getByLabel('Номер, имя или контакт').fill('неизвестный клиент');
    await expect(page.getByRole('status').first()).toHaveText('Заказы не найдены.');
    await page.getByLabel('Номер, имя или контакт').fill('client@example.test');
    await page.getByLabel('С даты').fill('2099-01-01');
    await expect(page.getByRole('status').first()).toHaveText('Заказы не найдены.');
    await page.getByLabel('С даты').fill('');
    await page.getByRole('button', { name: /Заказ №/ }).click();
    await expect(page.locator('[data-order-contact]')).toContainText('Связаться вечером');
    await expect(page.locator('[data-order-config]')).toContainText('Сетчатая');
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('link', { name: /Открыть в конструкторе/ }).click();
    const constructor = await popupPromise;
    await expect(constructor.locator('[data-build-name]')).toHaveValue('Терракотовая сборка');
    await expect(constructor.locator('[data-color-name=frame]')).toHaveText('Терракота');
  } finally {
    await context.close();
    await new Promise(resolve => server.close(resolve));
  }
});
