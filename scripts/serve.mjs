import { createSite } from '../server/app.mjs';

const host = process.env.CASEFOLK_HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const proxyPort = Number(process.env.CASEFOLK_PROXY_PORT || 0);

const options = {
  directory: process.env.CASEFOLK_ORDERS_DIR,
  user: process.env.CASEFOLK_ADMIN_USER,
  password: process.env.CASEFOLK_ADMIN_PASSWORD,
  orderOrigin: process.env.CASEFOLK_ORDER_ORIGIN,
  smtp: {
    host: process.env.CASEFOLK_SMTP_HOST,
    port: Number(process.env.CASEFOLK_SMTP_PORT || 465),
    user: process.env.CASEFOLK_SMTP_USER,
    password: process.env.CASEFOLK_SMTP_PASSWORD,
    from: process.env.CASEFOLK_SMTP_FROM,
  },
};

createSite(options).listen(port, host, () => console.log(`Casefolk: http://${host}:${port}/casefolk/`));
if (proxyPort) createSite({ ...options, trustProxy: true }).listen(proxyPort, host);
