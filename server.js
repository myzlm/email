// ============================================================
//  墨韵邮箱 · 独立运行入口
//  页面：/ 或 /mail      接口：/api/mail/*
//  运行：npm i && npm start
// ============================================================
try { require('dotenv').config(); } catch (_) {}

const express = require('express');
const path = require('path');
const CFG = require('./mail/config');
const createMailRouter = require('./mail');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
// 部署在 nginx / Cloudflare / Serveo 之后时，用于正确识别 https 与回调域名
app.set('trust proxy', process.env.TRUST_PROXY !== 'false');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

const log = (...a) => console.log(new Date().toISOString(), ...a);
const warn = (...a) => console.warn(new Date().toISOString(), '[warn]', ...a);
const err = (...a) => console.error(new Date().toISOString(), '[error]', ...a);

app.use('/api/mail', createMailRouter({ log, warn, err }));

const PAGE = path.join(__dirname, 'public', 'mail.html');
app.get(['/', '/mail', '/mail.html'], (req, res) => res.sendFile(PAGE));

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.use((req, res) => res.status(404).json({ error: 'Not Found' }));

const server = app.listen(PORT, () => {
  log(`墨韵邮箱已启动：http://localhost:${PORT}`);
  log(`数据目录：${CFG.dataDir}`);
  log(`Outlook OAuth：${CFG.ms.clientId ? '已配置' : '未配置（需 MS_CLIENT_ID）'}`);
  if (CFG.secretGenerated) warn('未设置 MAIL_SECRET，已自动生成密钥文件，迁移服务器时请一并带走 maildata/.mail_secret');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    log('正在关闭…');
    try { require('./mail').shutdown(); } catch (_) {}
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000);
  });
}
