import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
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
    const calendar = page.locator('[data-date-range]');
    const period = calendar.locator('summary');
    await period.click();
    await page.getByLabel('С даты').fill('2099-01-01');
    await expect(page.getByRole('status').first()).toHaveText('Заказы не найдены.');
    await expect(page.getByRole('button', { name: 'Экспорт отфильтрованных заказов' })).toBeDisabled();
    await page.getByLabel('С даты').fill('');
    await period.click();
    await period.press('Enter');
    const today = calendar.locator('[aria-current=date]');
    const selectedDate = await today.getAttribute('data-day');
    await today.click();
    await today.press('ArrowRight');
    await calendar.locator('[data-calendar-days] button[tabindex="0"]').press('Enter');
    await expect(page.getByLabel('С даты')).toHaveValue(selectedDate);
    await expect(calendar).not.toHaveAttribute('open', '');
    const bulkDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Экспорт отфильтрованных заказов' }).click();
    const [exported] = JSON.parse(await readFile(await (await bulkDownload).path(), 'utf8'));
    assertOrder(exported);
    const orderDownload = page.waitForEvent('download');
    await page.getByRole('link', { name: /Экспорт заказа №/ }).click();
    const single = await orderDownload;
    expect(single.suggestedFilename()).toBe(`${exported.id}.json`);
    expect(JSON.parse(await readFile(await single.path(), 'utf8'))).toEqual(exported);
    await page.getByRole('button', { name: /Заказ №/ }).click();
    await expect(page.locator('[data-order-contact]')).toContainText('Связаться вечером');
    await expect(page.locator('[data-order-config]')).toContainText('Сетчатая');
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('link', { name: /Открыть в конструкторе/ }).click();
    const constructor = await popupPromise;
    await expect(constructor.locator('[data-build-name]')).toHaveValue('Терракотовая сборка');
    await expect(constructor.locator('[data-color-name=frame]')).toHaveText('Терракота');
    await page.getByRole('link', { name: 'Уведомления' }).click();
    await expect(page.getByRole('heading', { name: 'Почтовые уведомления' })).toBeVisible();
    const recipients = page.getByLabel('Адреса получателей');
    await recipients.fill('orders@example.test\nmanager@example.test');
    await page.getByRole('button', { name: 'Сохранить адреса' }).click();
    await expect(page.locator('[data-mail-status]')).toHaveText('Адреса сохранены.');
    await page.reload();
    await expect(recipients).toHaveValue('orders@example.test\nmanager@example.test');
  } finally {
    await context.close();
    await new Promise(resolve => server.close(resolve));
  }
});

function assertOrder(order) {
  expect(order.contact.email).toBe('client@example.test');
  expect(order.config.panelType).toBe('mesh');
}
