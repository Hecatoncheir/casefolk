import { ozonLink } from './hardware.js';

const brands = ['Kingston', 'ASUS', 'Gigabyte', 'MSI', 'ASRock', 'AMD', 'Intel', 'Samsung',
  'Corsair', 'Crucial', 'Seagate', 'Western Digital', 'WD', 'ADATA', 'Palit', 'Zotac', 'Sapphire',
  'Noctua', 'be quiet!', 'DeepCool', 'Cooler Master', 'Thermaltake', 'Fractal Design', 'Chieftec', 'Patriot'];
const slugify = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// В ссылках Ozon разделители в артикулах и словах заголовка выглядят одинаково.
const productCodes = [
  /\bkf\d[a-z\d]+-\d{1,3}\b/i, /\bskc\d+[a-z]*-\d+g\b/i,
  /\b(?:dual|tuf|rog-strix)-(?:rtx|rx)\d+[a-z]*-[a-z\d]+(?:-(?:evo|white|v\d))?\b/i,
  /\b(?:bx\d+[a-z\d]+|st\d+[a-z]\w*|bk\d{3}|90[a-z\d]+-[a-z\d]+)\b/i,
  /\bgv-[a-z][a-z\d]+(?:-[a-z\d]+){0,3}?-\d+g[d]?\b/i,
  /\b(?:ct\d+[a-z\d]+|mz-[a-z\d]+(?:bw|cw)|wd[a-z\d]{6,})\b/i,
  /\b(?:cc|cp)-\d{7}-[a-z]{2}\b/i, /\b100-\d{9}(?:box|wof)?\b/i,
];

export function modelInTitle(title) {
  const slug = slugify(title);
  const brand = brands.find(b => ('-' + slug + '-').includes('-' + slugify(b) + '-')) || '';
  const match = productCodes.map(re => re.exec(slug)).find(Boolean);
  let code = match?.[0].toUpperCase() || '';
  if (code.startsWith('SKC')) code = code.replace(/-(\d+G)$/, '/$1');
  return { brand, code };
}

export function identifyProduct(input) {
  const shared = input.match(/(?:^|\s)(https:\/\/(?:www\.|m\.)?ozon\.ru\/[^\s]+)/i);
  const text = shared ? shared[1] : input.trim();
  if (/^(?:https?:\/\/|www\.|ozon\.ru\/)/i.test(text)) {
    const source = text.includes('://') ? text : 'https://' + text;
    const link = ozonLink(source);
    if (!link) throw new Error('Вставьте ссылку на отдельный товар Ozon. Страница бренда или подборки не указывает модель.');
    return { ...modelInTitle(link.slug), url: source };
  }
  if (/^(?:\d{8}|\d{12,14})$/.test(text)) return { gtin: text };
  const split = /^(.+?)\s+(.+)$/.exec(text);
  const known = brands.find(b => text.toLowerCase().startsWith(b.toLowerCase() + ' '));
  if (known) return { brand: known, code: text.slice(known.length).trim() };
  if (split) return { brand: split[1], code: split[2] };
  return { code: text };
}
