# 墨韵邮箱 · 自建 IMAP 收件箱

一个可以自己部署的网页版「收邮件」客户端。**打开页面必须先登录**（账号直接复用 wj 站点的 `users.json`，bcrypt 校验），登录后才能连接邮箱。输入邮箱地址就能连上，Outlook 走官方 **OAuth 2.0** 授权，QQ / 163 / Gmail 走 **授权码**（和 Foxmail 是同一个方案）。凭据加密存在你自己的服务器上，随时可一键断开删除。

线上地址：<https://myzlm.github.io/email/>（纯静态页，登录与邮件接口走 wj 服务器，见[部署到 GitHub Pages](#部署到-github-pages纯静态浏览器直接打开)）

> 只收不发：本服务通过 IMAP **只读**拉取收件箱，不会替你发送邮件。使用前请务必阅读 [DISCLAIMER.md](DISCLAIMER.md)（页面里也有同一份免责声明，必须勾选同意才能连接）。

## 功能

- **登录门禁**：根目录 `index.html` 就是唯一入口，未登录只见登录卡片；`/api/mail/*` 在服务端一律 401，绕过前端也没用
- **账号复用**：直接读 wj 的 `users.json`（bcrypt 哈希），改密码、加用户都在 wj 那边操作，这里即时生效
- **QQ 快捷登录**：登录卡片上多一个按钮，跳 QQ 互联授权，首次登录自动建号（见[QQ 快捷登录](#qq-快捷登录qq-互联)）
- **Outlook / Hotmail**：OAuth 2.0 授权码 + PKCE，跳微软官方登录页，全程不接触密码；访问令牌过期自动用 refresh_token 续期
- **QQ 邮箱**：授权码（Foxmail 同款流程），页面内附获取步骤
- **其他 IMAP**：163 / 126 / Gmail / iCloud / 自建邮件服务器，支持手填服务器与端口
- 收件箱列表、正文阅读、附件下载、标记已读 / 未读、手动刷新
- 邮件 HTML 白名单净化 + `sandbox` iframe 渲染，**远程图片默认拦截**（防跟踪像素），点一下才放行
- 凭据 AES-256-GCM 加密落盘，浏览器只拿到一个随机会话 ID
- 桌面双栏 / 移动端单栏，深色主题

## 快速开始

```bash
git clone https://github.com/myzlm/email.git
cd email
npm install

cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # 生成 MAIL_SECRET 填进 .env

# 指定 wj 的账号文件（不填会自动找 ../wj/users.json 和 D:\wj\users.json）
# WJ_USERS_FILE=D:\wj\users.json

npm start        # 默认 http://localhost:3000
```

打开页面 → 用 **wj 站点的账号密码**登录 → 勾选同意免责声明 → 连接邮箱。

## 部署到 GitHub Pages（纯静态，浏览器直接打开）

仓库根目录的 `index.html` 就是首页，不需要任何构建步骤：

1. 仓库 **Settings → Pages** → Source 选 *Deploy from a branch*，分支 `main`、目录 `/ (root)`
2. 编辑 `config.js`，把 `REMOTE` 改成你的 wj 服务器地址（**必须 https**，跨站 cookie 要 Secure）
3. 访问 `https://<用户名>.github.io/email/`

纯静态托管没有后端，所以登录和邮件接口全部指向 wj：

| 用途 | 请求 |
| --- | --- |
| 登录 | `POST {REMOTE}/api/login` |
| 登录态 | `GET {REMOTE}/api/me` |
| 退出 | `POST {REMOTE}/api/logout` |
| 邮件 | `{REMOTE}/api/mail/*` |

wj 侧需要的配置：

```env
# 允许 Pages 来源跨域（wj 的 .env）
ALLOWED_ORIGINS=https://<用户名>.github.io
```

- wj 的 `mail/index.js` 已按 https 自动下发 `SameSite=None; Secure` 的会话 cookie，跨站请求才能带上
- OAuth 授权完成后会跳回 `config.js` 所在的页面（`/oauth/start?return=` 参数）
- 页面连不上后端时会把后端地址直接显示在登录框下方，方便排查隧道是否断了

> 本地 `npm start` 时 `config.js` 会自动回落到同源接口，前后端一体，不需要改任何东西。

## 登录

页面加载时先请求 `GET /api/auth/me`：

- 已登录 → 直接进入连接邮箱 / 收件箱
- 未登录 → 弹出登录卡片，账号密码就是 wj 那套（`users.json`，bcrypt `$2b$` 哈希）

| 项 | 说明 |
| --- | --- |
| 账号源 | `WJ_USERS_FILE` 指向的 `users.json`，结构与 wj 完全一致，可直接共用一份文件 |
| 会话 | 独立 Cookie `moyun.sid`（HttpOnly / SameSite=Lax），默认 12 小时，活跃自动续期 |
| 落盘 | `maildata/auth-sessions.json`，重启服务不会掉登录 |
| 限流 | 同一 IP + 用户名 3 分钟内最多 8 次，超出返回 429 |
| 兜底 | 未登录访问任何 `/api/mail/*` 都是 `401 {code:"NO_LOGIN"}`，前端据此弹回登录卡片 |
| 关闭 | `.env` 里 `APP_AUTH=false`（只建议本机调试用，公网别关） |

> 账号只校验密码，不做角色限制——wj 里任何能登录的账号都能用这个收件箱。如果只想给部分人用，在 `mail/auth.js` 的 `verifyUser()` 里加一句角色判断即可。

## QQ 快捷登录（QQ 互联）

登录卡片上「登录」按钮下面有一个 **QQ 快捷登录**，点一下就走 QQ 互联授权，不用输账号密码。登录成功后是一个固定的本站账号（`qq_` + openid 哈希前 12 位），首次登录会自动建号，角色是 `member`。

整套流程都在 wj 侧（`D:\wj\qqlogin.js`，已挂到 `server.js` 的 `/api/auth/qq/*`），Pages 只负责跳转：

```
点击按钮 → {REMOTE}/api/auth/qq/start?return=<当前页>
        → 302 到 graph.qq.com 授权页
        → 回调 {REMOTE}/api/auth/qq/callback?code&state
        → 换 token、取 openid、建号/复用、写 session
        → 302 回 <当前页>?qq=1 → 前端再查一次 /api/me 直接进站
```

在 wj 的 `.env` 里填三个值就能启用（改完重启 wj）：

| 变量 | 说明 |
| --- | --- |
| `QQ_APP_ID` | [QQ 互联](https://connect.qq.com) → 网站应用 → APP ID |
| `QQ_APP_KEY` | 同上，APP Key（只在服务端用，不会下发到浏览器） |
| `QQ_REDIRECT_URI` | 可选。默认 `https://<当前域名>/api/auth/qq/callback`，必须与后台「回调地址」完全一致 |

要点：

- **回调地址必须是已备案的 https 域名**，QQ 互联只接受注册过的域名，`myzlm.github.io` 这种第三方域名过不了审核。所以实际部署时用你的隧道域名（如 `*.serveousercontent.com` 也是别人的域名，同样过不了）——最稳的是一个自己的备案域名。
- 配置没填时按钮照样显示，点了会回到登录页并提示「QQ 登录未配置」，不会白屏。
- 绑定关系落在 `D:\wj\qq-bindings.json`（openid → 用户名、昵称、头像、最后登录时间）；删掉这个文件相当于解绑，下次登录会重新建号。
- **QQ 互联只提供身份，不给邮件权限**：拿不到 IMAP 授权，所以登录进来之后，收 QQ 邮箱仍然要走「QQ 邮箱」标签页的 16 位授权码。这是腾讯的限制，不是这里没做。

## 配置 Outlook（OAuth 2.0）

微软已经关闭 IMAP 的基础认证（账号密码），**没有客户端 ID 就登不进 Outlook**，这不是本项目能绕过的。申请一次即可长期使用：

1. 打开 [Microsoft Entra 管理中心](https://portal.azure.com) → **应用注册** → **新注册**
2. 受支持的账户类型选「**任何组织目录中的账户和个人 Microsoft 账户**」
3. 重定向 URI 平台选 **Web**，填：`https://你的域名/api/mail/oauth/callback`
4. **API 权限** → Microsoft Graph → 委托的权限 → 添加 `IMAP.AccessAsUser.All`
5. 概览页复制 **应用程序(客户端) ID**，写入 `.env`：

```env
MS_CLIENT_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
MS_CLIENT_SECRET=          # 用 PKCE 可留空；机密客户端才需要
MS_TENANT=common
MAIL_PUBLIC_URL=https://你的域名
```

改完重启，页面上的黄色提示会消失。

## 配置 QQ 邮箱（授权码）

腾讯没有对第三方客户端开放 QQ 邮箱的邮件 OAuth 接口，Foxmail 走的也是授权码 —— 所以这里用授权码，不是什么"降级方案"：

1. 电脑登录 [mail.qq.com](https://mail.qq.com)
2. **设置 → 账号**（新版：账号与安全 → 安全设置）
3. 开启 **IMAP/SMTP 服务**
4. 按提示验证密保手机，拿到 **16 位授权码** → 填到页面里

> 授权码等同于邮箱密码，请勿外传；不用了随时在 QQ 邮箱设置里删除。

其他邮箱同理：163 / 126 开启 IMAP 并用「客户端授权密码」，Gmail、iCloud 用「应用专用密码」。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `PORT` | 监听端口，默认 3000 |
| `MAIL_SECRET` | **必填**，凭据加密主密钥；更换后所有邮箱需重新授权 |
| `WJ_USERS_FILE` | 登录账号文件（wj 的 `users.json`）；留空自动探测 |
| `APP_AUTH` | `false` 关闭登录门禁，默认开启 |
| `AUTH_TTL_MS` | 登录状态有效期，默认 12 小时 |
| `MAIL_PUBLIC_URL` | 对外地址，用于拼接 OAuth 回调；留空按请求头推断 |
| `MAIL_DATA_DIR` | 数据目录，默认 `./maildata` |
| `MAIL_ENABLED` | `false` 可整体关闭邮件功能 |
| `MAIL_SESSION_TTL_MS` | 会话有效期，默认 7 天 |
| `MAIL_DEFAULT_LIMIT` / `MAIL_MAX_LIMIT` | 列表默认 / 最大条数 |
| `MS_CLIENT_ID` / `MS_CLIENT_SECRET` / `MS_TENANT` | 微软 OAuth 应用 |
| `MAIL_OAUTH_*` | 可选，接入其他支持 XOAUTH2 的服务商 |

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/auth/me` | 当前登录用户；未登录返回 `{ user: null }` |
| POST | `/api/auth/login` | 账号密码登录，成功后下发 `moyun.sid` |
| POST | `/api/auth/logout` | 退出并清除会话 |
| GET | `/api/mail/config` | 服务商列表与当前登录状态（需登录） |
| POST | `/api/mail/connect` | 授权码方式连接邮箱 |
| GET | `/api/mail/oauth/start` | 跳转 OAuth 授权页 |
| GET | `/api/mail/oauth/callback` | OAuth 回调，换取令牌并建立会话 |
| GET | `/api/mail/messages` | 收件箱列表 |
| GET | `/api/mail/messages/:uid` | 单封邮件（净化后的 HTML） |
| GET | `/api/mail/messages/:uid/attachment/:index` | 下载附件 |
| POST | `/api/mail/messages/:uid/seen` | 标记已读 / 未读 |
| DELETE | `/api/mail/account` | 断开并删除本机凭据 |

## 部署提示

- 生产环境建议放在 nginx / Caddy 后面并启用 HTTPS：`proxy_pass http://127.0.0.1:3000;` 加上 `proxy_set_header X-Forwarded-Proto $scheme;`
- 会话 Cookie 用 `SameSite=Lax`、`HttpOnly`，检测到 HTTPS 时自动加 `Secure`
- 连接测试每 IP 10 分钟 12 次，列表 60 次/分钟，正文 40 次/分钟
- `maildata/` 存 `accounts.json`（密文凭据）与 `sessions.json`，**不要提交进 Git**；迁移服务器时连 `maildata/.mail_secret` 一起带走

## 目录

```
server.js          自托管入口（可选）：挂载登录门禁 + 页面
index.html         唯一页面：登录卡片 + 连接邮箱 + 收件箱（Pages 首页）
config.js          部署配置：纯静态托管时指定 wj 后端地址
mail/
  auth.js          登录门禁：读 users.json、bcrypt 校验、会话、限流
  index.js         路由（会话、连接、列表、正文、附件）
  config.js        .env 读取与主密钥
  crypt.js         AES-256-GCM
  store.js         凭据 / 会话落盘
  providers.js     服务商与 IMAP 目标推断
  oauth.js         OAuth 2.0 授权码 + PKCE
  imap.js          imapflow 收信 + 错误翻译
  html.js          邮件 HTML 净化与渲染
```

## 许可

个人自用项目，未授权商用。使用即表示你已阅读并同意 [DISCLAIMER.md](DISCLAIMER.md)。
