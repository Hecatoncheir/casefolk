import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { get } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { escape, initial, rows } from '../js/config.js';
import { createSite } from '../server/app.mjs';
import { customerOrderEmail } from '../server/order-email.mjs';

const user = 'test-admin';
const password = 'test-password';
const authorization = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
const headers = { 'Content-Type': 'application/json' };
const sample = { config: initial, buildName: 'Рабочая сборка', contact: { name: 'Тестовый клиент', email: 'client@example.test' } };
const testSmtp = { host: 'smtp.resend.com', user: 'resend', password: 're_test', from: 'orders@example.test' };

async function startSite(t, directory, options = {}) {
  const server = createSite({ directory, user, password, ...options }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}/casefolk`;
}

async function orderDirectory(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'casefolk-orders-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('заказ сохраняется отдельным JSON и читается после перезапуска только с паролем', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory);
  const response = await fetch(`${base}/api/orders`, { method: 'POST', headers, body: JSON.stringify(sample) });
  assert.equal(response.status, 201);
  const { number } = await response.json();
  const [filename] = await readdir(directory);
  assert.match(filename, new RegExp(`^${number}-\\d{2}_\\d{2}_\\d{4}\\.json$`));
  const file = path.join(directory, filename);
  assert.equal((await stat(file)).mode & 0o077, 0);
  const stored = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(stored.config, initial);
  assert.equal(stored.contact.email, sample.contact.email);

  const restarted = await startSite(t, directory);
  for (const route of ['/admin/', '/admin/admin.js', '/admin/api/orders', `/admin/api/orders/${stored.id}`]) {
    const denied = await fetch(`${restarted}${route}`);
    assert.equal(denied.status, 401);
    assert.match(denied.headers.get('www-authenticate'), /^Basic /);
  }
  assert.equal((await fetch(`${restarted}/admin/`, { headers: { authorization: 'Basic d3Jvbmc=' } })).status, 401);
  const recovered = await fetch(`${restarted}/admin/api/orders/${stored.id}`, { headers: { authorization } });
  assert.deepEqual(await recovered.json(), stored);
  const listing = await fetch(`${restarted}/admin/api/orders`, { headers: { authorization } });
  assert.deepEqual((await listing.json()).map(order => order.number), [number]);
  assert.equal((await fetch(`${restarted}/var/orders/${filename}`)).status, 404);
});

test('свой корпус сохраняется в заказе и на странице статуса без настроек печати', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory);
  const hardware = { case: { name: 'Мой корпус', specs: { maxGpu: 280 } }, gpu: { name: 'Моя карта', specs: { length: 270 }, url: 'https://ozon.ru/t/MyCard?from=app', productUrl: 'https://www.ozon.ru/product/123456/' } };
  const response = await fetch(`${base}/api/orders`, {
    method: 'POST', headers, body: JSON.stringify({ ...sample, config: { ...initial, caseMode: 'own', hardware } }),
  });
  assert.equal(response.status, 201);
  const { number } = await response.json();
  const status = await (await fetch(`${base}/api/orders/${number}`)).json();
  const [file] = await readdir(directory);
  const stored = JSON.parse(await readFile(path.join(directory, file), 'utf8'));
  assert.deepEqual(stored.config, status.config);
  assert.deepEqual(status.config.hardware, hardware);
  assert.equal(status.config.material, undefined);
  assert.doesNotMatch(JSON.stringify(rows(status.config)), /HYPER|PETG/);
});

test('некорректные данные и заказ стеклянной панели отклоняются без записи', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory);
  for (const payload of [
    { ...sample, config: { ...initial, panelType: 'clear' } },
    { ...sample, contact: { name: 'Имя' } },
    { ...sample, contact: { name: 'Имя', phone: '123' } },
    { ...sample, contact: { name: 'Имя', email: 'не адрес' } },
  ]) {
    const response = await fetch(`${base}/api/orders`, { method: 'POST', headers, body: JSON.stringify(payload) });
    assert.equal(response.status, 400);
  }
  const crossOrigin = await fetch(`${base}/api/orders`, {
    method: 'POST', headers: { ...headers, Origin: 'https://other.example.test' }, body: JSON.stringify(sample),
  });
  assert.equal(crossOrigin.status, 403);
  const oversized = await fetch(`${base}/api/orders`, {
    method: 'POST', headers, body: JSON.stringify({ ...sample, comment: 'x'.repeat(65537) }),
  });
  assert.equal(oversized.status, 413);
  assert.deepEqual(await readdir(directory), []);
});

test('одновременные заказы получают разные номера и доступны в списке', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory);
  const results = await Promise.all(Array.from({ length: 5 }, async () => {
    const response = await fetch(`${base}/api/orders`, { method: 'POST', headers, body: JSON.stringify(sample) });
    assert.equal(response.status, 201);
    return (await response.json()).number;
  }));
  assert.equal(new Set(results).size, results.length);
  const listing = await fetch(`${base}/admin/api/orders`, { headers: { authorization } });
  assert.deepEqual(new Set((await listing.json()).map(order => order.number)), new Set(results));
  assert.equal((await readdir(directory)).length, results.length);
});

test('клиент узнаёт состав и статус по номеру, администратор обновляет статус', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory);
  const created = await fetch(`${base}/api/orders`, {
    method: 'POST', headers, body: JSON.stringify({ ...sample, comment: 'Личные пожелания' }),
  });
  assert.equal(created.status, 201);
  const receipt = await created.json();
  assert.deepEqual(Object.keys(receipt), ['number']);
  const { number } = receipt;
  const publicUrl = `${base}/api/orders/${number}`;
  const visible = await (await fetch(publicUrl)).json();
  assert.deepEqual(Object.keys(visible).sort(), ['config', 'date', 'number', 'status']);
  assert.deepEqual(visible.config, initial);
  assert.equal(visible.status, 'received');
  assert.equal((await fetch(`${base}/api/orders/0000000000000000000`)).status, 404);

  const list = await (await fetch(`${base}/admin/api/orders`, { headers: { authorization } })).json();
  const statusUrl = `${base}/admin/api/orders/${list[0].id}/status`;
  const body = JSON.stringify({ status: 'in_progress' });
  assert.equal((await fetch(statusUrl, { method: 'PUT', headers, body })).status, 401);
  const authHeaders = { ...headers, authorization };
  const foreign = { ...authHeaders, Origin: 'https://other.example.test' };
  assert.equal((await fetch(statusUrl, { method: 'PUT', headers: foreign, body })).status, 403);
  assert.equal((await fetch(statusUrl, { method: 'PUT', headers: authHeaders, body: '{"status":"unknown"}' })).status, 400);
  const updated = await fetch(statusUrl, { method: 'PUT', headers: authHeaders, body });
  assert.deepEqual(await updated.json(), { status: 'in_progress' });
  assert.equal((await (await fetch(publicUrl)).json()).status, 'in_progress');
  const saved = JSON.parse(await readFile(path.join(directory, `${list[0].id}.json`), 'utf8'));
  assert.equal(saved.comment, 'Личные пожелания');
  assert.equal(saved.status, 'in_progress');
});

test('клиентское письмо содержит номер, статус, состав и ссылку в обеих версиях', () => {
  const number = '1796375320641453692';
  const order = { ...sample, number, comment: 'Личные пожелания' };
  const { subject, text, html } = customerOrderEmail(order, 'https://casefolk.example.test');
  const url = `https://casefolk.example.test/casefolk/#/orders/${number}`;
  assert.equal(subject, `Заказ №${number}`);
  for (const body of [text, html]) {
    assert.ok(body.includes(number));
    assert.ok(body.includes(url));
    assert.match(body, /Статус — Принят/);
    assert.doesNotMatch(body, /Личные пожелания|client@example.test/);
  }
  for (const [label, value] of rows(initial)) {
    assert.ok(text.includes(`${label} — ${value}`));
    assert.ok(html.includes(`>${escape(label)}</th>`) && html.includes(`>${escape(value)}</td>`));
  }
});

