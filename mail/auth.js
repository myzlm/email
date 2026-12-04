// ============================================================
//  登录门禁 · 复用 wj 项目的账号体系
//  账号源：wj/users.json（bcrypt 哈希，与 wj 完全同一份文件）
//  会话：独立 Cookie（默认 moyun.sid），落盘 maildata/auth-sessions.json
//  作用：未登录时 /api/mail/* 一律 401，页面只显示登录卡片
// ============================================================
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const CFG = require('./config');

const AUTH = CFG.auth;
const SESS_FILE = path.join(CFG.dataDir, 'auth-sessions.json');

// ---------------- 账号源 ----------------
let usersCache = { mtimeMs: -1, size: -1, users: {} };

function loadUsers() {
  const file = AUTH.usersFile;
  if (!file) return {};
  try {
    const st = fs.statSync(file);
    if (st.mtimeMs === usersCache.mtimeMs && st.size === usersCache.size) return usersCache.users;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    // 兼容 { users: {...} } 与直接 { 用户名: {...} } 两种结构
    const users = raw && raw.users && typeof raw.users === 'object' && !raw.users.password ? raw.users : raw;
    usersCache = { mtimeMs: st.mtimeMs, size: st.size, users: users || {} };
    return usersCache.users;
  } catch (e) {
    return usersCache.users || {};
  }
}

/** 账号是否存在（不校验密码），用于 /me 时回填角色 */
function findUser(username) {
  const users = loadUsers();
  return Object.prototype.hasOwnProperty.call(users, username) ? users[username] : null;
}

/** 校验账号密码，成功返回用户信息，失败返回 null */
async function verifyUser(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') return null;
  if (!username || !password || password.length > 200) return null;
  const rec = findUser(username);
  if (!rec || typeof rec.password !== 'string') return null;
  let ok = false;
  try {
    ok = await bcrypt.compare(password, rec.password);
  } catch (_) {
    ok = false;
  }
  if (!ok) return null;
  return {
    username,
    role: rec.role || 'member',
    mustChangePassword: !!rec.mustChangePassword
  };
}

// ---------------- 会话 ----------------
let sessions = null;
let writeChain = Promise.resolve();

function ensureDir() {
  try { fs.mkdirSync(CFG.dataDir, { recursive: true }); } catch (_) {}
}

function loadSessions() {
  if (sessions) return;
  ensureDir();
  try {
    const obj = JSON.parse(fs.readFileSync(SESS_FILE, 'utf8'));
    sessions = obj && obj.sessions && typeof obj.sessions === 'object' ? obj.sessions : {};
  } catch (_) {
    sessions = {};
  }
}

function persist() {
  const snapshot = JSON.stringify({ version: 1, sessions }, null, 2);
  writeChain = writeChain
    .then(() => fs.promises.writeFile(SESS_FILE, snapshot, { mode: 0o600 }))
    .catch(() => {});
  return writeChain;
}

function sweep() {
  loadSessions();
  const now = Date.now();
  let dirty = false;
  for (const [sid, rec] of Object.entries(sessions)) {
    if (!rec || rec.exp < now) { delete sessions[sid]; dirty = true; }
  }
  if (dirty) persist();
}

function createSession(user, meta) {
  loadSessions();
  sweep();
  const sid = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  sessions[sid] = {
    username: user.username,
    role: user.role,
    ip: (meta && meta.ip) || '',
    ua: ((meta && meta.ua) || '').slice(0, 120),
    createdAt: now,
    lastSeenAt: now,
    exp: now + AUTH.ttlMs
  };
  persist();
  return sid;
}

function getSession(sid) {
  if (!sid) return null;
  loadSessions();
  const rec = sessions[sid];
  if (!rec) return null;
  const now = Date.now();
  if (rec.exp < now) {
    delete sessions[sid];
    persist();
    return null;
  }
  // 滚动续期：剩余不足一半时延长，避免用着用着被踢出
  if (rec.exp - now < AUTH.ttlMs / 2) {
    rec.exp = now + AUTH.ttlMs;
    rec.lastSeenAt = now;
    persist();
  }
  return rec;
}

function dropSession(sid) {
  loadSessions();
  if (sid && sessions[sid]) {
    delete sessions[sid];
    persist();
  }
}

const sweeper = setInterval(() => { try { sweep(); } catch (_) {} }, 30 * 60 * 1000);
if (sweeper.unref) sweeper.unref();

// ---------------- 工具 ----------------
function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};
  raw.split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) {
      try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
    }
  });
  return out;
}

