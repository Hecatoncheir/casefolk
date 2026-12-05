import { compatibility, components, partDescription, validHardware } from './hardware.js';

export const palette = [
  { id: 'sage', name: 'Шалфей', hex: '#7d896a', dark: false },
  { id: 'cream', name: 'Сливочный', hex: '#e8dfc8', dark: false },
  { id: 'graphite', name: 'Графит', hex: '#343936', dark: true },
  { id: 'terracotta', name: 'Терракота', hex: '#be745b', dark: false },
  { id: 'blue', name: 'Серо-голубой', hex: '#829ba6', dark: false },
  { id: 'white', name: 'Меловой', hex: '#f3f1e8', dark: false },
];

export const partOptions = {
  purpose: ['Игры и повседневные задачи', 'Работа и создание контента', 'Тихий домашний компьютер', 'Помогите определиться'],
  cpu: ['Помогите подобрать', 'Платформа AMD', 'Платформа Intel', 'У меня уже есть процессор'],
  ram: ['32 ГБ', '16 ГБ', '64 ГБ', 'Помогите подобрать', 'Используем мою память'],
  motherboard: ['Подобрать под процессор', 'ATX', 'microATX', 'Mini-ITX', 'У меня уже есть плата'],
  gpu: ['Подобрать под задачи и бюджет', 'Используем мою видеокарту', 'Без отдельной видеокарты'],
  storage: ['SSD 1 ТБ', 'SSD 2 ТБ', 'Используем мои накопители', 'Помогите подобрать'],
};

export const availablePanelTypes = ['mesh'];

export const initial = {
  version: 1, caseMode: 'print', hardware: {},
  page: 'home', stage: 'case', material: 'PETG', frame: 'sage', panel: 'cream',
  size: 'standard', panelType: 'mesh', fanSize: '120', fans: 3, view: 'outside',
  parts: Object.fromEntries(Object.entries(partOptions).map(([key, options]) => [key, options[0]])),
};

export const color = id => palette.find(item => item.id === id) || palette[0];
export const escape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export function maxFans(state) {
  if (state.size === 'expanded') return 6;
  return state.fanSize === '140' ? 4 : 5;
}

export function availableColors(material) {
  return material === 'PETG-CF' ? palette.filter(item => ['graphite', 'sage'].includes(item.id)) : palette;
}

export function normalize(state) {
  if (state.material === 'PETG-CF') {
    const allowed = availableColors(state.material).map(item => item.id);
    for (const key of ['frame', 'panel']) {
      if (!allowed.includes(state[key])) state[key] = 'graphite';
    }
  }
  state.fans = Math.max(0, Math.min(maxFans(state), state.fans));
  return state;
}

export const choices = {
  caseMode: ['print', 'own'], page: ['home', 'config', 'builds', 'orders'], stage: ['case', 'parts', 'summary'], material: ['PETG', 'PETG-CF'],
  frame: palette.map(item => item.id), panel: palette.map(item => item.id),
  size: ['standard', 'expanded'], panelType: ['mesh', 'clear'],
  fanSize: ['120', '140'], view: ['outside', 'inside'],
};

export function isConfiguration(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1) return false;
  if (value.caseMode !== undefined && !choices.caseMode.includes(value.caseMode)) return false;
  if (value.hardware !== undefined && !validHardware(value.hardware)) return false;
  if (!Object.entries(partOptions).every(([key, options]) => options.includes(value.parts?.[key]))) return false;
  if (value.caseMode === 'own') return true;
  const required = ['material', 'frame', 'panel', 'size', 'panelType', 'fanSize'];
  if (!required.every(key => choices[key].includes(value[key]))) return false;
  if (!Number.isInteger(value.fans) || value.fans < 0 || value.fans > maxFans(value)) return false;
  if (value.view !== undefined && !choices.view.includes(value.view)) return false;
  return ['frame', 'panel'].every(key => availableColors(value.material).some(item => item.id === value[key]));
}

export function sanitize(value) {
  const state = structuredClone(initial);
  if (!value || typeof value !== 'object' || value.version !== 1) return state;
  for (const [key, options] of Object.entries(choices)) {
    if (options.includes(value[key])) state[key] = value[key];
  }
  if (Number.isInteger(value.fans)) state.fans = value.fans;
  for (const [key, options] of Object.entries(partOptions)) {
    if (options.includes(value.parts?.[key])) state.parts[key] = value.parts[key];
  }
  if (validHardware(value.hardware)) state.hardware = structuredClone(value.hardware);
  return normalize(state);
}

export function dimensions(state) {
  return `${state.size === 'expanded' ? '433' : '353'} × 338 × 202 мм`;
}

const printSettings = ['material', 'frame', 'panel', 'size', 'panelType', 'fanSize', 'fans', 'view'];

export function snapshot(config) {
  const state = sanitize(config);
  if (state.caseMode === 'own') {
    for (const key of printSettings) delete state[key];
  } else {
    delete state.hardware.case;
  }
  return state;
}

export function rows(state) {
  const items = state.hardware || {};
  const casing = state.caseMode === 'own'
    ? [['Корпус', items.case ? partDescription(items.case) : 'Свой корпус']]
    : [
      ['Корпус', 'MODCASE HYPER'], ['Материал', state.material],
      ['Рама / панели', `${color(state.frame).name} / ${color(state.panel).name}`],
      ['Габариты', dimensions(state)], ['Панель', state.panelType === 'mesh' ? 'Сетчатая' : 'Прозрачная'],
      ['Вентиляторы', `${state.fans} × ${state.fanSize} мм`],
    ];
  const entries = [['Задачи', state.parts.purpose]];
  for (const [key, { label }] of Object.entries(components)) {
    if (key === 'case') continue;
    if (items[key]) entries.push([label, partDescription(items[key])]);
    else if (state.parts[key]) entries.push([key === 'ram' ? 'Память' : label, state.parts[key]]);
  }
  return [...casing, ...entries, ...compatibility(state)];
}

export function requestText(state) {
  return 'Casefolk · пример индивидуальной сборки\n\n' + rows(state).map(([key, value]) => `${key}: ${value}`).join('\n');
}