test('после записи заказа HTML-письмо отправляется только на указанный клиентом адрес', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory, { smtp: testSmtp });
  const send = globalThis.fetch;
  const deliveries = [];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (url !== 'https://api.resend.com/emails') return send(url, options);
    deliveries.push({ ...JSON.parse(options.body), files: readdir(directory), key: options.headers['Idempotency-Key'] });
    return Promise.resolve(Response.json({ id: 'test-delivery' }));
  });
  const response = await fetch(`${base}/api/orders`, { method: 'POST', headers, body: JSON.stringify(sample) });
  assert.equal(response.status, 201);
  const { number } = await response.json();
  assert.equal(deliveries.length, 1);
  const [delivery] = deliveries;
  const [filename] = await delivery.files;
  assert.ok(filename.startsWith(`${number}-`));
  const stored = JSON.parse(await readFile(path.join(directory, filename), 'utf8'));
  assert.equal(stored.number, number);
  assert.deepEqual(delivery.to, [sample.contact.email]);
  assert.equal(delivery.from, 'orders@example.test');
  assert.equal(delivery.subject, `Casefolk Заказ №${number}`);
  assert.equal(delivery.key, `casefolk-order/${number}/customer`);
  assert.ok(delivery.html.includes(`href="${base}/#/orders/${number}"`));
  assert.match(delivery.html, /<h1[^>]*>Заказ принят<\/h1>/);
  assert.ok(delivery.text.includes(`${base}/#/orders/${number}`));

  const withoutEmail = { ...sample, contact: { name: 'Клиент с телефоном', phone: '+79991234567' } };
  const phoneOrder = await fetch(`${base}/api/orders`, { method: 'POST', headers, body: JSON.stringify(withoutEmail) });
  assert.equal(phoneOrder.status, 201);
  assert.equal(deliveries.length, 1);
});

