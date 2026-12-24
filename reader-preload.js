'use strict';
/**
 * 阅读器悬浮窗口 preload（reader.html 的预加载脚本）
 * 职责：
 *  1. 向前端暴露 window.services.reader：读取正文/章节/设置、保存进度、更新设置、窗口级请求、日志
 *  2. 快速隐藏的鼠标位置轮询（80ms）：窗口创建时设置了 backgroundThrottling:false，不会被后台节流；
 *     用 utools.getCursorScreenPoint() 对比 window.screenX/screenY/outerWidth/outerHeight，
 *     鼠标移出窗口 → 下发 enter-stealth；缩小/隐藏后鼠标移回 → 下发 exit-stealth
 *  3. 接收主界面转发的 reader:open / reader:command（切书、翻页、切章、设置更新等）
 */
const { ipcRenderer } = require('electron');
const os = require('os');
const { createStore } = require('./lib/store.js');
const { makeLogger } = require('./lib/debug-log.js');

let dataDir = '';
try { dataDir = utools.getPluginLocalDataPath(); } catch (e) { dataDir = ''; }
const log = makeLogger(dataDir || os.tmpdir(), 'reader');
const store = createStore(dataDir);
log('reader-preload loaded', { dataDir });

let cachedSettings = store.getSettings();
let currentBookId = null;

const openCallbacks = [];
const commandCallbacks = [];
let pendingOpen = null;

// 快速隐藏状态（由页面通过 services.reader.stealth 更新）
const watchState = { shrunk: null, hidden: false };
let cursorOutsideSince = 0;
let lastEnterSent = 0;
// 拖拽缩放窗口期间（鼠标会拖到窗口边缘甚至外面）暂停快速隐藏检测，松手后再给一小段宽限期
let resizingUntil = 0;

function emitCommand(cmd, extra) {
  const payload = Object.assign({ cmd: cmd }, extra || {});
  commandCallbacks.slice().forEach((cb) => {
    try { cb(payload); } catch (e) { console.error('[moyu] command cb error', e); }
  });
}

/* ------------------------------ 光标轮询（快速隐藏） ------------------------------ */

function currentWindowBounds() {
  return { x: window.screenX, y: window.screenY, width: window.outerWidth, height: window.outerHeight };
}

function startCursorWatch() {
  setInterval(() => {
    const s = cachedSettings;
    if (!s || s.quickHide === 'off') { cursorOutsideSince = 0; return; }
    if (Date.now() < resizingUntil) { cursorOutsideSince = 0; return; }
    let p, b;
    try {
      p = utools.getCursorScreenPoint();
      b = currentWindowBounds();
    } catch (e) { return; }
    if (!b.width || !b.height) return;
    const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
    const now = Date.now();

    if (inside) {
      cursorOutsideSince = 0;
      if (watchState.shrunk && (s.quickHide === 'percent' || s.quickHide === 'icon')) {
        log('cursor watch: inside shrunk bounds -> exit-stealth', s.quickHide);
        emitCommand('exit-stealth');
      } else if (watchState.hidden && s.quickHide === 'hide') {
        log('cursor watch: inside hidden bounds -> exit-stealth', s.quickHide);
        emitCommand('exit-stealth');
      }
      return;
    }
    if (watchState.shrunk || watchState.hidden) return; // 已处于缩小/隐藏态，等待恢复条件（移回或双击）

    const delay = Math.max(0, Number(s.hideDelay) || 0);
    if (!cursorOutsideSince) {
      cursorOutsideSince = now;
      if (delay > 0) return;
    } else if (now - cursorOutsideSince < delay) {
      return;
    }
    if (now - lastEnterSent < 250) return; // 透明隐藏（hide-dblclick）模式不会更新 shrunk/hidden，限制重复下发频率
    lastEnterSent = now;
    cursorOutsideSince = 0;
    log('cursor watch: outside -> enter-stealth', s.quickHide, 'windowMove=' + !!s.windowMove, 'bounds=' + JSON.stringify(b));
    emitCommand('enter-stealth');
  }, 80);
}

/* ------------------------------ 数据加载 ------------------------------ */

function buildPayload(req) {
  const bookId = req && req.bookId;
  const p = store.getReaderPayload(bookId);
  const settings = store.getSettings();
  cachedSettings = settings;
  const book = p.book;
  const reqOffset = req && typeof req.offset === 'number' ? req.offset : null;
  let offset;
  if (reqOffset !== null && reqOffset >= 0) offset = reqOffset;
  else if (settings.saveProgress && book.progress && book.progress.charOffset > 0) offset = book.progress.charOffset;
  else offset = 0;
  currentBookId = book.id;
  return {
    book: {
      id: book.id,
      title: book.title,
      author: book.author || '',
      format: book.format,
      charCount: book.charCount,
      chapterCount: book.chapterCount
    },
    text: p.text,
    chapters: p.chapters,
    settings: settings,
    offset: offset
  };
}

