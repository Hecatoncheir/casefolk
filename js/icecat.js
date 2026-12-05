export { identifyProduct } from './product-query.js';
import { components, numericFields, validHardware, validSpec } from './hardware.js';

const categories = {
  case: [237], cpu: [989], motherboard: [164], ram: [911], gpu: [170],
  storage: [1563, 219], psu: [963], cooler: [921],
};
const features = {
  maxGpu: 'Maximum graphics card length', maxCooler: 'Maximum CPU cooler height',
  boardFormats: 'Supported motherboard form factors', psuFormats: 'Supported power supply form factors',
  socket: 'Processor socket', slots: 'Number of memory slots', boardFormat: 'Motherboard form factor',
  length: 'Length', minPower: 'Minimum system power supply', power: 'Total power',
  psuFormat: 'Power supply unit (PSU) form factor', sockets: 'Supported processor sockets',
  interface: 'Interface', m2Slots: 'Number of M.2 (M) slots', sataPorts: 'Number of SATA III connectors',
};
function featureName(key, field) {
  switch (field) {
    case 'capacity': return key === 'ram' ? 'Internal memory' : 'Maximum internal memory';
    case 'memoryType': return key === 'ram' ? 'Internal memory type' : 'Supported memory types';
    case 'modules': return 'Memory layout (modules x size)';
    case 'connectors': return key === 'gpu' ? 'Supplementary power connectors' : '';
    default: return features[field];
  }
}

function featureValue(field, raw) {
  if (!raw) return;
  if (!numericFields.has(field)) return raw.trim();
  if (field === 'modules') return Number(/^(\d+)\s*[x×]/i.exec(raw)?.[1]);
  const match = /^(\d+(?:[.,]\d+)?)\s*([a-z]*)$/i.exec(raw.trim());
  if (!match) return;
  const n = Number(match[1].replace(',', '.'));
  const unit = match[2].toLowerCase();
  if (field === 'capacity') return unit === 'gb' ? n : undefined;
  if (['power', 'minPower'].includes(field)) return unit === 'w' ? n : undefined;
  if (['slots', 'm2Slots', 'sataPorts'].includes(field)) return unit === '' ? n : undefined;
  return { mm: n, cm: n * 10 }[unit];
}

export function icecatPart(category, data) {
  const info = data?.GeneralInfo;
  if (!info || !categories[category].includes(Number(info.Category?.CategoryID))) {
    throw new Error('Найденная карточка относится к другой категории. Проверьте раздел и артикул.');
  }
  const values = new Map((data.FeaturesGroups || []).flatMap(group => (group.Features || [])
    .map(item => [item.Feature?.Name?.Value, String(item.PresentationValue ?? '')])));
  const specs = {};
  for (const field of components[category].fields) {
    const raw = field === 'driveFormat' ? values.get('SSD form factor') || values.get('HDD size') : values.get(featureName(category, field));
    const value = featureValue(field, raw);
    if (validSpec(field, value)) specs[field] = value;
  }
  const model = info.ProductName || info.BrandPartCode || '';
  const code = info.BrandPartCode && !model.toLowerCase().includes(info.BrandPartCode.toLowerCase()) ? info.BrandPartCode : '';
  const name = [info.Brand, model, code].filter(Boolean).join(' ').slice(0, 160);
  const part = { name, specs, icecatId: String(info.IcecatId) };
  // Для этой карты в Icecat расходятся размеры с паспортом ASUS. Оставляем длину для сверки.
  if (category === 'gpu' && part.icecatId === '112655354') delete specs.length;
  if (!validHardware({ [category]: part })) throw new Error('В карточке недостаточно данных для импорта.');
  return part;
}

export async function lookupIcecat(category, { brand, code, gtin }, shopname, signal) {
  if (!gtin && (!brand || !code)) throw new Error('Для поиска укажите производителя и точный артикул или введите штрихкод.');
  const url = new URL('https://live.icecat.biz/api');
  url.search = new URLSearchParams({ lang: 'EN', shopname });
  if (brand && code) {
    url.searchParams.set('Brand', brand);
    url.searchParams.set('ProductCode', code);
  }
  if (gtin) url.searchParams.set('GTIN', gtin);
  let response;
  try { response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); }
  catch { throw new Error('Нет связи с Icecat. Можно повторить поиск или заполнить параметры вручную.'); }
  if ([403, 404].includes(response.status)) throw new Error('Карточка недоступна в Open Icecat. Укажите модель и параметры вручную.');
  if (!response.ok) throw new Error('Icecat временно недоступен. Повторите поиск или введите параметры вручную.');
  let result;
  try { result = await response.json(); }
  catch { throw new Error('Не удалось прочитать ответ Icecat. Можно ввести параметры вручную.'); }
  if (!result.data) throw new Error('Модель не найдена. Проверьте артикул или введите параметры вручную.');
  return icecatPart(category, result.data);
}
