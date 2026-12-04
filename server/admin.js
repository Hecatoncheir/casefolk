import { rows } from '../js/config.js';
import { buildShareURL } from '../js/share-links.js';
import { orderStatus, orderStatuses } from '../js/order-status.js';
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
const detailTitle = find('[data-order-title]');
const detailStatus = find('[data-detail-status]');
const deleteButton = find('[data-delete-order]');
const statusForm = find('[data-order-status-form]');
const statusSelect = statusForm.elements.status;
statusSelect.replaceChildren(...Object.entries(orderStatuses).map(([value, name]) => new Option(name, value)));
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

async function openOrder(id, { focus = false } = {}) {
  const request = ++detailRequest;
  detail.dataset.id = id;
  detail.hidden = true;
  detailStatus.textContent = 'Загрузка заказа…';
  try {
    const order = await getOrders(`/${encodeURIComponent(id)}`);
    if (request !== detailRequest) return;
    detailTitle.textContent = `Заказ №${order.number}`;
    statusSelect.value = orderStatus(order);
    statusSelect.disabled = false;
    statusForm.querySelector('button').disabled = false;
    deleteButton.disabled = false;
    find('[data-status-message]').textContent = '';
    showRows(find('[data-order-contact]'), [
      ['Имя', order.contact.name], ['Телефон', order.contact.phone], ['Электронная почта', order.contact.email],
      ['Комментарий', order.comment], ['Название сборки', order.buildName],
    ]);
    showRows(find('[data-order-config]'), rows(order.config));
    find('[data-open-constructor]').href = buildShareURL(order.config, order.buildName || `Заказ №${order.number}`, new URL('../', location.href));
    detail.hidden = false;
    detailStatus.textContent = '';
    if (focus) detailTitle.focus();
  } catch (error) {
    if (request !== detailRequest) return;
    detailStatus.textContent = error.message || 'Не удалось открыть заказ.';
    if (focus) detailStatus.focus();
  }
}

function openLinkedOrder() {
  const match = /^#orders\/(\d{19}-\d{2}_\d{2}_\d{4})$/.exec(location.hash);
  if (match) openOrder(match[1], { focus: true });
}

async function deleteOrder() {
  const { id } = detail.dataset;
  const title = detailTitle.textContent;
  if (!window.confirm(`Удалить «${title}»? Файл JSON будет удалён без возможности восстановления.`)) return;
  deleteButton.disabled = true;
  detailStatus.textContent = '';
  try {
    const response = await fetch(`./api/orders/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!response.ok) throw new Error();
    orders = orders.filter(order => order.id !== id);
    renderList();
    if (detail.dataset.id === id) {
      const restoreFocus = detail.contains(document.activeElement) || document.activeElement === document.body;
      detailRequest += 1;
      detail.hidden = true;
      delete detail.dataset.id;
      detailStatus.textContent = `${title} удалён.`;
      if (restoreFocus) (list.querySelector('[data-open-order]') || filters.elements.search).focus();
    }
  } catch {
    if (detail.dataset.id === id) detailStatus.textContent = 'Не удалось удалить заказ. Попробуйте ещё раз.';
  } finally {
    if (detail.dataset.id === id) deleteButton.disabled = false;
  }
}

statusForm.addEventListener('submit', async event => {
  event.preventDefault();
  const request = detailRequest;
  const button = statusForm.querySelector('button');
  const message = find('[data-status-message]');
  if (button.disabled) return;
  button.disabled = true;
  statusSelect.disabled = true;
  message.textContent = '';
  try {
    const response = await fetch(`./api/orders/${encodeURIComponent(detail.dataset.id)}/status`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: statusSelect.value }),
    });
    if (!response.ok) throw new Error();
    if (request === detailRequest) message.textContent = 'Статус сохранён.';
  } catch {
    if (request === detailRequest) message.textContent = 'Не удалось сохранить статус. Попробуйте ещё раз.';
  } finally {
    if (request === detailRequest) {
      button.disabled = false;
      statusSelect.disabled = false;
    }
  }
});

filters.addEventListener('submit', event => event.preventDefault());
filters.addEventListener('input', renderList);
bindOrderCalendar(find('[data-date-range]'));
bindNotifications();
exportButton.addEventListener('click', exportOrders);
deleteButton.addEventListener('click', deleteOrder);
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
window.addEventListener('hashchange', openLinkedOrder);
openLinkedOrder();
