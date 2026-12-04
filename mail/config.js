// ============================================================
//  邮件模块 · 配置
//  所有配置来自 .env，缺省值保证「不配 MS_CLIENT_ID 也能跑 QQ 授权码」
// ============================================================
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

let dotenvLoaded = false;
function loadEnv() {
  if (dotenvLoaded) return;
  dotenvLoaded = true;
  try {
    const p = path.join(__dirname, '..', '.env');
    if (fs.existsSync(p)) require('dotenv').config({ path: p });
  } catch (_) {}
}
loadEnv();

const DATA_DIR = process.env.MAIL_DATA_DIR
  ? path.resolve(process.env.MAIL_DATA_DIR)
  : path.join(__dirname, '..', 'maildata');

function ensureDir(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
}

// ---- 主密钥：优先 .env 的 MAIL_SECRET，否则在 maildata 下生成并持久化 ----
function resolveSecret() {
  const fromEnv = (process.env.MAIL_SECRET || '').trim();
  if (fromEnv.length >= 16) return fromEnv;
  ensureDir(DATA_DIR);
  const keyFile = path.join(DATA_DIR, '.mail_secret');
  try {
    if (fs.existsSync(keyFile)) {
      const s = fs.readFileSync(keyFile, 'utf8').trim();
      if (s.length >= 32) return s;
    }
  } catch (_) {}
  const s = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(keyFile, s, { mode: 0o600 });
  } catch (_) {}
  return s;
}

const SECRET = resolveSecret();
const SECRET_IS_GENERATED = !(process.env.MAIL_SECRET || '').trim();

// ---- 对外访问地址：用于拼接 OAuth redirect_uri ----
// 没有显式配置时按请求头推断（x-forwarded-proto / host），方便隧道与内网调试
const PUBLIC_URL = (process.env.MAIL_PUBLIC_URL || '').replace(/\/+$/, '');

// ---- 登录账号源：直接复用 wj 项目的 users.json ----
function resolveUsersFile() {
  const explicit = (process.env.WJ_USERS_FILE || process.env.AUTH_USERS_FILE || '').trim();
  if (explicit) return path.resolve(explicit);
  const candidates = [
    path.join(__dirname, '..', 'users.json'),           // 本仓库自带
    path.join(__dirname, '..', '..', 'wj', 'users.json'),
    'D:\\wj\\users.json'                                // 默认的 wj 工程位置
  ];
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch (_) {}
  }
  return candidates[0];
}

const CFG = {
  enabled: process.env.MAIL_ENABLED !== 'false',
  dataDir: DATA_DIR,
  secret: SECRET,
  secretGenerated: SECRET_IS_GENERATED,
  publicUrl: PUBLIC_URL,
  sessionTtlMs: Number(process.env.MAIL_SESSION_TTL_MS || 7 * 24 * 3600 * 1000),
  sessionCookie: process.env.MAIL_SESSION_COOKIE || 'mail.sid',
  pageTitle: process.env.MAIL_PAGE_TITLE || '墨韵 · 收件箱',
  // 列表默认条数 / 上限
  defaultLimit: Math.max(5, Math.min(100, Number(process.env.MAIL_DEFAULT_LIMIT || 30))),
  maxLimit: Math.max(5, Math.min(200, Number(process.env.MAIL_MAX_LIMIT || 80))),
  // 单封邮件正文上限（超过则只拉取纯文本 / 提示过大）
  maxMessageBytes: Number(process.env.MAIL_MAX_MESSAGE_BYTES || 20 * 1024 * 1024),
  maxAttachmentBytes: Number(process.env.MAIL_MAX_ATTACHMENT_BYTES || 25 * 1024 * 1024),
  imapTimeoutMs: Number(process.env.MAIL_IMAP_TIMEOUT_MS || 20000),
  // ---- 登录门禁（复用 wj 账号体系：users.json + bcrypt） ----
  auth: {
    enabled: process.env.APP_AUTH !== 'false',
    usersFile: resolveUsersFile(),
    cookie: process.env.AUTH_COOKIE || 'moyun.sid',
    ttlMs: Math.max(5 * 60 * 1000, Number(process.env.AUTH_TTL_MS || 12 * 3600 * 1000)),
    maxAttempts: Math.max(3, Number(process.env.AUTH_MAX_ATTEMPTS || 8)),
    windowMs: Math.max(30 * 1000, Number(process.env.AUTH_WINDOW_MS || 3 * 60 * 1000))
  },
  // Microsoft OAuth2
  ms: {
    clientId: (process.env.MS_CLIENT_ID || process.env.MAIL_MS_CLIENT_ID || '').trim(),
    clientSecret: (process.env.MS_CLIENT_SECRET || process.env.MAIL_MS_CLIENT_SECRET || '').trim(),
    tenant: (process.env.MS_TENANT || 'common').trim(),
    scope: (process.env.MS_SCOPE ||
      'offline_access openid profile email https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send'
    ).trim()
  },
  // 腾讯企业邮 / 其他支持 XOAUTH2 的服务（可选，配了才出现）
  oauthGeneric: {
    clientId: (process.env.MAIL_OAUTH_CLIENT_ID || '').trim(),
    clientSecret: (process.env.MAIL_OAUTH_CLIENT_SECRET || '').trim(),
    authorizeUrl: (process.env.MAIL_OAUTH_AUTHORIZE_URL || '').trim(),
    tokenUrl: (process.env.MAIL_OAUTH_TOKEN_URL || '').trim(),
    scope: (process.env.MAIL_OAUTH_SCOPE || '').trim(),
    imapHost: (process.env.MAIL_OAUTH_IMAP_HOST || '').trim(),
    imapPort: Number(process.env.MAIL_OAUTH_IMAP_PORT || 993)
  }
};

module.exports = CFG;
