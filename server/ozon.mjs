import { ozonLink } from '../js/hardware.js';
import { modelInTitle } from '../js/product-query.js';

const redirectCodes = new Set([301, 302, 303, 307, 308]);
const maxPageBytes = 768 * 1024;

async function readProductPage(response) {
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html') || !response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (size < maxPageBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(Buffer.from(value.subarray(0, maxPageBytes - size)));
      size += value.byteLength;
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

function productNodes(value) {
  if (Array.isArray(value)) return value.flatMap(productNodes);
  if (!value || typeof value !== 'object') return [];
  if ([value['@type']].flat().includes('Product')) return [value];
  return Array.isArray(value['@graph']) ? value['@graph'].flatMap(productNodes) : [];
}

function productFromPage(html, id) {
  const products = [];
  for (const script of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    try { products.push(...productNodes(JSON.parse(script[1]))); } catch { /* Другие блоки могут содержать карточку. */ }
  }
  const eligible = products.filter(p => {
    const linked = [p.url, p['@id'], p.offers?.url].filter(v => typeof v === 'string').map(v => {
      try { return ozonLink(new URL(v, 'https://www.ozon.ru').href)?.id; } catch { return ''; }
    }).filter(Boolean);
    return linked.length ? linked.every(v => v === id) : String(p.sku ?? id) === id;
  });
  const primary = eligible.find(p => String(p.sku) === id) || (eligible.length === 1 ? eligible[0] : null);
  if (!primary) {
    const title = /<title\b[^>]*>([^<]{1,600})<\/title>/i.exec(html)?.[1];
    return title ? modelInTitle(title) : {};
  }
  const name = typeof primary.name === 'string' ? primary.name.trim().slice(0, 160) : '';
  const parsed = modelInTitle(name);
  const brand = typeof primary.brand === 'string' ? primary.brand : primary.brand?.name;
  const identifier = [primary.mpn, parsed.code, primary.model].find(v => typeof v === 'string' && v.trim());
  const code = identifier?.trim().slice(0, 100) || '';
  const gtin = [primary.gtin, primary.gtin13, primary.gtin12, primary.gtin14, primary.gtin8]
    .find(v => typeof v === 'string' && /^(?:\d{8}|\d{12,14})$/.test(v));
  return { name, brand: typeof brand === 'string' ? brand.trim().slice(0, 80) : parsed.brand, code, ...(gtin && { gtin }) };
}

export async function resolveOzon(token, request = fetch) {
  if (!/^[\w-]{1,80}$/.test(token)) throw new Error('Некорректная короткая ссылка Ozon.');
  const signal = AbortSignal.timeout(7000);
  let address = new URL('https://ozon.ru/t/' + token);
  let product;
  const visited = new Set();
  for (let hop = 0; hop < 6 && !visited.has(address.href); hop++) {
    visited.add(address.href);
    const link = ozonLink(address.href);
    if (!link || (product && link.id !== product.id)) break;
    if (link.id) {
      const hint = modelInTitle(link.slug);
      product = { id: link.id, productUrl: link.url, ...hint };
      if (hint.brand && hint.code) return product;
    }
    let response;
    try {
      response = await request(address, { redirect: 'manual', signal });
      if (redirectCodes.has(response.status)) {
        const next = response.headers.get('location');
        if (!next) break;
        address = new URL(next, address);
        continue;
      }
      if (product) {
        const meta = productFromPage(await readProductPage(response), link.id);
        return { ...product, ...meta, brand: meta.brand || product.brand, code: meta.code || product.code };
      }
    } catch { break; }
    finally { await response?.body?.cancel().catch(() => {}); }
    break;
  }
  if (product) return product;
  throw new Error('Не удалось открыть карточку по короткой ссылке Ozon. Проверьте ссылку или введите модель вручную.');
}
