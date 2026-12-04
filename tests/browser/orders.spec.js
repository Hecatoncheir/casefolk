import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { initial } from '../../js/config.js';
import { buildShareURL } from '../../js/share-links.js';
import { createSite } from '../../server/app.mjs';
import { adminOrderEmail } from '../../server/order-email.mjs';

test('ссылка на статус заказа доступна справа в шапке на узком и широком экране', async ({ page }) => {
  await page.goto('./#home');
  const header = page.locator('.cf-top');
  const status = header.getByRole('link', { name: 'Статус заказа' });
  for (const width of [320, 390, 620, 621, 750, 751, 850, 851, 1100]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(status).toBeInViewport();
    const gap = await header.evaluate(element => {
      const link = element.querySelector('.cf-order-status-link');
      return element.getBoundingClientRect().right - link.getBoundingClientRect().right;
    });
    expect(gap).toBeGreaterThanOrEqual(10);
    expect(gap).toBeLessThanOrEqual(45);
  }
  await expect(page.locator('footer').getByRole('link', { name: 'Статус заказа' })).toHaveCount(0);
  await status.press('Enter');
  await expect(page.getByRole('heading', { name: 'Статус заказа', exact: true })).toBeVisible();
  await expect(status).toHaveAttribute('aria-current', 'page');
});

test('заказ на мобильном экране открывается в конструкторе из закрытого списка', async ({ browser }, testInfo) => {
  const credentials = { username: 'test-admin', password: 'test-password' };
  const server = createSite({ directory: testInfo.outputPath('orders'), user: credentials.username, password: credentials.password })
    .listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/casefolk/`;
  const context = await browser.newContext({ httpCredentials: credentials, viewport: { width: 390, height: 850 } });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async text => {
          if (window.denyOrderCopy) throw new DOMException('Denied', 'NotAllowedError');
          window.copiedOrderNumber = text;
        },
      } });
    });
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
    await expect(page.getByRole('dialog', { name: 'Заказ принят' })).toBeVisible();
    const trackingLink = await form.getByRole('link', { name: 'Статус заказа' }).getAttribute('href');
    expect(trackingLink).toMatch(/^#\/orders\/\d+$/);
    const number = trackingLink.split('/').at(-1);
    await expect(form.locator('[data-order-number]')).toHaveText(number);
    await expect(form.getByLabel('Электронная почта')).toBeHidden();
    const done = form.getByRole('button', { name: 'Готово' });
    await expect(done).toBeFocused();
    const copy = form.getByRole('button', { name: 'Скопировать номер заказа' });
    await page.keyboard.press('Shift+Tab');
    await expect(copy).toBeFocused();
    await page.keyboard.press('Space');
    await expect(form.locator('[data-order-copy-status]')).toHaveText('Номер заказа скопирован.');
    expect(await page.evaluate(() => window.copiedOrderNumber)).toBe(number);
    await page.evaluate(() => { window.denyOrderCopy = true; });
    await copy.click();
    await expect(form.locator('[data-order-copy-status]')).toHaveText('Скопируйте выделенный номер вручную.');
    expect(await page.evaluate(() => getSelection().toString())).toBe(number);
    await page.keyboard.press('Tab');
    await expect(done).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(form.getByRole('link', { name: 'Статус заказа' })).toBeFocused();
    await done.click();
    await expect(form).toBeHidden();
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
    await page.getByLabel('Статус заказа', { exact: true }).selectOption('in_progress');
    await page.getByRole('button', { name: 'Сохранить статус' }).click();
    await expect(page.locator('[data-status-message]')).toHaveText('Статус сохранён.');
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
    await page.goto(`${base}#/orders`);
    await page.getByLabel('Номер заказа', { exact: true }).fill(number);
    await page.getByRole('button', { name: 'Найти заказ' }).click();
    await expect(page).toHaveURL(`${base}${trackingLink}`);
    await expect(page.locator('[data-tracking-status]')).toContainText('В работе');
    await expect(page.locator('[data-tracking-config]')).toContainText('Сетчатая');
    await expect(page.locator('[data-tracking-result]')).not.toContainText('client@example.test');
    await page.reload();
    await expect(page.locator('[data-tracking-status]')).toContainText('В работе');

    const linkFromEmail = adminOrderEmail(exported, base).text.split('\n').at(-1);
    await page.goto(linkFromEmail);
    await expect(page.getByRole('heading', { name: `Заказ №${number}`, exact: true })).toBeFocused();
    const remove = page.getByRole('button', { name: 'Удалить заказ' });
    page.once('dialog', dialog => dialog.dismiss());
    await remove.click();
    await expect(remove).toBeVisible();
    page.once('dialog', dialog => dialog.accept());
    await remove.click();
    await expect(page.locator('[data-detail-status]')).toHaveText(`Заказ №${number} удалён.`);
    await expect(page.locator('[data-list-status]')).toHaveText('Заказы не найдены.');
    await expect(page.getByRole('button', { name: 'Экспорт отфильтрованных заказов' })).toBeDisabled();
    await page.goto(`${base}${trackingLink}`);
    await expect(page.locator('[data-tracking-message]')).toHaveText('Заказ не найден. Проверьте номер.');
  } finally {
    await context.close();
    await new Promise(resolve => server.close(resolve));
  }
});

function assertOrder(order) {
  expect(order.contact.email).toBe('client@example.test');
  expect(order.config.panelType).toBe('mesh');
}
