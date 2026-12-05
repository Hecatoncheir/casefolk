import { test, expect } from '@playwright/test';

test('свой корпус скрывает печать, сохраняется с ручными размерами и выявляет конфликт', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#components');
  await page.getByLabel('Корпус для сборки').selectOption('own');
  await expect(page.locator('[data-print-preview]')).toBeHidden();
  const chassis = page.locator('[data-hardware=case]');
  await chassis.getByRole('button', { name: 'Указать модель' }).press('Enter');
  await expect(chassis.locator('[name=query]')).toBeFocused();
  await chassis.getByLabel('Модель', { exact: true }).fill('Корпус клиента');
  await chassis.getByLabel('Допустимая длина видеокарты, мм').fill('240');
  await chassis.getByRole('button', { name: 'Применить' }).click();
  const gpu = page.locator('[data-hardware=gpu]');
  await gpu.getByRole('button', { name: 'Указать модель' }).click();
  await gpu.locator('[name=query]').fill('https://ozon.ru/product/1234567890/');
  await gpu.getByRole('button', { name: 'Найти в Open Icecat' }).click();
  await expect(gpu.getByRole('status')).toContainText('Ссылка распознана');
  await gpu.getByLabel('Модель', { exact: true }).fill('Карта клиента');
  await gpu.getByLabel('Длина карты, мм').fill('245');
  await gpu.getByRole('button', { name: 'Применить' }).click();
  await expect(page.locator('[data-fit-list]')).toContainText('Конфликт (245 мм / 240 мм)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Посмотреть состав' }).click();
  await expect(page.locator('[data-summary]')).toContainText('Корпус клиента');
  await expect(page.locator('[data-summary]')).not.toContainText('MODCASE');
  await page.reload();
  await expect(page.locator('[data-summary]')).toContainText('Карта клиента');
  await page.getByRole('tab', { name: /Корпус/ }).click();
  await expect(page.locator('[data-print-settings]')).toBeHidden();
  await page.getByRole('button', { name: 'Сохранить вариант' }).click();
  await page.getByRole('button', { name: /Мои сборки/ }).click();
  await expect(page.locator('.cf-build-card')).toContainText('Корпус клиента');
  await expect(page.locator('.cf-build-card svg')).toHaveCount(0);
});

test('поиск по ссылке Ozon заполняет карточку и применяет её после подтверждения', async ({ page }) => {
  const queries = [];
  await page.route('https://live.icecat.biz/api?**', route => {
    const params = new URL(route.request().url()).searchParams;
    queries.push([params.get('Brand'), params.get('ProductCode')]);
    return route.fulfill({ json: { data: {
      GeneralInfo: { Category: { CategoryID: '911' }, Brand: 'Kingston', ProductName: 'FURY', BrandPartCode: 'KF560C36BBE2K2-32', IcecatId: 42 },
      FeaturesGroups: [{ Features: [{ Feature: { Name: { Value: 'Internal memory type' } }, PresentationValue: 'DDR5' }] }],
    } } });
  });
  await page.goto('./#components');
  const ram = page.locator('[data-hardware=ram]');
  await ram.locator('[data-edit]').click();
  await ram.locator('[name=query]').fill('https://www.ozon.ru/product/kingston-fury-kf560c36bbe2k2-32-3270275404/');
  await ram.locator('[name=query]').press('Enter');
  await expect(ram.locator('[name=memoryType]')).toHaveValue('DDR5');
  await expect(ram.locator('[data-chosen]')).toBeHidden();
  await ram.getByRole('button', { name: 'Применить' }).click();
  await expect(ram.locator('[data-chosen]')).toContainText('KF560C36BBE2K2-32');
  expect(queries).toEqual([['Kingston', 'KF560C36BBE2K2-32']]);
  await page.locator('[data-stage=summary]').last().click();
  await expect(page.locator('[data-summary]')).toContainText('https://www.ozon.ru/product/kingston-fury-kf560c36bbe2k2-32-3270275404/');
});

