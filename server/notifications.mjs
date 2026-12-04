import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { connect } from 'node:tls';
import { RequestError } from './orders.mjs';

const settingsFile = 'notification-recipients.json';
const mailbox = /^[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d](?:[a-z\d.-]*[a-z\d])?\.[a-z]{2,63}$/i;
const validMailbox = value => typeof value === 'string' && value.length <= 254 && mailbox.test(value);
const base64 = value => Buffer.from(value).toString('base64');

export function configuredSmtp(options) {
  if (!options) return null;
  const { host, user, password, from, port = 465, ca } = options;
  if (!host || !user || !password || !validMailbox(from) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, user, password, from, port, ca };
}

export async function readRecipients(directory) {
  try {
    const saved = JSON.parse(await readFile(path.join(directory, settingsFile), 'utf8'));
    if (!Array.isArray(saved) || !saved.every(validMailbox)) throw new Error('Некорректный список получателей.');
    return saved;
  }
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export async function saveRecipients(directory, input) {
  if (!Array.isArray(input) || !input.every(validMailbox)) {
    throw new RequestError(400, 'Проверьте адреса получателей. Укажите по одному адресу в строке.');
  }
  const recipients = [...new Set(input)];
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = path.join(directory, `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(recipients, null, 2)}\n`, { flag: 'wx', mode: 0o600, flush: true });
    await rename(temporary, path.join(directory, settingsFile));
  } finally {
    await rm(temporary, { force: true });
  }
  return recipients;
}

async function* smtpLines(socket) {
  let buffer = '';
  for await (const chunk of socket.setEncoding('utf8')) {
    buffer += chunk;
    if (buffer.length > 65536) throw new Error('Ответ SMTP слишком длинный.');
    const lines = buffer.split('\r\n');
    buffer = lines.pop();
    yield* lines;
  }
}

async function readReply(lines) {
  const text = [];
  for (;;) {
    const { value = '', done } = await lines.next();
    if (done) throw new Error('SMTP завершил соединение.');
    const match = /^(\d{3})([- ]|$)(.*)$/.exec(value);
    if (!match) throw new Error('Не удалось прочитать ответ SMTP.');
    text.push(match[3]);
    if (match[2] !== '-') return { code: Number(match[1]), text };
  }
}

function smtpMessage(from, number, adminUrl) {
  const subject = base64(`Новый заказ №${number}`);
  const body = base64(`Поступил заказ №${number}.\n\nОткройте раздел заказов в Casefolk.\n${adminUrl}`).match(/.{1,76}/g).join('\r\n');
  return [
    `From: <${from}>`, 'To: undisclosed-recipients:;', `Subject: Casefolk =?UTF-8?B?${subject}?=`,
    `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64', '', body, '.',
  ].join('\r\n');
}

export async function notifyNewOrder(directory, smtp, order, adminUrl) {
  const recipients = await readRecipients(directory);
  if (!recipients.length) return;
  const connection = connect({ host: smtp.host, port: smtp.port, servername: smtp.host, ca: smtp.ca });
  const timer = setTimeout(() => connection.destroy(new Error('Истекло время ожидания SMTP.')), 12000);
  try {
    await once(connection, 'secureConnect');
    const lines = smtpLines(connection);
    async function expect(...codes) {
      const reply = await readReply(lines);
      if (!codes.includes(reply.code)) throw new Error(`SMTP вернул код ${reply.code}.`);
      return reply.text;
    }
    async function command(line, ...codes) {
      connection.write(`${line}\r\n`);
      return expect(...codes);
    }
    await expect(220);
    const extensions = await command('EHLO casefolk', 250);
    const methods = extensions.find(line => /^AUTH\b/i.test(line))?.toUpperCase().split(/[ =]+/) || [];
    if (methods.includes('PLAIN')) {
      await command(`AUTH PLAIN ${base64(`\0${smtp.user}\0${smtp.password}`)}`, 235);
    } else if (methods.includes('LOGIN')) {
      await command('AUTH LOGIN', 334);
      await command(base64(smtp.user), 334);
      await command(base64(smtp.password), 235);
    } else {
      throw new Error('SMTP не предложил поддерживаемый способ входа.');
    }
    await command(`MAIL FROM:<${smtp.from}>`, 250);
    let accepted = 0;
    for (const recipient of recipients) {
      connection.write(`RCPT TO:<${recipient}>\r\n`);
      const { code } = await readReply(lines);
      if ([250, 251, 252].includes(code)) accepted += 1;
      else if (code === 421) throw new Error('SMTP временно недоступен.');
    }
    if (!accepted) throw new Error('SMTP отклонил всех получателей.');
    await command('DATA', 354);
    await command(smtpMessage(smtp.from, order.number, adminUrl), 250);
    await command('QUIT', 221);
    if (accepted !== recipients.length) throw new Error('SMTP отклонил часть получателей.');
  } finally {
    clearTimeout(timer);
    connection.destroy();
  }
}
