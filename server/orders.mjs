import { randomInt, randomUUID } from 'node:crypto';
import { link, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cleanName } from '../js/build-files.js';
import { availablePanelTypes, isConfiguration, snapshot } from '../js/config.js';
import { orderStatus, orderStatuses } from '../js/order-status.js';
import { validMailbox } from './email-address.mjs';

const fileKey = /^\d{19}-\d{2}_\d{2}_\d{4}$/;
const pendingWrites = new Map();
const calendar = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric',
});

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function field(value, maxLength) {
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new RequestError(400, 'Проверьте длину полей формы.');
  }
  return value.trim();
}

function validateOrder(payload) {
  if (!isConfiguration(payload?.config) || (payload.config.caseMode !== 'own' && !availablePanelTypes.includes(payload.config.panelType))) {
    throw new RequestError(400, 'Проверьте параметры сборки. Сейчас доступна сетчатая боковая панель.');
  }
  const name = field(payload.contact?.name, 80);
  const phone = field(payload.contact?.phone ?? '', 32);
  const email = field(payload.contact?.email ?? '', 160);
  const comment = field(payload.comment ?? '', 1000);
  if (!name || (!phone && !email)) throw new RequestError(400, 'Укажите имя и телефон или электронную почту.');
  if (phone && (!/^[\d+().\s-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, '')))) {
    throw new RequestError(400, 'Проверьте номер телефона.');
  }
  if (email && !validMailbox(email)) throw new RequestError(400, 'Проверьте адрес электронной почты.');
  return { buildName: cleanName(payload.buildName), config: snapshot(payload.config), contact: { name, phone, email }, comment };
}

export async function createOrder(directory, payload) {
  const data = validateOrder(payload);
  const date = new Date();
  const [day, month, year] = calendar.format(date).split('/');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = path.join(directory, `.${randomUUID()}.tmp`);

  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const number = `${date.getTime()}${randomInt(100000, 1000000)}`;
      const id = `${number}-${day}_${month}_${year}`;
      const order = { id, number, date: `${year}-${month}-${day}`, createdAt: date.toISOString(), status: 'received', ...data };
      await writeFile(temporary, `${JSON.stringify(order, null, 2)}\n`, { mode: 0o600, flush: true });
      try {
        // Публикуем готовый файл одним действием без перезаписи существующего заказа.
        await link(temporary, path.join(directory, `${id}.json`));
        return order;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    throw new Error('Не удалось выделить номер заказа.');
  } finally {
    await rm(temporary, { force: true });
  }
}

function orderFile(directory, id) {
  if (!fileKey.test(id)) throw new RequestError(404, 'Заказ не найден.');
  return path.resolve(directory, `${id}.json`);
}

export async function readOrder(directory, id) {
  const file = orderFile(directory, id);
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new RequestError(404, 'Заказ не найден.');
    throw error;
  }
}

async function orderKeys(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return entries.filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => entry.name.slice(0, -5)).filter(key => fileKey.test(key));
}

export async function readOrders(directory) {
  const orders = await Promise.all((await orderKeys(directory)).sort().reverse().map(key => readOrder(directory, key).catch(error => {
    if (error.status === 404) return null;
    throw error;
  })));
  return orders.filter(Boolean);
}

export async function readPublicOrder(directory, number) {
  if (!/^\d{19}$/.test(number)) throw new RequestError(404, 'Заказ не найден. Проверьте номер.');
  const key = (await orderKeys(directory)).find(id => id.startsWith(`${number}-`));
  if (!key) throw new RequestError(404, 'Заказ не найден. Проверьте номер.');
  const order = await readOrder(directory, key);
  return { number: order.number, date: order.date, config: snapshot(order.config), status: orderStatus(order) };
}

async function writeOrder(file, write) {
  const previous = pendingWrites.get(file) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(write);
  pendingWrites.set(file, current);
  try {
    return await current;
  } finally {
    if (pendingWrites.get(file) === current) pendingWrites.delete(file);
  }
}

export async function updateOrderStatus(directory, id, status) {
  if (typeof status !== 'string' || !Object.hasOwn(orderStatuses, status)) throw new RequestError(400, 'Выберите статус заказа.');
  const file = orderFile(directory, id);
  return writeOrder(file, async () => {
    const order = await readOrder(directory, id);
    if (orderStatus(order) === status) return { order, changed: false };
    const updated = { ...order, status };
    const temporary = path.join(directory, `.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, `${JSON.stringify(updated, null, 2)}\n`, { flag: 'wx', mode: 0o600, flush: true });
      await rename(temporary, file);
    } finally {
      await rm(temporary, { force: true });
    }
    return { order: updated, changed: true };
  });
}

export async function removeOrder(directory, id) {
  const file = orderFile(directory, id);
  await writeOrder(file, () => rm(file, { force: true }));
}

export async function listOrders(directory) {
  return (await readOrders(directory)).map(({ id, number, date, createdAt, buildName, contact }) => ({
    id, number, date, createdAt, buildName, contact,
  }));
}
