export const components = {
  case: { label: 'Корпус', fields: ['maxGpu', 'maxCooler', 'boardFormats', 'psuFormats'] },
  cpu: { label: 'Процессор', fields: ['socket'] },
  motherboard: { label: 'Материнская плата', fields: ['socket', 'memoryType', 'slots', 'capacity', 'boardFormat', 'm2Slots', 'sataPorts'] },
  ram: { label: 'Оперативная память', fields: ['memoryType', 'modules', 'capacity'] },
  gpu: { label: 'Видеокарта', fields: ['length', 'minPower', 'connectors'] },
  storage: { label: 'Накопитель', fields: ['interface', 'driveFormat'] },
  psu: { label: 'Блок питания', fields: ['power', 'psuFormat', 'connectors'] },
  cooler: { label: 'Охлаждение процессора', fields: ['sockets', 'coolerHeight'] },
};

export const fieldLabels = {
  maxGpu: 'Допустимая длина видеокарты, мм', maxCooler: 'Допустимая высота кулера, мм',
  boardFormats: 'Форматы плат', psuFormats: 'Форматы блоков питания', socket: 'Сокет',
  memoryType: 'Тип памяти', slots: 'Слоты памяти', m2Slots: 'Разъёмы M.2 для SSD', sataPorts: 'Порты SATA', modules: 'Модулей в комплекте',
  capacity: 'Объём памяти, ГБ', boardFormat: 'Формат платы', length: 'Длина карты, мм',
  minPower: 'Рекомендованная мощность БП, Вт', connectors: 'Разъёмы питания видеокарты',
  interface: 'Интерфейс', driveFormat: 'Формат накопителя', power: 'Мощность, Вт',
  psuFormat: 'Формат блока питания', sockets: 'Поддерживаемые сокеты', coolerHeight: 'Высота воздушного кулера, мм',
};
export const numericFields = new Set(['maxGpu', 'maxCooler', 'slots', 'm2Slots', 'sataPorts', 'modules', 'capacity', 'length', 'minPower', 'power', 'coolerHeight']);
const counts = new Set(['slots', 'modules', 'm2Slots', 'sataPorts']);
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const shortText = (value, limit) => typeof value === 'string' && value.length <= limit && !/[\u0000-\u001f]/.test(value);

export function ozonLink(input) {
  if (typeof input !== 'string' || input.length > 1600 || /[\s\\]/.test(input)) return null;
  let url;
  try { url = new URL(input); } catch { return null; }
  if (url.protocol !== 'https:' || !['ozon.ru', 'www.ozon.ru', 'm.ozon.ru'].includes(url.hostname)
      || url.username || url.password || url.port) return null;
  const item = /^\/product\/(?:([a-z0-9-]+)-)?(\d{1,20})\/?$/i.exec(url.pathname);
  const short = /^\/t\/([\w-]{1,80})\/?$/.exec(url.pathname);
  if (!item && !short) return null;
  return item ? { url: 'https://www.ozon.ru/product/' + item[2] + '/', slug: item[1] || '', id: item[2] }
    : { url: 'https://ozon.ru/t/' + short[1] + '/', slug: '', id: '', token: short[1] };
}

export function validSpec(key, value) {
  if (!numericFields.has(key)) return shortText(value, 120) && Boolean(value.trim());
  return Number.isFinite(value) && (value > 0 || (value === 0 && ['m2Slots', 'sataPorts'].includes(key))) && value <= 100000 && (!counts.has(key) || Number.isInteger(value));
}

export function validHardware(items) {
  if (!record(items)) return false;
  return Object.entries(items).every(([key, part]) => {
    if (!Object.hasOwn(components, key) || !record(part) || !shortText(part.name, 160) || !part.name.trim()) return false;
    if (part.url !== undefined && (!shortText(part.url, 1600) || !ozonLink(part.url))) return false;
    if (part.productUrl !== undefined && (!part.url || !ozonLink(part.productUrl)?.id)) return false;
    if (part.icecatId !== undefined && !/^[1-9]\d{0,14}$/.test(typeof part.icecatId === 'string' ? part.icecatId : '')) return false;
    if (!Object.keys(part).every(k => ['name', 'url', 'productUrl', 'specs', 'icecatId'].includes(k))) return false;
    return record(part.specs) && Object.entries(part.specs).every(([k, v]) => components[key].fields.includes(k) && validSpec(k, v));
  });
}

export function partDescription(part) {
  const values = Object.entries(part.specs).map(([field, value]) => fieldLabels[field] + ' — ' + value);
  if (part.icecatId) values.push('Источник карточки — Icecat.biz №' + part.icecatId);
  if (part.url) values.push(part.url);
  return [part.name, ...values].join(' · ');
}

function types(value) {
  return String(value).split(/[,;/]/).map(s => s.toLowerCase().replace(/\([^)]*\)|socket|[-\s]/g, '').replace('microatx', 'matx').replace('miniitx', 'itx').replace('sdram', ''));
}