test('уведомление администраторам содержит прямую ссылку и отдельный адрес для каждого получателя', { timeout: 5000 }, async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory, { smtp: testSmtp });
  const recipients = ['orders@example.test', 'manager@example.test'];
  const saved = await fetch(`${base}/admin/api/notifications`, {
    method: 'PUT', headers: { ...headers, authorization }, body: JSON.stringify({ recipients }),
  });
  assert.equal(saved.status, 200);
  const send = globalThis.fetch;
  const delivery = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (url !== 'https://api.resend.com/emails/batch') return send(url, options);
    delivery.resolve(JSON.parse(options.body));
    return Promise.resolve(Response.json({ data: [] }));
  });
  const response = await fetch(`${base}/api/orders`, {
    method: 'POST', headers, body: JSON.stringify({ ...sample, contact: { name: 'Имя', phone: '+79991234567' } }),
  });
  assert.equal(response.status, 201);
  const { number } = await response.json();
  const [order] = await (await fetch(`${base}/admin/api/orders`, { headers: { authorization } })).json();
  const messages = await delivery.promise;
  assert.deepEqual(messages.map(message => message.to), recipients.map(recipient => [recipient]));
  for (const { subject, html, text } of messages) {
    const url = `${base}/admin/#orders/${order.id}`;
    assert.equal(subject, `Casefolk Новый заказ №${number}`);
    assert.ok(html.includes(`href="${url}"`));
    assert.ok(text.includes(url));
    assert.match(html, /<h1[^>]*>Новый заказ<\/h1>/);
    assert.doesNotMatch(html + text, /79991234567/);
  }
  assert.equal((await fetch(`${base}/admin/api/orders/${order.id}`)).status, 401);
});

