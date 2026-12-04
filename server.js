// ============================================================
//  墨韵邮箱 · 独立运行入口
//  页面：/（根目录 index.html）   接口：/api/auth/*  /api/mail/*
//  登录：复用 wj 项目的账号体系（users.json + bcrypt），未登录不可用
//  运行：npm i && npm start
// ============================================================
try { require('dotenv').config(); } catch (_) {}

const express = require('express');
const path = require('path');
const CFG = require('./mail/config');
const auth = require('./mail/auth');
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

// ---- 登录：/api/auth/login | /me | /logout ----
app.use('/api/auth', auth.createRouter({ log, warn }));

// ---- 邮件接口：全部要求已登录 ----
app.use('/api/mail', auth.requireLogin, createMailRouter({ log, warn, err }));

// ---- 页面：仓库根目录的 index.html（内含登录卡片与邮箱界面） ----
const PAGE = path.join(__dirname, 'index.html');
app.get(['/', '/index.html', '/mail', '/mail.html'], (req, res) => res.sendFile(PAGE));

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.use((req, res) => res.status(404).json({ error: 'Not Found' }));

const server = app.listen(PORT, () => {
  log(`墨韵邮箱已启动：http://localhost:${PORT}`);
  log(`数据目录：${CFG.dataDir}`);
  log(auth.enabled()
    ? `登录门禁：已开启，账号源 ${auth.usersFile()}`
    : '登录门禁：已关闭（APP_AUTH=false）');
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
