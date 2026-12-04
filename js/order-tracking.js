import { escape, rows } from './config.js';
import { orderStatus, orderStatuses } from './order-status.js';

export function bindOrderTracking(root) {
  const find = selector => root.querySelector(selector);
  const form = find('[data-tracking-form]');
  const input = form.elements.number;
  const message = find('[data-tracking-message]');
  const result = find('[data-tracking-result]');
  let latest = 0;

  async function show(number) {
    const request = ++latest;
    result.hidden = true;
    input.value = number;
    message.textContent = number ? 'Ищем заказ…' : 'Введите номер из подтверждения или письма.';
    if (!number) return;
    try {
      const response = await fetch(`./api/orders/${encodeURIComponent(number)}`);
      if (request !== latest) return;
      if (response.status === 404) throw new Error('Заказ не найден. Проверьте номер.');
      if (!response.ok) throw new Error('Не удалось проверить статус. Попробуйте ещё раз.');
      const order = await response.json();
      if (request !== latest) return;
      find('[data-tracking-title]').textContent = `Заказ №${order.number}`;
      find('[data-tracking-status]').textContent = `${orderStatuses[orderStatus(order)]} · ${order.date.split('-').reverse().join('.')}`;
      find('[data-tracking-config]').innerHTML = rows(order.config).map(([label, value]) => `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('');
      result.hidden = false;
      message.textContent = '';
    } catch (error) {
      if (request === latest) message.textContent = error instanceof TypeError || error instanceof SyntaxError ? 'Не удалось проверить статус. Попробуйте ещё раз.' : error.message;
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const number = input.value.trim();
    const hash = `#/orders/${encodeURIComponent(number)}`;
    if (location.hash === hash) show(number);
    else location.hash = hash;
  });
  return show;
}
