import { rows } from '../js/config.js';
import { buildShareURL } from '../js/share-links.js';

const find = selector => document.querySelector(selector);
const filters = find('[data-filters]');
const list = find('[data-orders]');
const listStatus = find('[data-list-status]');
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

function renderList() {
  const search = filters.elements.search.value.trim().toLocaleLowerCase('ru');
  const from = filters.elements.from.value;
  const to = filters.elements.to.value;
  const matches = orders.filter(order => {
    const contact = [order.number, order.buildName, ...Object.values(order.contact)].join(' ').toLocaleLowerCase('ru');
    return contact.includes(search) && (!from || order.date >= from) && (!to || order.date <= to);
  });
  list.replaceChildren(...matches.map(order => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const caption = document.createElement('small');
    button.type = 'button';
    button.dataset.openOrder = order.id;
    button.textContent = `Заказ №${order.number}`;
    caption.textContent = `${order.date.split('-').reverse().join('.')} · ${order.contact.name}`;
    button.append(caption);
    item.append(button);
    return item;
  }));
  listStatus.textContent = matches.length ? `Найдено: ${matches.length}` : 'Заказы не найдены.';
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