// Разъёмы 6+2 учитываются как отдельные штекеры и могут питать оба типа гнёзд.
function plugCounts(value = '') {
  const counts = { six: 0, eight: 0, split: 0, sixteen: 0 };
  for (const token of value.toLowerCase().split(/[,;]/)) {
    const match = /^\s*(?:(\d+)\s*[xх×]\s*)?(6\+2|6|8|16|12vhpwr|12v-2x6)(?:[- ]?(?:pin|пин))?\s*$/.exec(token);
    if (!match) return null;
    const type = { '6': 'six', '8': 'eight', '6+2': 'split' }[match[2]] || 'sixteen';
    counts[type] += Number(match[1] || 1);
  }
  return counts;
}

function powerPlugs(required, available) {
  const gpu = plugCounts(required);
  const psu = plugCounts(available);
  if (!gpu || !psu || gpu.split) return 'Уточните тип и количество разъёмов';
  const flexible = Math.max(0, gpu.eight - psu.eight) + Math.max(0, gpu.six - psu.six);
  return gpu.sixteen <= psu.sixteen && flexible <= psu.split ? 'Подходит' : 'Конфликт';
}

export function compatibility(state) {
  const parts = state.hardware || {};
  const own = state.caseMode === 'own';
  const chassis = own ? parts.case?.specs || {} : {
    maxGpu: state.size === 'standard' ? 337 : undefined, maxCooler: 168,
    boardFormats: 'ATX, microATX, Mini-ITX', psuFormats: 'ATX, SFX, SFX-L',
  };
  const checks = [];
  function compare(label, left, right, matches, format = String) {
    if (left == null || right == null) return checks.push([label, 'Нужны данные для проверки']);
    const values = format(left) + ' / ' + format(right);
    checks.push([label, (matches(left, right) ? 'Подходит' : 'Конфликт') + ' (' + values + ')']);
  }
  const fits = (value, limit) => value <= limit;
  const includes = (value, list) => types(list).includes(types(value)[0]);
  const mm = n => n + ' мм';
  if (!parts.motherboard && (parts.cpu || parts.ram || parts.storage)) checks.push(['Материнская плата', 'Укажите модель платы для проверки выбранных деталей']);
  if (parts.gpu && !parts.psu) checks.push(['Питание видеокарты', 'Укажите блок питания для проверки мощности']);
  if (parts.gpu) compare('Длина видеокарты / место в корпусе', parts.gpu.specs.length, chassis.maxGpu, fits, mm);
  if (parts.cooler) compare('Высота воздушного кулера / место в корпусе', parts.cooler.specs.coolerHeight, chassis.maxCooler, fits, mm);
  if (parts.motherboard) compare('Формат платы / корпус', parts.motherboard.specs.boardFormat, chassis.boardFormats, includes);
  if (parts.psu) compare('Формат БП / корпус', parts.psu.specs.psuFormat, chassis.psuFormats, includes);
  if (parts.cpu && parts.motherboard) compare('Сокет процессора / плата', parts.cpu.specs.socket, parts.motherboard.specs.socket, includes);
  if (parts.cpu && parts.cooler) compare('Сокет процессора / крепление кулера', parts.cpu.specs.socket, parts.cooler.specs.sockets, includes);
  if (parts.ram && parts.motherboard) {
    compare('Память / тип памяти платы', parts.ram.specs.memoryType, parts.motherboard.specs.memoryType, includes);
    compare('Модули памяти / слоты платы', parts.ram.specs.modules, parts.motherboard.specs.slots, fits);
    compare('Память / предел платы', parts.ram.specs.capacity, parts.motherboard.specs.capacity, fits, n => n + ' ГБ');
  }
  if (parts.storage && parts.motherboard) {
    const { driveFormat = '', interface: bus = '' } = parts.storage.specs;
    const board = parts.motherboard.specs;
    if (/^M\.2\b/i.test(driveFormat)) compare('Разъём M.2 для накопителя / плата', 1, board.m2Slots, fits);
    else if (/SATA|Serial ATA/i.test(bus)) compare('Порт SATA для накопителя / плата', 1, board.sataPorts, fits);
    else checks.push(['Подключение накопителя', 'Уточните формат накопителя и разъёмы платы']);
  }
  if (parts.psu && parts.gpu) {
    compare('Рекомендация видеокарты / мощность БП', parts.gpu.specs.minPower, parts.psu.specs.power, fits, n => n + ' Вт');
    checks.push(['Штекеры питания видеокарты / БП', powerPlugs(parts.gpu.specs.connectors, parts.psu.specs.connectors)]);
  }
  if (parts.cpu && parts.motherboard) checks.push(['Поддержка процессора в BIOS', 'Сверьте модель и ревизию платы со списком процессоров производителя']);
  return checks;
}
