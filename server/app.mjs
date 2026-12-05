import { resolveOzon } from './ozon.mjs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOrder, listOrders, readOrder, readOrders, readPublicOrder, removeOrder, RequestError, updateOrderStatus } from './orders.mjs';
import { filterOrders } from './order-filters.js';
import { configuredSmtp, notifyNewOrder, notifyOrderStatus, readRecipients, saveRecipients } from './notifications.mjs';

const staticRoot = fileURLToPath(new URL('../dist/', import.meta.url));
const adminFiles = new Map([
  ['/admin/', new URL('./admin.html', import.meta.url)],
  ['/admin/admin.js', new URL('./admin.js', import.meta.url)],
  ['/admin/order-calendar.js', new URL('./order-calendar.js', import.meta.url)],
  ['/admin/order-filters.js', new URL('./order-filters.js', import.meta.url)],
  ['/admin/admin-notifications.js', new URL('./admin-notifications.js', import.meta.url)],
]);
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip',
};
const maxBodyBytes = 16 * 1024;
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
const digest = value => createHash('sha256').update(value).digest();

function send(response, status, body, type, headers = {}) {
  response.writeHead(status, { 'Content-Type': type, ...headers });
  response.end(body);
}

function json(response, status, value, headers) {
  send(response, status, JSON.stringify(value), 'application/json; charset=utf-8', headers);
}

function downloadJson(response, value, filename) {
  send(response, 200, `${JSON.stringify(value, null, 2)}\n`, 'application/json; charset=utf-8', {
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
}

async function sendFile(response, source, extension) {
  try {
    send(response, 200, await readFile(source), types[extension] || 'application/octet-stream');
  } catch (error) {
    if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) throw new RequestError(404, 'Страница не найдена.');
    throw error;
  }
}

async function readJson(request, limit = maxBodyBytes) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
    throw new RequestError(415, 'Ожидается запрос в формате JSON.');
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > limit) {
      request.resume();
      throw new RequestError(413, 'Превышен допустимый размер заказа.');
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new RequestError(400, 'Не удалось прочитать заказ.'); }
}

function trustedOrigin(request, publicOrigin, trustProxy) {
  const direct = new URL(`http://${request.headers.host || 'localhost'}`);
  if (loopback.has(request.socket.remoteAddress) && localHosts.has(direct.hostname)) return direct.origin;
  if (trustProxy && publicOrigin?.host === direct.host && request.headers['x-forwarded-proto'] === 'https') return publicOrigin.origin;
  return '';
}

function requireMatchingOrigin(request, origin) {
  if (request.headers.origin && request.headers.origin !== origin) throw new RequestError(403, 'Недопустимый источник запроса.');
}

function validateFilters(filters) {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) throw new RequestError(400, 'Проверьте фильтры экспорта.');
  const { search = '', from = '', to = '' } = filters;
  if ([search, from, to].some(value => typeof value !== 'string') || [from, to].some(day => day && !/^\d{4}-\d{2}-\d{2}$/.test(day))) {
    throw new RequestError(400, 'Проверьте фильтры экспорта.');
  }
  return { search, from, to };
}

