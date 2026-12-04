import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOrder, listOrders, readOrder, RequestError } from './orders.mjs';

const staticRoot = fileURLToPath(new URL('../dist/', import.meta.url));
const adminFiles = new Map([
  ['/admin/', new URL('./admin.html', import.meta.url)],
  ['/admin/admin.js', new URL('./admin.js', import.meta.url)],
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

async function sendFile(response, source, extension) {
  try {
    send(response, 200, await readFile(source), types[extension] || 'application/octet-stream');
  } catch (error) {
    if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) throw new RequestError(404, 'Страница не найдена.');
    throw error;
  }
}

async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
    throw new RequestError(415, 'Ожидается запрос в формате JSON.');
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > maxBodyBytes) {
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

export function createSite({
  directory = path.resolve('var/orders'), user = '', password = '', orderOrigin = '', trustProxy = false,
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

  async function admin(request, response, pathname, base) {
    if (!credentials) throw new RequestError(503, 'Вход в раздел заказов пока не настроен.');
    if (!['GET', 'HEAD'].includes(request.method)) throw new RequestError(405, 'Метод не поддерживается.');
    if (pathname === '/admin') return response.writeHead(308, { Location: `${base}/admin/` }).end();
    const authorization = /^Basic (\S+)$/i.exec(request.headers.authorization || '')?.[1] || '';
    if (!timingSafeEqual(credentials, digest(Buffer.from(authorization, 'base64')))) {
      return json(response, 401, { error: 'Введите логин и пароль.' }, {
        'WWW-Authenticate': 'Basic realm="Casefolk Orders", charset="UTF-8"',
      });
    }
    if (adminFiles.has(pathname)) return sendFile(response, adminFiles.get(pathname), pathname.endsWith('.js') ? '.js' : '.html');
    if (pathname === '/admin/api/orders') return json(response, 200, await listOrders(directory));
    const id = /^\/admin\/api\/orders\/([^/]+)$/.exec(pathname)?.[1];
    if (id) return json(response, 200, await readOrder(directory, id));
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
      if (pathname === '/api/order-options' && request.method === 'GET') {
        return json(response, 200, { enabled: ordersEnabled, origin: origin ? '' : publicOrigin?.origin || '' });
      }
      if (isAdmin || pathname === '/api/orders') {
        if (!origin) throw new RequestError(403, 'Откройте раздел заказов по HTTPS.');
        if (isAdmin) return await admin(request, response, pathname, base);
        if (request.method !== 'POST') throw new RequestError(405, 'Метод не поддерживается.');
        if (!ordersEnabled) throw new RequestError(503, 'Приём заказов пока не настроен.');
        if (request.headers.origin && request.headers.origin !== origin) throw new RequestError(403, 'Недопустимый источник запроса.');
        return json(response, 201, await createOrder(directory, await readJson(request)));
      }
      if (!['GET', 'HEAD'].includes(request.method)) throw new RequestError(405, 'Метод не поддерживается.');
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
