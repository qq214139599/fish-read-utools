/**
 * 主界面（uTools 主窗口内的书架）侧：阅读器悬浮窗口管理（仅 uTools 环境使用）
 *  - 用 utools.createBrowserWindow('reader.html', ...) 创建独立悬浮窗口并持有窗口句柄
 *  - 处理阅读器窗口 preload 通过 sendToParent 发来的窗口级请求（缩小/恢复/隐藏/显示/缩放/关闭）
 *  - 保存阅读器窗口位置尺寸、同步设置、维护打开/关闭状态
 * 浏览器预览模式不加载本模块（预览里阅读器是页面内的模拟卡片）。
 */
(function () {
  'use strict';

  if (window.MoyuReaderWindow) return;
  var svc = window.services;
  if (!svc || (svc.env && svc.env.isMock)) return;

  var MIN_W = 260;
  var MIN_H = 180;

  var win = null; // uTools BrowserWindow 句柄
  var state = {
    bookId: null,
    shrunk: null, // null | 'percent' | 'icon'
    hidden: false,
    fullBounds: null,
    lastAppliedSize: { w: 0, h: 0 },
    lastSavedBounds: '',
    lastSavedAt: 0,
    pollTimer: null,
    boundsTimer: null
  };
  var closeCallbacks = [];

  function alive(w) {
    try { return !!w && !w.isDestroyed(); } catch (e) { return false; }
  }
  function settings() { return svc.settings.get(); }

  function clampBounds(b) {
    try {
      var d = utools.getDisplayNearestPoint({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });
      var wa = d && (d.workArea || d.bounds);
      if (wa) {
        b.x = Math.min(Math.max(b.x, wa.x - 20), wa.x + wa.width - 80);
        b.y = Math.min(Math.max(b.y, wa.y - 10), wa.y + wa.height - 40);
      }
    } catch (e) { /* ignore */ }
    return b;
  }

  function saveBounds(b) {
    if (!b) return;
    state.lastSavedBounds = [b.x, b.y, b.width, b.height].join(',');
    state.lastSavedAt = Date.now();
    try {
      var cur = svc.settings.get();
      svc.settings.save(Object.assign({}, cur, { readerBounds: { x: b.x, y: b.y, width: b.width, height: b.height } }));
    } catch (e) { /* ignore */ }
  }

  function handleClosed() {
    if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
    if (state.boundsTimer) { clearInterval(state.boundsTimer); state.boundsTimer = null; }
    win = null;
    state.bookId = null;
    state.shrunk = null;
    state.hidden = false;
    state.fullBounds = null;
    closeCallbacks.slice().forEach(function (cb) {
      try { cb(); } catch (e) { /* ignore */ }
    });
  }

  function startWatch() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(function () {
      if (win && !alive(win)) handleClosed();
    }, 500);
    if (!state.boundsTimer) {
      state.boundsTimer = setInterval(function () {
        if (!alive(win) || state.shrunk) return;
        try {
          var b = win.getBounds();
          var key = [b.x, b.y, b.width, b.height].join(',');
          if (key !== state.lastSavedBounds && Date.now() - state.lastSavedAt > 10000) saveBounds(b);
        } catch (e) { /* ignore */ }
      }, 1000);
    }
  }

  function buildOptions(s) {
    var saved = s.readerBounds;
    var width = saved && saved.width ? saved.width : s.readerWidth;
    var height = saved && saved.height ? saved.height : s.readerHeight;
    var opts = {
      show: true,
      width: width,
      height: height,
      frame: false,
      // 透明窗口 + 页面 rgba 背景：只让背景透明、文字保持不透明；不要系统阴影/圆角描边
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      roundedCorners: false,
      acceptFirstMouse: true,
      resizable: true,
      alwaysOnTop: !!s.alwaysOnTop,
      skipTaskbar: true,
      thickFrame: false,
      title: '摸鱼阅读器',
      webPreferences: {
        preload: 'reader-preload.js',
        // 关闭后台节流：保证快速隐藏的光标轮询（在 reader-preload 中）稳定按 80ms 运行
        backgroundThrottling: false
      }
    };
    if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
      var b = clampBounds({ x: saved.x, y: saved.y, width: width, height: height });
      opts.x = b.x;
      opts.y = b.y;
    } else {
      opts.center = true;
    }
    return opts;
  }

  /* ------------------------------ 打开 / 关闭 ------------------------------ */

  function open(bookId, opts) {
    opts = opts || {};
    var targetOffset = (typeof opts.offset === 'number') ? opts.offset : null;
    var s = settings();

    if (alive(win)) {
      if (state.bookId !== bookId) {
        state.bookId = bookId;
        try { win.webContents.send('reader:open', { bookId: bookId, offset: targetOffset }); } catch (e) { /* ignore */ }
      } else if (targetOffset !== null) {
        try { win.webContents.send('reader:command', { cmd: 'goto-offset', offset: targetOffset }); } catch (e) { /* ignore */ }
      }
      if (state.shrunk) restore();
      state.hidden = false;
      try { win.show(); win.focus(); } catch (e) { /* ignore */ }
      return;
    }

    state.bookId = bookId;
    state.shrunk = null;
    state.hidden = false;
    state.fullBounds = null;
    state.lastSavedBounds = '';
    state.lastAppliedSize = { w: s.readerWidth, h: s.readerHeight };

    var url = 'reader.html?bookId=' + encodeURIComponent(bookId) + (targetOffset !== null ? '&offset=' + targetOffset : '');
    var w = null;
    try {
      w = utools.createBrowserWindow(url, buildOptions(s), function () {
        if (!alive(win)) return;
        try { if (s.alwaysOnTop) win.setAlwaysOnTop(true, 'floating'); } catch (e) { /* ignore */ }
        try { win.show(); win.focus(); } catch (e) { /* ignore */ }
      });
    } catch (e) {
      console.error('[moyu] create reader window failed', e);
      return;
    }
    win = w;
    startWatch();
    setTimeout(function () {
      if (!alive(win)) return;
      var vis = true;
      try { vis = win.isVisible(); } catch (e) { /* ignore */ }
      if (vis === false) {
        try { win.show(); win.focus(); } catch (e) { /* ignore */ }
      }
    }, 900);
  }

  function close() {
    if (alive(win)) {
      try {
        var b = state.shrunk && state.fullBounds ? state.fullBounds : win.getBounds();
        saveBounds(b);
      } catch (e) { /* ignore */ }
      try { win.close(); } catch (e) { /* ignore */ }
    }
    if (win || state.pollTimer) handleClosed();
  }

  function command(payload) {
    if (!alive(win) || !payload) return false;
    if (state.shrunk && payload.cmd && payload.cmd !== 'stealth-restored') restore();
    try { win.webContents.send('reader:command', payload); } catch (e) { return false; }
    return true;
  }

  function toggleShow() {
    if (!alive(win)) return false;
    try {
      if (win.isVisible()) {
        win.hide();
      } else {
        if (state.shrunk) restore();
        win.show();
        win.focus();
        try { win.webContents.send('reader:command', { cmd: 'stealth-restored' }); } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    return true;
  }

  /* ------------------------------ 窗口级操作（来自阅读器 preload 请求） ------------------------------ */

  function shrink(to) {
    if (!alive(win) || state.shrunk) return;
    try {
      var b = win.getBounds();
      state.fullBounds = b;
      var s = settings();
      var iconPx = Math.min(128, Math.max(32, Math.round((Number(s.iconSize) || 56) / 4) * 4));
      var w = to === 'percent' ? 80 : iconPx;
      var h = to === 'percent' ? 32 : iconPx;
      win.setResizable(false);
      // 立即缩小，不做动画
      win.setBounds({
        x: Math.round(b.x + b.width - w),
        y: Math.round(b.y + b.height - h),
        width: w,
        height: h
      }, false);
      state.shrunk = to === 'percent' ? 'percent' : 'icon';
    } catch (e) {
      state.shrunk = null;
      state.fullBounds = null;
    }
  }

  function restore() {
    if (!alive(win)) return;
    if (state.shrunk) {
      try {
        if (state.fullBounds) win.setBounds(state.fullBounds, false);
        win.setResizable(true);
      } catch (e) { /* ignore */ }
      state.shrunk = null;
      state.fullBounds = null;
    }
    try { win.webContents.send('reader:command', { cmd: 'stealth-restored' }); } catch (e) { /* ignore */ }
  }

  function resizeBy(dir, dx, dy) {
    if (!alive(win) || state.shrunk) return;
    dir = String(dir || '');
    dx = Number(dx) || 0;
    dy = Number(dy) || 0;
    if (!dx && !dy) return;
    try {
      var b = win.getBounds();
      var x = b.x, y = b.y, w = b.width, h = b.height;
      if (dir.indexOf('e') !== -1) w = Math.max(MIN_W, w + dx);
      if (dir.indexOf('s') !== -1) h = Math.max(MIN_H, h + dy);
      if (dir.indexOf('w') !== -1) { var nw = Math.max(MIN_W, w - dx); x = b.x + (w - nw); w = nw; }
      if (dir.indexOf('n') !== -1) { var nh = Math.max(MIN_H, h - dy); y = b.y + (h - nh); h = nh; }
      if (w === b.width && h === b.height && x === b.x && y === b.y) return;
      win.setBounds({ x: x, y: y, width: w, height: h }, false);
    } catch (e) { /* ignore */ }
  }

  function moveBy(dx, dy) {
    if (!alive(win) || state.shrunk) return;
    dx = Math.round(Number(dx) || 0);
    dy = Math.round(Number(dy) || 0);
    if (!dx && !dy) return;
    try {
      var b = win.getBounds();
      win.setBounds({ x: b.x + dx, y: b.y + dy, width: b.width, height: b.height }, false);
    } catch (e) { /* ignore */ }
  }

  function moveEnd() {
    if (!alive(win) || state.shrunk) return;
    try { saveBounds(win.getBounds()); } catch (e) { /* ignore */ }
  }

  function resizeEnd() {
    if (!alive(win) || state.shrunk) return;
    try {
      var b = win.getBounds();
      saveBounds(b);
      var cur = svc.settings.get();
      var saved = svc.settings.save(Object.assign({}, cur, { readerWidth: b.width, readerHeight: b.height }));
      state.lastAppliedSize = { w: saved.readerWidth, h: saved.readerHeight };
    } catch (e) { /* ignore */ }
  }

  function applySettings(s) {
    if (!alive(win)) return;
    s = s || settings();
    try { win.setAlwaysOnTop(!!s.alwaysOnTop, s.alwaysOnTop ? 'floating' : 'normal'); } catch (e) { /* ignore */ }
    if (state.shrunk) return;
    try {
      win.setResizable(true);
      var sizeChanged = s.readerWidth !== state.lastAppliedSize.w || s.readerHeight !== state.lastAppliedSize.h;
      if (sizeChanged) {
        var b = win.getBounds();
        var wantW = Math.max(MIN_W, Math.round(s.readerWidth));
        var wantH = Math.max(MIN_H, Math.round(s.readerHeight));
        var nb = clampBounds({ x: b.x, y: b.y, width: wantW, height: wantH });
        win.setBounds({ x: nb.x, y: nb.y, width: wantW, height: wantH }, false);
        state.lastAppliedSize = { w: s.readerWidth, h: s.readerHeight };
      }
    } catch (e) { /* ignore */ }
  }

  function handleRequest(payload) {
    if (!payload || !payload.action) return;
    if (payload.action === 'shrink') shrink(payload.to === 'percent' ? 'percent' : 'icon');
    else if (payload.action === 'restore') restore();
    else if (payload.action === 'hide') {
      state.hidden = true;
      if (alive(win)) { try { win.hide(); } catch (e) { /* ignore */ } }
    } else if (payload.action === 'show') {
      state.hidden = false;
      if (alive(win)) { try { win.show(); } catch (e) { /* ignore */ } }
    } else if (payload.action === 'move') moveBy(payload.dx, payload.dy);
    else if (payload.action === 'move-end') moveEnd();
    else if (payload.action === 'resize') resizeBy(payload.dir, payload.dx, payload.dy);
    else if (payload.action === 'resize-end') resizeEnd();
    else if (payload.action === 'close') close();
  }

  if (svc.on) svc.on('reader-win', handleRequest);

  window.MoyuReaderWindow = {
    open: open,
    close: close,
    command: command,
    toggleShow: toggleShow,
    applySettings: applySettings,
    isOpen: function () { return alive(win); },
    onClosed: function (cb) { if (typeof cb === 'function') closeCallbacks.push(cb); },
    /** 测试/调试用：当前窗口句柄 */
    _win: function () { return win; }
  };
})();