export function createSite({
  directory = path.resolve('var/orders'), user = '', password = '', orderOrigin = '', trustProxy = false, smtp: smtpOptions,
} = {}) {
  if (!path.relative(staticRoot, path.resolve(directory)).startsWith('..')) {
    throw new Error('Папка заказов должна находиться вне dist/.');
  }
  const publicOrigin = orderOrigin ? new URL(orderOrigin) : null;
  if (publicOrigin && (publicOrigin.protocol !== 'https:' || publicOrigin.href !== `${publicOrigin.origin}/`)) {
    throw new Error('CASEFOLK_ORDER_ORIGIN должен быть HTTPS-адресом без пути.');
  }
  if (user.includes(':')) throw new Error('Имя администратора должно быть без двоеточий.');
  const credentials = user && password ? digest(`${user}:${password}`) : null;
  const smtp = configuredSmtp(smtpOptions);

  async function admin(request, response, pathname, base, origin) {
    if (!credentials) throw new RequestError(503, 'Вход в раздел заказов пока не настроен.');
    const exportList = pathname === '/admin/api/orders/export' && request.method === 'POST';
    const saveMail = pathname === '/admin/api/notifications' && request.method === 'PUT';
    const statusMatch = /^\/admin\/api\/orders\/([^/]+)\/status$/.exec(pathname);
    const saveStatus = statusMatch && request.method === 'PUT';
    const orderMatch = /^\/admin\/api\/orders\/([^/]+)(\/export)?$/.exec(pathname);
    const deleteOrder = orderMatch && !orderMatch[2] && request.method === 'DELETE';
    if (!exportList && !saveMail && !saveStatus && !deleteOrder && !['GET', 'HEAD'].includes(request.method)) throw new RequestError(405, 'Метод не поддерживается.');
    if (pathname === '/admin') return response.writeHead(308, { Location: `${base}/admin/` }).end();
    const authorization = /^Basic (\S+)$/i.exec(request.headers.authorization || '')?.[1] || '';
    if (!timingSafeEqual(credentials, digest(Buffer.from(authorization, 'base64')))) {
      return json(response, 401, { error: 'Введите логин и пароль.' }, {
        'WWW-Authenticate': 'Basic realm="Casefolk Orders", charset="UTF-8"',
      });
    }
    if (adminFiles.has(pathname)) return sendFile(response, adminFiles.get(pathname), pathname.endsWith('.js') ? '.js' : '.html');
    if (saveMail) {
      requireMatchingOrigin(request, origin);
      const input = await readJson(request);
      return json(response, 200, { recipients: await saveRecipients(directory, input?.recipients), configured: Boolean(smtp) });
    }
    if (pathname === '/admin/api/notifications') return json(response, 200, { recipients: await readRecipients(directory), configured: Boolean(smtp) });
    if (pathname === '/admin/api/orders') return json(response, 200, await listOrders(directory));
    if (saveStatus) {
      requireMatchingOrigin(request, origin);
      const input = await readJson(request);
      const { order, changed } = await updateOrderStatus(directory, statusMatch[1], input?.status);
      if (smtp && changed && order.contact.email) notifyOrderStatus(smtp, order, origin).catch(error => {
        console.error('Проблема с уведомлением о статусе заказа:', order.number, error.message);
      });
      return json(response, 200, { status: input.status });
    }
    if (exportList) {
      requireMatchingOrigin(request, origin);
      const filters = validateFilters(await readJson(request));
      const orders = filterOrders(await readOrders(directory), filters);
      return downloadJson(response, orders, `casefolk-orders-${new Date().toISOString().slice(0, 10)}.json`);
    }
    if (orderMatch) {
      const [, id, exportOrder] = orderMatch;
      if (deleteOrder) {
        requireMatchingOrigin(request, origin);
        await removeOrder(directory, id);
        return response.writeHead(204).end();
      }
      const order = await readOrder(directory, id);
      return exportOrder ? downloadJson(response, order, `${id}.json`) : json(response, 200, order);
    }
    throw new RequestError(404, 'Страница не найдена.');
  }

  return http.createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const url = new URL(request.url, 'http://localhost');
      const decoded = decodeURIComponent(url.pathname);
      const base = /^\/casefolk(?=\/|$)/.exec(decoded)?.[0] || '';
      const pathname = decoded.slice(base.length) || '/';
      const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/');
      const origin = trustedOrigin(request, publicOrigin, trustProxy);
      const ordersEnabled = Boolean(origin && (credentials || !publicOrigin));
      const shortLink = /^\/api\/ozon\/([\w-]{1,80})$/.exec(pathname);
      if (shortLink && request.method === 'GET') {
        const headers = { 'Access-Control-Allow-Origin': '*' };
        try {
          const item = await resolveOzon(shortLink[1]);
          return json(response, 200, item, headers);
        } catch (error) {
          return json(response, 502, { error: error.message }, headers);
        }
      }
      if (pathname === '/api/order-options' && request.method === 'GET') {
        return json(response, 200, { enabled: ordersEnabled, origin: origin ? '' : publicOrigin?.origin || '' });
      }
      if (isAdmin || pathname === '/api/orders') {
        if (!origin) throw new RequestError(403, 'Откройте раздел заказов по HTTPS.');
        if (isAdmin) return await admin(request, response, pathname, base, origin);
        if (request.method !== 'POST') throw new RequestError(405, 'Метод не поддерживается.');
        if (!ordersEnabled) throw new RequestError(503, 'Приём заказов пока не настроен.');
        requireMatchingOrigin(request, origin);
        const order = await createOrder(directory, await readJson(request, 64 * 1024));
        if (smtp) notifyNewOrder(directory, smtp, order, origin).catch(error => {
          console.error('Проблема с уведомлением о заказе:', order.number, error.message);
        });
        return json(response, 201, { number: order.number });
      }
      if (!['GET', 'HEAD'].includes(request.method)) throw new RequestError(405, 'Метод не поддерживается.');
      const orderNumber = /^\/api\/orders\/([^/]+)$/.exec(pathname)?.[1];
      if (orderNumber) return json(response, 200, await readPublicOrder(directory, orderNumber));
      if (decoded === '/' || decoded === '/casefolk') return response.writeHead(308, { Location: `/casefolk/${url.search}` }).end();
      const resource = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
      const target = path.resolve(staticRoot, `.${resource}`);
      if (path.relative(staticRoot, target).startsWith('..')) throw new RequestError(404, 'Страница не найдена.');
      return await sendFile(response, target, path.extname(target));
    } catch (error) {
      if (error instanceof RequestError) return json(response, error.status, { error: error.message });
      if (error instanceof URIError) return json(response, 400, { error: 'Некорректный адрес.' });
      console.error('Ошибка сервера Casefolk:', error.code || error.name);
      return json(response, 500, { error: 'Не удалось выполнить запрос. Попробуйте ещё раз.' });
    }
  });
}
