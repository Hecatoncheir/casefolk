import { rows } from '../js/config.js';
import { buildShareURL } from '../js/share-links.js';
import { bindOrderCalendar } from './order-calendar.js';
import { filterOrders } from './order-filters.js';
import { bindNotifications } from './admin-notifications.js';

const find = selector => document.querySelector(selector);
const filters = find('[data-filters]');
const list = find('[data-orders]');
const listStatus = find('[data-list-status]');
const exportButton = find('[data-export-orders]');
const exportStatus = find('[data-export-status]');
const detail = find('[data-detail]');
const detailStatus = find('[data-detail-status]');
let orders = [];
let detailRequest = 0;

async function getOrders(path = '') {
  const response = await fetch(`./api/orders${path}`);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function currentFilters() {
  return { search: filters.elements.search.value, from: filters.elements.from.value, to: filters.elements.to.value };
}

function renderList() {
  const matches = filterOrders(orders, currentFilters());
  list.replaceChildren(...matches.map(order => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const caption = document.createElement('small');
    const download = document.createElement('a');
    button.type = 'button';
    button.dataset.openOrder = order.id;
    button.textContent = `Заказ №${order.number}`;
    caption.textContent = `${order.date.split('-').reverse().join('.')} · ${order.contact.name}`;
    button.append(caption);
    download.className = 'cf-button cf-light';
    download.href = `./api/orders/${encodeURIComponent(order.id)}/export`;
    download.download = `${order.id}.json`;
    download.textContent = 'Экспорт';
    download.setAttribute('aria-label', `Экспорт заказа №${order.number}`);
    item.append(button, download);
    return item;
  }));
  listStatus.textContent = matches.length ? `Найдено: ${matches.length}` : 'Заказы не найдены.';
  exportButton.disabled = !matches.length || exportButton.hasAttribute('aria-busy');
}

async function exportOrders() {
  exportStatus.textContent = '';
  exportButton.disabled = true;
  exportButton.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('./api/orders/export', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(currentFilters()),
    });
    if (!response.ok) throw new Error();
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || 'casefolk-orders.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    exportStatus.textContent = 'Не удалось экспортировать заказы. Попробуйте ещё раз.';
  } finally {
    exportButton.removeAttribute('aria-busy');
    exportButton.disabled = list.childElementCount === 0;
  }
}

function showRows(target, entries) {
  target.replaceChildren(...entries.map(([key, value]) => {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    const definition = document.createElement('dd');
    term.textContent = key;
    definition.textContent = value || '—';
    row.append(term, definition);
    return row;
  }));
}

async function openOrder(id) {
  const request = ++detailRequest;
  detail.hidden = true;
  detailStatus.textContent = 'Загрузка заказа…';
  try {
    const order = await getOrders(`/${encodeURIComponent(id)}`);
    if (request !== detailRequest) return;
    find('[data-order-title]').textContent = `Заказ №${order.number}`;
    showRows(find('[data-order-contact]'), [
      ['Имя', order.contact.name], ['Телефон', order.contact.phone], ['Электронная почта', order.contact.email],
      ['Комментарий', order.comment], ['Название сборки', order.buildName],
    ]);
    showRows(find('[data-order-config]'), rows(order.config));
    find('[data-open-constructor]').href = buildShareURL(order.config, order.buildName || `Заказ №${order.number}`, new URL('../', location.href));
    detail.hidden = false;
    detailStatus.textContent = '';
  } catch (error) {
    if (request === detailRequest) detailStatus.textContent = error.message || 'Не удалось открыть заказ.';
  }
}

filters.addEventListener('submit', event => event.preventDefault());
filters.addEventListener('input', renderList);
bindOrderCalendar(find('[data-date-range]'));
bindNotifications();
exportButton.addEventListener('click', exportOrders);
list.addEventListener('click', event => {
  const button = event.target.closest('[data-open-order]');
  if (button) openOrder(button.dataset.openOrder);
});

try {
  orders = await getOrders();
  renderList();
} catch (error) {
  listStatus.textContent = error.message || 'Не удалось загрузить список заказов.';
}