test('недоступная карточка Icecat оставляет ручной ввод доступным', async ({ page }) => {
  await page.route('https://live.icecat.biz/api?**', route => route.fulfill({ status: 403, json: {} }));
  await page.goto('./#components');
  const cpu = page.locator('[data-hardware=cpu]');
  await cpu.locator('[data-edit]').click();
  await cpu.locator('[name=query]').fill('AMD 100-100000591WOF');
  await cpu.locator('[data-lookup]').click();
  await expect(cpu.getByRole('status')).toContainText('вручную');
  await cpu.locator('[name=name]').fill('Мой процессор');
  await cpu.locator('[name=socket]').fill('AM5');
  await cpu.getByRole('button', { name: 'Применить' }).click();
  await expect(cpu.locator('[data-chosen]')).toHaveText('Мой процессор');
});

for (const found of [true, false]) {
  test(found ? 'вставка ссылки из Ozon автоматически находит модель и сохраняет оба адреса в JSON' : 'при отсутствии модели в Icecat ручной ввод сохраняет оба адреса в JSON', async ({ page }) => {
    const original = 'https://ozon.ru/t/Example?from=app';
    const productUrl = 'https://www.ozon.ru/product/1637445411/';
    const calls = [];
    await page.route('**/api/ozon/Example', route => {
      calls.push('Ozon');
      return route.fulfill({ json: { brand: 'Kingston', code: 'SKC3000S/1024G', productUrl } });
    });
    await page.route('https://live.icecat.biz/api?**', route => {
      calls.push(new URL(route.request().url()).searchParams.get('ProductCode'));
      return route.fulfill(found ? { json: { data: {
        GeneralInfo: { Category: { CategoryID: '1563' }, Brand: 'Kingston', ProductName: 'KC3000', IcecatId: 123 },
      } } } : { status: 404, json: {} });
    });
    await page.setViewportSize({ width: 390, height: 850 });
    await page.goto('./#components');
    const card = page.locator('[data-hardware=storage]');
    await card.locator('[data-edit]').press('Enter');
    await card.locator('[name=query]').fill(original);
    if (found) {
      await expect(card.locator('[name=name]')).toHaveValue('Kingston KC3000');
    } else {
      await expect(card.getByRole('status')).toContainText('вручную');
      await card.locator('[name=name]').fill('Мой SSD');
    }
    await card.getByRole('button', { name: 'Применить' }).click();
    await page.getByRole('button', { name: 'Посмотреть состав' }).click();
    await page.getByRole('button', { name: 'Посмотреть состав', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Скачать JSON' }).click();
    const stream = await (await download).createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const part = JSON.parse(Buffer.concat(chunks).toString()).hardware.storage;
    expect(part.url).toBe(original);
    expect(part.productUrl).toBe(productUrl);
    expect(part.name).toBe(found ? 'Kingston KC3000' : 'Мой SSD');
    expect(calls).toEqual(['Ozon', 'SKC3000S/1024G']);
  });
}

test('недоступная короткая ссылка сохраняется при ручном вводе без подстановки прямого адреса', async ({ page }) => {
  const original = 'https://ozon.ru/t/Unavailable';
  await page.route('**/api/ozon/Unavailable', route => route.fulfill({ status: 502, json: { error: 'Ozon недоступен. Введите модель вручную.' } }));
  await page.goto('./#components');
  const gpu = page.locator('[data-hardware=gpu]');
  await gpu.locator('[data-edit]').click();
  await gpu.locator('[name=query]').fill(original);
  await expect(gpu.getByRole('status')).toContainText('вручную');
  await gpu.locator('[name=name]').fill('Моя карта');
  await gpu.getByRole('button', { name: 'Применить' }).click();
  await expect(gpu.getByRole('link', {name: 'Товар на Ozon'})).toHaveAttribute('href', original);
  const part = await page.evaluate(() => JSON.parse(localStorage.getItem('casefolk:v1:draft')).hardware.gpu);
  expect(part.url).toBe(original);
  expect(part.productUrl).toBeUndefined();
});
