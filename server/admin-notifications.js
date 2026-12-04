export function bindNotifications() {
  const find = selector => document.querySelector(selector);
  const orders = find('[data-orders-view]');
  const notifications = find('[data-notifications-view]');
  const ordersTab = find('[data-orders-tab]');
  const notificationsTab = find('[data-notifications-tab]');
  const form = find('[data-notifications-form]');
  const recipients = form.elements.recipients;
  const save = form.querySelector('button');
  const state = find('[data-mail-state]');
  const status = find('[data-mail-status]');
  let loaded = false;
  let busy = false;

  function setBusy(value) {
    busy = value;
    recipients.disabled = value || !loaded;
    save.disabled = value || !loaded;
  }

  async function settings(input) {
    const options = input ? {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipients: input }),
    } : {};
    const response = await fetch('./api/notifications', options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    recipients.value = result.recipients.join('\n');
    state.textContent = result.configured ? 'Новые заказы будут отправляться на указанные адреса.' : 'Для отправки писем настройте SMTP на сервере.';
  }

  async function navigate() {
    const show = location.hash === '#notifications';
    orders.hidden = show;
    notifications.hidden = !show;
    ordersTab.removeAttribute('aria-current');
    notificationsTab.removeAttribute('aria-current');
    (show ? notificationsTab : ordersTab).setAttribute('aria-current', 'page');
    if (!show || loaded || busy) return;
    setBusy(true);
    try {
      await settings();
      loaded = true;
    } catch (error) {
      status.textContent = error.message || 'Не удалось загрузить адреса.';
    } finally { setBusy(false); }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!loaded || busy) return;
    const input = recipients.value.split('\n').map(address => address.trim()).filter(Boolean);
    setBusy(true);
    status.textContent = '';
    try {
      await settings(input);
      status.textContent = 'Адреса сохранены.';
    } catch (error) {
      status.textContent = error.message || 'Не удалось сохранить адреса.';
    } finally { setBusy(false); }
  });
  window.addEventListener('hashchange', navigate);
  navigate();
}