test('письмо о статусе уходит один раз после записи изменения и только клиенту с почтой', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory, { smtp: testSmtp });
  const auth = { ...headers, authorization };
  const send = globalThis.fetch;
  const deliveries = [];
  let orderFile;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (url !== 'https://api.resend.com/emails') return send(url, options);
    deliveries.push({ ...JSON.parse(options.body), key: options.headers['Idempotency-Key'], saved: orderFile && readFile(orderFile, 'utf8') });
    return Promise.resolve(Response.json({ id: 'test-delivery' }));
  });
  const create = async payload => (await (await fetch(`${base}/api/orders`, {
    method: 'POST', headers, body: JSON.stringify(payload),
  })).json()).number;
  const number = await create(sample);
  const phoneNumber = await create({ ...sample, contact: { name: 'Имя', phone: '+79991234567' } });
  const list = await (await fetch(`${base}/admin/api/orders`, { headers: auth })).json();
  const orderId = orderNumber => list.find(order => order.number === orderNumber).id;
  orderFile = path.join(directory, `${orderId(number)}.json`);
  const update = (orderNumber, status) => fetch(`${base}/admin/api/orders/${orderId(orderNumber)}/status`, {
    method: 'PUT', headers: auth, body: JSON.stringify({ status }),
  });
  assert.equal((await update(number, 'received')).status, 200);
  assert.equal((await update(phoneNumber, 'in_progress')).status, 200);
  assert.ok((await Promise.all([update(number, 'in_progress'), update(number, 'in_progress')])).every(response => response.ok));
  assert.equal(deliveries.length, 2);
  const [, message] = deliveries;
  assert.deepEqual(message.to, [sample.contact.email]);
  assert.equal(message.subject, `Casefolk Обновлён статус заказа №${number}`);
  assert.equal(JSON.parse(await message.saved).status, 'in_progress');
  assert.match(message.html, /<h1[^>]*>Статус заказа изменился<\/h1>/);
  for (const body of [message.text, message.html]) {
    assert.match(body, /Статус — В работе/);
    assert.ok(body.includes(`${base}/#/orders/${number}`));
  }
  assert.equal((await update(number, 'received')).status, 200);
  assert.equal((await update(number, 'in_progress')).status, 200);
  assert.equal(deliveries.length, 4);
  assert.equal(new Set(deliveries.map(item => item.key)).size, 4);
  await Promise.all(deliveries.map(item => item.saved));
});

test('удаление требует авторизации и убирает только файл выбранного заказа', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory);
  const auth = { ...headers, authorization };
  const create = () => fetch(`${base}/api/orders`, { method: 'POST', headers, body: JSON.stringify(sample) });
  const created = await create();
  assert.equal(created.status, 201);
  const { number } = await created.json();
  assert.equal((await create()).status, 201);
  const [filename] = (await readdir(directory)).filter(name => name.startsWith(`${number}-`));
  const order = `${base}/admin/api/orders/${filename.slice(0, -5)}`;

  assert.equal((await fetch(order, { method: 'DELETE' })).status, 401);
  assert.equal((await fetch(order, { method: 'DELETE', headers: { ...auth, Origin: 'https://other.example.test' } })).status, 403);
  assert.equal((await fetch(`${base}/admin/api/orders/notification-recipients`, { method: 'DELETE', headers: auth })).status, 404);
  assert.equal((await readdir(directory)).length, 2);

  const [removed, updated] = await Promise.all([
    fetch(order, { method: 'DELETE', headers: auth }),
    fetch(`${order}/status`, { method: 'PUT', headers: auth, body: JSON.stringify({ status: 'in_progress' }) }),
  ]);
  assert.equal(removed.status, 204);
  assert.ok([200, 404].includes(updated.status));
  assert.equal((await fetch(order, { method: 'DELETE', headers: auth })).status, 204);
  assert.equal((await fetch(`${order}/export`, { headers: auth })).status, 404);
  assert.equal((await fetch(`${base}/api/orders/${number}`)).status, 404);
  const remaining = await (await fetch(`${base}/admin/api/orders`, { headers: auth })).json();
  assert.equal(remaining.length, 1);
  assert.notEqual(remaining[0].number, number);
  assert.deepEqual(await readdir(directory), [`${remaining[0].id}.json`]);
});

