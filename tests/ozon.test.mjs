import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOzon } from '../server/ozon.mjs';
import { buildJSON, parseBuildJSON } from '../js/build-files.js';
import { initial } from '../js/config.js';
import { buildShareURL, readSharedBuild } from '../js/share-links.js';

const product = 'https://www.ozon.ru/product/kingston-kc3000-skc3000s-1024g-1637445411/';
const stable = 'https://www.ozon.ru/product/1637445411/';
const short = 'https://ozon.ru/t/Kg95vV1?from=share';
const redirect = location => new Response(null, { status: 301, headers: { location } });

test('цепочка коротких ссылок даёт точный артикул до загрузки страницы товара', async () => {
  const calls = [];
  const result = await resolveOzon('first', async (url, options) => {
    calls.push(url.href);
    assert.equal(options.redirect, 'manual');
    return redirect(calls.length === 1 ? '/t/second' : product);
  });
  assert.deepEqual(calls, ['https://ozon.ru/t/first', 'https://ozon.ru/t/second']);
  assert.deepEqual(result, { brand: 'Kingston', code: 'SKC3000S/1024G', productUrl: stable, id: '1637445411' });
});

test('для числового адреса извлекаются данные именно выбранной карточки Ozon', async () => {
  const json = { '@graph': [
    { '@type': 'Product', sku: '333', name: 'Похожий товар', mpn: 'OTHER' },
    { '@type': 'Product', sku: '1637445411', name: 'Модель KC3000', brand: { name: 'Kingston' }, mpn: 'SKC3000S/1024G', gtin13: '0740617324402' },
  ] };
  const page = '<script type="application/ld+json">' + JSON.stringify(json) + '</script>';
  const result = await resolveOzon('abc', async url => url.pathname.startsWith('/t/') ? redirect(stable)
    : new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  assert.equal(result.productUrl, stable);
  assert.equal(result.code, 'SKC3000S/1024G');
  assert.equal(result.gtin, '0740617324402');
});

test('если Ozon не отдаёт характеристики, раскрытый адрес остаётся для ручного ввода', async () => {
  const result = await resolveOzon('abc', async url => url.pathname.startsWith('/t/') ? redirect(stable) : new Response(null, { status: 403 }));
  assert.equal(result.productUrl, stable);
  assert.equal(result.code, '');
});

test('ссылка на другой сайт или цикл перенаправлений останавливают раскрытие', async () => {
  for (const address of ['https://example.test/product/123/', 'https://ozon.ru/t/abc', 'https://ozon.ru/brand/dns/']) {
    let calls = 0;
    await assert.rejects(resolveOzon('abc', async () => { calls++; return redirect(address); }), /Ozon/);
    assert.equal(calls, 1);
  }
});

test('JSON и ссылка на сборку сохраняют исходную ссылку и прямой адрес, прежний формат также открывается', () => {
  for (const extra of [{ url: short, productUrl: stable }, { url: product + '?share=app' }, { url: stable }]) {
    const config = { ...initial, hardware: { storage: { name: 'SSD', specs: {}, ...extra } } };
    const json = buildJSON(config);
    assert.deepEqual(JSON.parse(json).hardware, config.hardware);
    assert.deepEqual(parseBuildJSON(json).config.hardware, config.hardware);
    assert.deepEqual(readSharedBuild(new URL(buildShareURL(config, '', 'https://example.test')).hash).config.hardware, config.hardware);
  }
});
