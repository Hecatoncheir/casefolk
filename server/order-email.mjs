import { escape, rows } from '../js/config.js';
import { orderStatus, orderStatuses } from '../js/order-status.js';

const ink = '#20251e';
const muted = '#565b50';
const paper = '#f7f2e8';
const white = '#fffdf8';
const line = '#e2dfd4';
const accent = '#dce5c9';

function detailsTable(name, entries) {
  return `<h3 style="margin:20px 0 4px;color:${ink};font-size:14px;line-height:20px">${name}</h3>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed">
              ${entries.map(([label, value]) => `<tr>
                <th scope="row" width="37%" align="left" valign="top" style="padding:8px 8px 8px 0;border-bottom:1px solid ${line};font-size:13px;font-weight:400;line-height:19px;color:${muted}">${escape(label)}</th>
                <td valign="top" style="padding:8px 0;border-bottom:1px solid ${line};font-size:13px;font-weight:700;line-height:19px;color:${ink};word-wrap:break-word">${escape(value)}</td>
              </tr>`).join('\n              ')}
            </table>`;
}

function buildOrderEmail({ number, status, subject, title, intro, description, preview, url, action, sections = [] }) {
  const text = [
    intro, `Статус — ${status}.`, description,
    ...(sections.length ? ['', 'Состав сборки'] : []),
    ...sections.flatMap(([label, entries]) => ['', label, ...entries.map(([key, value]) => `${key} — ${value}`)]),
    '', action, url,
  ].join('\n');

  const details = sections.length ? `
          <tr><td class="cf-email-inset" style="padding:26px 30px 28px;font-family:Arial,sans-serif;color:${ink}">
            <h2 style="margin:0;font-size:21px;line-height:26px">Состав сборки</h2>
            ${sections.map(([label, entries]) => detailsTable(label, entries)).join('\n            ')}
          </td></tr>` : '';

  const html = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(subject)}</title>
  <style>
    @media screen and (max-width: 480px) {
      .cf-email-outer { padding: 12px 8px !important; }
      .cf-email-inset { padding-left: 18px !important; padding-right: 18px !important; }
      .cf-email-title { font-size: 30px !important; line-height: 36px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:${paper};color:${ink};font-family:Arial,sans-serif">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escape(preview)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${paper}">
    <tr>
      <td class="cf-email-outer" align="center" style="padding:28px 12px">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${white}" style="width:100%;max-width:600px;border:1px solid ${line};border-radius:18px;border-spacing:0">
          <tr><td class="cf-email-inset" bgcolor="${ink}" style="padding:18px 30px;color:${white};font-family:Arial,sans-serif;font-size:20px;font-weight:700;line-height:24px;border-radius:17px 17px 0 0">Casefolk</td></tr>
          <tr><td class="cf-email-inset" style="padding:24px 30px ${details ? '0' : '28px'};font-family:Arial,sans-serif;color:${ink}">
            <h1 class="cf-email-title" style="margin:0;font-size:36px;font-weight:700;line-height:42px">${escape(title)}</h1>
            <p style="margin:8px 0 18px;font-size:15px;line-height:22px;color:${muted}">${escape(description)}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2e5" style="border:1px solid ${accent};border-radius:10px">
              <tr><td style="padding:12px 14px">
                <p style="margin:0;font-size:12px;font-weight:700;line-height:18px;color:${muted}">Номер заказа</p>
                <p style="margin:2px 0 4px;font-family:Consolas,'Courier New',monospace;font-size:17px;font-weight:700;line-height:23px;color:${ink};word-wrap:break-word">${escape(number)}</p>
                <p style="margin:0;font-size:13px;line-height:18px;color:${ink}">Статус — ${escape(status)}</p>
              </td></tr>
            </table>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0">
              <tr><td bgcolor="${ink}" style="border-radius:8px">
                <a href="${escape(url)}" style="display:inline-block;padding:12px 16px;color:${white};font-size:14px;font-weight:700;line-height:20px;text-decoration:none">${escape(action)}</a>
              </td></tr>
            </table>
          </td></tr>${details}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

function orderStatusUrl(order, origin) {
  return new URL(`/casefolk/#/orders/${encodeURIComponent(order.number)}`, origin).href;
}

export function customerOrderEmail(order, origin) {
  const details = rows(order.config);
  return buildOrderEmail({
    number: order.number,
    status: orderStatuses.received,
    subject: `Заказ №${order.number}`,
    title: 'Заказ принят',
    intro: `Заказ №${order.number} принят.`,
    description: 'Свяжемся с вами, чтобы уточнить состав, стоимость и сроки.',
    preview: 'Состав сборки и ссылка на статус заказа',
    url: orderStatusUrl(order, origin),
    action: 'Проверить статус заказа',
    sections: [['Корпус и охлаждение', details.slice(0, 6)], ['Комплектующие', details.slice(6)]],
  });
}

export function adminOrderEmail(order, origin) {
  return buildOrderEmail({
    number: order.number,
    status: orderStatuses.received,
    subject: `Новый заказ №${order.number}`,
    title: 'Новый заказ',
    intro: `Поступил заказ №${order.number}.`,
    description: 'В карточке заказа доступны контакты клиента и состав сборки.',
    preview: 'Новая заявка и ссылка на карточку заказа',
    url: new URL(`/casefolk/admin/#orders/${encodeURIComponent(order.id)}`, origin).href,
    action: 'Открыть заказ',
  });
}

export function customerOrderStatusEmail(order, origin) {
  const status = orderStatuses[orderStatus(order)];
  return buildOrderEmail({
    number: order.number,
    status,
    subject: `Обновлён статус заказа №${order.number}`,
    title: 'Статус заказа изменился',
    intro: `Статус заказа №${order.number} изменился.`,
    description: 'На странице заказа доступны состав сборки и актуальный статус.',
    preview: `Новый статус — ${status}`,
    url: orderStatusUrl(order, origin),
    action: 'Проверить статус заказа',
  });
}
