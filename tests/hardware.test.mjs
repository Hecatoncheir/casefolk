import { identifyProduct } from '../js/product-query.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { compatibility, ozonLink } from '../js/hardware.js';
import { icecatPart } from '../js/icecat.js';
import { initial, isConfiguration, rows, sanitize, snapshot } from '../js/config.js';
import { buildJSON, parseBuildJSON } from '../js/build-files.js';
import { buildShareURL, readSharedBuild } from '../js/share-links.js';

const product = 'https://www.ozon.ru/product/kingston-fury-ddr5-kf560c36bbe2k2-32-3270275404/?at=test';
const own = {
  ...structuredClone(initial), caseMode: 'own', hardware: {
    case: { name: 'Мой корпус', specs: { maxGpu: 220, maxCooler: 155 } },
    gpu: { name: 'Моя карта', specs: { length: 225 } },
    cooler: { name: 'Кулер', specs: {} },
  },
};

test('из ссылки на товар Ozon выделяется точный артикул, внутренний номер не подменяет штрихкод', () => {
  assert.deepEqual(identifyProduct(product), { brand: 'Kingston', code: 'KF560C36BBE2K2-32', url: product });
  for (const url of ['https://ozon.ru/t/abcd/', 'https://ozon.ru/product/1234567890123/']) {
    assert.equal(identifyProduct(url).code, '');
    assert.equal(identifyProduct(url).gtin, undefined);
  }
  for (const url of ['https://www.ozon.ru/brand/dns-82829218/', 'https://ozon.ru.example.com/product/1/', 'https://user@ozon.ru/product/1/']) {
    assert.equal(ozonLink(url), null);
    assert.throws(() => identifyProduct(url));
  }
  assert.deepEqual(identifyProduct('Kingston SKC3000S/1024G'), { brand: 'Kingston', code: 'SKC3000S/1024G' });
  assert.deepEqual(identifyProduct('0740617339377'), { gtin: '0740617339377' });
});

test('импорт Icecat сверяет категорию и единицы измерения и игнорирует габариты упаковки', () => {
  const values = { 'Maximum graphics card length': '32 cm', 'Maximum CPU cooler height': '6 in', 'Package height': '500 mm' };
  const data = {
    GeneralInfo: { Category: { CategoryID: '237' }, Brand: 'ASUS', ProductName: 'GT301', IcecatId: 123 },
    FeaturesGroups: [{ Features: Object.entries(values).map(([name, value]) => ({ Feature: { Name: { Value: name } }, PresentationValue: value })) }],
  };
  assert.deepEqual(icecatPart('case', data), { name: 'ASUS GT301', specs: { maxGpu: 320 }, icecatId: '123' });
  assert.throws(() => icecatPart('ram', data), /другой категории/);
});

test('свой корпус сохраняет ограничения в JSON и ссылке без настроек печати', () => {
  const payload = JSON.parse(buildJSON(own));
  assert.equal(payload.material, undefined);
  assert.equal(isConfiguration(payload), true);
  assert.deepEqual(parseBuildJSON(JSON.stringify(payload)).config.hardware, own.hardware);
  const shared = readSharedBuild(new URL(buildShareURL(own, 'Свой', 'https://example.test/')).hash);
  assert.deepEqual(snapshot(shared.config), snapshot({ ...own, page: 'config' }));
  assert.doesNotMatch(JSON.stringify(rows(own)), /HYPER|PETG/);
  assert.match(JSON.stringify(compatibility(own)), /Конфликт.*225 мм \/ 220 мм/);
  assert.match(JSON.stringify(compatibility(own)), /Нужны данные/);
  const printed = { ...own, caseMode: 'print' };
  assert.equal(snapshot(printed).hardware.case, undefined);
  assert.match(JSON.stringify(compatibility(printed)), /225 мм \/ 337 мм/);
  const { hardware, caseMode, ...legacy } = initial;
  assert.equal(isConfiguration(legacy), true);
  assert.deepEqual(sanitize(legacy), initial);
});

test('повреждённые характеристики отклоняются при импорте', () => {
  for (const hardware of [{ gpu: { name: 'Карта', specs: { length: -1 } } }, { gpu: { name: 'Карта', specs: { power: 500 } } },
    { case: { name: 'X', specs: {}, url: 'javascript:alert(1)' } }, JSON.parse('{"__proto__":{}}')]) {
    assert.throws(() => parseBuildJSON(JSON.stringify({ ...own, hardware })));
  }
});

test('проверки учитывают число модулей, доступные разъёмы накопителя и отдельные штекеры БП', () => {
  const part = specs => ({ name: 'Модель', specs });
  const result = Object.fromEntries(compatibility({ ...initial, hardware: {
    cpu: part({ socket: 'AM5' }), motherboard: part({ socket: 'Socket AM5', memoryType: 'DDR5-SDRAM', slots: 2, capacity: 64, m2Slots: 0 }),
    ram: part({ memoryType: 'DDR5', capacity: 64, modules: 4 }), storage: part({ driveFormat: 'M.2' }),
    gpu: part({ minPower: 750, connectors: '2 × 8-pin' }), psu: part({ power: 650, connectors: '1 x 6+2-pin' }),
  } }));
  assert.match(result['Сокет процессора / плата'], /Подходит/);
  assert.match(result['Память / тип памяти платы'], /Подходит/);
  for (const row of ['Модули памяти / слоты платы', 'Разъём M.2 для накопителя / плата', 'Рекомендация видеокарты / мощность БП', 'Штекеры питания видеокарты / БП']) {
    assert.match(result[row], /Конфликт/);
  }
});