test('экспорт требует входа и сохраняет полные данные выбранных заказов', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory);
  for (const name of ['Анна', 'Борис']) {
    const response = await fetch(`${base}/api/orders`, {
      method: 'POST', headers, body: JSON.stringify({ ...sample, contact: { ...sample.contact, name }, comment: 'Уточнить сроки' }),
    });
    assert.equal(response.status, 201);
  }
  const admin = `${base}/admin/api/orders`;
  const listing = await fetch(admin, { headers: { authorization } });
  const selected = (await listing.json()).find(order => order.contact.name === 'Анна');
  const body = JSON.stringify({ search: ' АННА ', from: selected.date, to: selected.date });
  assert.equal((await fetch(`${admin}/export`, { method: 'POST', headers, body })).status, 401);
  assert.equal((await fetch(`${admin}/${selected.id}/export`)).status, 401);
  const authHeaders = { ...headers, authorization };
  const invalidOrigin = await fetch(`${admin}/export`, {
    method: 'POST', headers: { ...authHeaders, Origin: 'https://other.example.test' }, body,
  });
  assert.equal(invalidOrigin.status, 403);
  const combined = await fetch(`${admin}/export`, { method: 'POST', headers: authHeaders, body });
  assert.equal(combined.status, 200);
  assert.match(combined.headers.get('content-disposition'), /^attachment; filename="casefolk-orders-\d{4}-\d{2}-\d{2}\.json"$/);
  const single = await fetch(`${admin}/${selected.id}/export`, { headers: authHeaders });
  assert.equal(single.status, 200);
  assert.equal(single.headers.get('content-disposition'), `attachment; filename="${selected.id}.json"`);
  const stored = JSON.parse(await readFile(path.join(directory, `${selected.id}.json`), 'utf8'));
  assert.deepEqual(await single.json(), stored);
  assert.deepEqual(await combined.json(), [stored]);
  const outside = await fetch(`${admin}/export`, { method: 'POST', headers: authHeaders, body: '{"from":"2099-01-01"}' });
  assert.deepEqual(await outside.json(), []);
});

test('администратор сохраняет адреса уведомлений отдельно от заказов', async t => {
  const directory = await orderDirectory(t);
  const base = await startSite(t, directory);
  const route = `${base}/admin/api/notifications`;
  const recipients = ['orders@example.test', 'operations@example.test'];
  const body = JSON.stringify({ recipients: [...recipients, recipients[0]] });
  assert.equal((await fetch(route)).status, 401);
  assert.equal((await fetch(route, { method: 'PUT', headers, body })).status, 401);
  const invalid = await fetch(route, {
    method: 'PUT', headers: { ...headers, authorization }, body: JSON.stringify({ recipients: ['test@example.test\r\nX-Header: test'] }),
  });
  assert.equal(invalid.status, 400);
  const saved = await fetch(route, { method: 'PUT', headers: { ...headers, authorization }, body });
  assert.deepEqual(await saved.json(), { recipients, configured: false });
  const restarted = await startSite(t, directory);
  const settings = await fetch(`${restarted}/admin/api/notifications`, { headers: { authorization } });
  assert.deepEqual(await settings.json(), { recipients, configured: false });
  const listing = await fetch(`${restarted}/admin/api/orders`, { headers: { authorization } });
  assert.deepEqual(await listing.json(), []);
});

test('публичный HTTP направляет к HTTPS, а административный вход остаётся закрытым', async t => {
  const directory = await orderDirectory(t);
  const options = { orderOrigin: 'https://orders.example.test' };
  const base = await startSite(t, directory, options);
  const proxy = await startSite(t, directory, { ...options, trustProxy: true });
  const host = { Host: 'orders.example.test' };
  const [publicOptions] = await once(get(`${base}/api/order-options`, { headers: host }), 'response');
  const body = await Array.fromAsync(publicOptions.setEncoding('utf8'));
  assert.deepEqual(JSON.parse(body.join('')), { enabled: false, origin: 'https://orders.example.test' });
  const forwarded = { ...host, authorization, 'X-Forwarded-Proto': 'https' };
  const [insecure] = await once(get(`${base}/admin/`, { headers: forwarded }), 'response');
  insecure.resume();
  assert.equal(insecure.statusCode, 403);
  assert.equal(insecure.headers['www-authenticate'], undefined);
  const [secure] = await once(get(`${proxy}/admin/`, { headers: forwarded }), 'response');
  secure.resume();
  assert.equal(secure.statusCode, 200);
});