function isHttps(req) {
  const p = String(req.headers['x-forwarded-proto'] || req.protocol || '').split(',')[0].trim();
  return p === 'https';
}

function setCookie(req, res, sid) {
  const bits = [
    `${AUTH.cookie}=${encodeURIComponent(sid)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(AUTH.ttlMs / 1000)}`
  ];
  if (isHttps(req)) bits.push('Secure');
  res.append('Set-Cookie', bits.join('; '));
}

function clearCookie(req, res) {
  const bits = [`${AUTH.cookie}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps(req)) bits.push('Secure');
  res.append('Set-Cookie', bits.join('; '));
}

function clientIp(req) {
  return (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown';
}

function sameOrigin(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const o = new URL(origin);
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (o.host === host) return next();
  } catch (_) {}
  return res.status(403).json({ error: '拒绝跨站请求' });
}

/** 登录失败限流：按 IP + 用户名，默认 3 分钟 8 次 */
function makeLimiter(max, windowMs) {
  const hits = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, 60 * 1000);
  if (timer.unref) timer.unref();
  return key => {
    const now = Date.now();
    let rec = hits.get(key);
    if (!rec || rec.reset < now) { rec = { count: 0, reset: now + windowMs }; hits.set(key, rec); }
    rec.count++;
    return rec.count <= max;
  };
}

// ---------------- 中间件 ----------------
/** 保护接口：未登录直接 401（前端据此弹出登录卡片） */
function requireLogin(req, res, next) {
  if (!AUTH.enabled) return next();
  const sid = parseCookies(req)[AUTH.cookie];
  const sess = getSession(sid);
  if (!sess) {
    return res.status(401).json({ error: '请先登录', code: 'NO_LOGIN' });
  }
  req.auth = { sid, username: sess.username, role: sess.role };
  next();
}

// ---------------- 路由 ----------------
function createRouter(deps = {}) {
  const log = deps.log || (() => {});
  const warn = deps.warn || (() => {});

  const router = express.Router();
  router.use(express.json({ limit: '8kb' }));

  const loginLimiter = makeLimiter(AUTH.maxAttempts, AUTH.windowMs);

  /** 当前登录状态；未登录返回 { user: null } */
  router.get('/me', (req, res) => {
    if (!AUTH.enabled) {
      return res.json({ user: { username: '本机用户', role: 'owner' }, authDisabled: true });
    }
    const sid = parseCookies(req)[AUTH.cookie];
    const sess = getSession(sid);
    if (!sess) return res.json({ user: null });
    const rec = findUser(sess.username);
    res.json({
      user: {
        username: sess.username,
        role: (rec && rec.role) || sess.role,
        mustChangePassword: !!(rec && rec.mustChangePassword)
      },
      expiresIn: Math.max(0, sess.exp - Date.now())
    });
  });

  router.post('/login', sameOrigin, async (req, res) => {
    if (!AUTH.enabled) return res.json({ ok: true, user: { username: '本机用户', role: 'owner' } });
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: '请输入用户名和密码' });
    }
    const name = username.trim();
    if (!name || !password) return res.status(400).json({ error: '请输入用户名和密码' });

    if (!loginLimiter(`${clientIp(req)}|${name.toLowerCase()}`)) {
      return res.status(429).json({ error: '登录尝试过多，请稍后再试' });
    }

    const user = await verifyUser(name, password);
    if (!user) {
      warn(`[auth] 登录失败：${name}（${clientIp(req)}）`);
      return res.status(401).json({ error: '账号或密码错误' });
    }

    const oldSid = parseCookies(req)[AUTH.cookie];
    if (oldSid) dropSession(oldSid);

    const sid = createSession(user, { ip: clientIp(req), ua: req.headers['user-agent'] });
    setCookie(req, res, sid);
    log(`[auth] ${name} 已登录（${clientIp(req)}）`);
    res.json({ ok: true, user, expiresIn: AUTH.ttlMs });
  });

  router.post('/logout', sameOrigin, (req, res) => {
    const sid = parseCookies(req)[AUTH.cookie];
    const sess = getSession(sid);
    dropSession(sid);
    clearCookie(req, res);
    if (sess) log(`[auth] ${sess.username} 已退出`);
    res.json({ ok: true });
  });

  return router;
}

module.exports = {
  createRouter,
  requireLogin,
  verifyUser,
  usersFile: () => AUTH.usersFile,
  enabled: () => AUTH.enabled
};
