// ============================================================
//  墨韵邮箱 · 部署配置
//  GitHub Pages 这类纯静态托管没有后端，必须在这里指定 wj 服务器地址；
//  用 `npm start` 自托管（前后端同源）时留空即可，页面会自动走同源接口。
// ============================================================
(function () {
  'use strict';

  // ← 改成你的 wj 服务对外地址（必须是 https，跨站 cookie 需要 Secure）
  var REMOTE = 'https://myzlm.serveousercontent.com';

  var host = location.hostname;
  var isStaticHost =
    /(^|\.)github\.io$/i.test(host) ||
    /(^|\.)githubusercontent\.com$/i.test(host) ||
    location.protocol === 'file:';

  window.MOYUN_CONFIG = {
    apiBase: isStaticHost ? REMOTE : '',
    accountNote: '账号与 wj 站点共用'
  };
})();