/* ------------------------------ 主界面发来的消息 ------------------------------ */

ipcRenderer.on('reader:open', (e, req) => {
  log('reader:open', { bookId: req && req.bookId, offset: req && req.offset });
  if (!openCallbacks.length) { pendingOpen = req || {}; return; }
  openCallbacks.slice().forEach((cb) => {
    try { cb(req || {}); } catch (err) { console.error('[moyu] open cb error', err); }
  });
});

ipcRenderer.on('reader:command', (e, payload) => {
  const cmd = payload && payload.cmd;
  if (!cmd) return;
  if (cmd === 'settings' && payload.settings) {
    cachedSettings = payload.settings;
  }
  if (cmd !== 'settings') log('command', cmd);
  commandCallbacks.slice().forEach((cb) => {
    try { cb(payload); } catch (err) { console.error('[moyu] command cb error', err); }
  });
});

/* ------------------------------ services ------------------------------ */

window.services = {
  env: {
    isUtools: true,
    isMock: false,
    isMac: !!utools.isMacOS(),
    isWindows: !!utools.isWindows()
  },
  reader: {
    /** 读取一本书的正文/章节/设置/起始偏移（同步返回，嵌入阅读器会 Promise.resolve 包装） */
    load(bookId, opts) {
      try {
        const payload = buildPayload({ bookId: bookId, offset: opts && typeof opts.offset === 'number' ? opts.offset : null });
        log('load', { bookId: bookId, offset: payload.offset, chapters: payload.chapters && payload.chapters.length });
        return payload;
      } catch (e) {
        log('load failed', e);
        return { error: (e && e.message) || '加载书籍失败' };
      }
    },

    saveProgress(progress) {
      if (!currentBookId) return null;
      try {
        const book = store.updateProgress(currentBookId, progress || {});
        if (book && book.progress) {
          utools.sendToParent('reader:progress', { bookId: currentBookId, progress: book.progress });
          return book.progress;
        }
      } catch (e) { /* ignore */ }
      return null;
    },

    patchSettings(patch) {
      try {
        const saved = store.saveSettings(patch || {});
        cachedSettings = saved;
        utools.sendToParent('reader:settings-changed', saved);
        return saved;
      } catch (e) {
        return store.getSettings();
      }
    },

    /** 窗口级请求：交给主界面脚本操作阅读器窗口（缩小/恢复/隐藏/显示/缩放/关闭） */
    stealth(action, extra) {
      const e = extra || {};
      log('[ui] -> stealth', action, e.to || '');
      if (action === 'shrink') {
        watchState.shrunk = e.to === 'percent' ? 'percent' : 'icon';
        utools.sendToParent('reader:win', { action: 'shrink', to: watchState.shrunk });
      } else if (action === 'restore') {
        watchState.shrunk = null;
        utools.sendToParent('reader:win', { action: 'restore' });
      } else if (action === 'hide-window') {
        watchState.hidden = true;
        utools.sendToParent('reader:win', { action: 'hide' });
      } else if (action === 'show-window') {
        watchState.hidden = false;
        utools.sendToParent('reader:win', { action: 'show' });
      }
    },

    /** 拖动窗口：把屏幕坐标增量发给主界面，由 reader-window.js 用 setBounds 移动窗口 */
    moveBy(dx, dy) {
      utools.sendToParent('reader:win', { action: 'move', dx: dx, dy: dy });
    },

    moveEnd() {
      utools.sendToParent('reader:win', { action: 'move-end' });
    },

    resize(dir, dx, dy) {
      // 拖拽缩放中：持续续期，避免鼠标拖出窗口边界时被快速隐藏打断
      resizingUntil = Date.now() + 800;
      cursorOutsideSince = 0;
      utools.sendToParent('reader:win', { action: 'resize', dir: dir, dx: dx, dy: dy });
    },

    resizeEnd() {
      // 松手后再留 450ms 宽限期（此时鼠标通常还在窗口边缘上），之后恢复快速隐藏检测
      resizingUntil = Date.now() + 450;
      cursorOutsideSince = 0;
      utools.sendToParent('reader:win', { action: 'resize-end' });
    },

    requestClose() {
      utools.sendToParent('reader:win', { action: 'close' });
    },

    /** 主界面要求打开/切换书籍 */
    onOpen(cb) {
      if (typeof cb !== 'function') return;
      openCallbacks.push(cb);
      if (pendingOpen) {
        const req = pendingOpen;
        pendingOpen = null;
        setTimeout(() => { try { cb(req); } catch (e) { /* ignore */ } }, 0);
      }
    },

    /** 主界面发来的指令（翻页/切章/设置更新/隐藏恢复等） */
    onCommand(cb) {
      if (typeof cb === 'function') commandCallbacks.push(cb);
    },

    log() {
      try {
        log.apply(null, ['[ui]'].concat(Array.prototype.slice.call(arguments)));
      } catch (e) { /* ignore */ }
    }
  }
};

startCursorWatch();
