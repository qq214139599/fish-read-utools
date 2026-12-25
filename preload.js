'use strict';
/**
 * 插件主界面 preload（index.html 的预加载脚本）
 * 架构（v3.0.0，参考 utools-electronic-wooden-fish 的模式）：
 *  - index.html 直接嵌在 uTools 主窗口里显示书架（不再另开自定义书架窗口）
 *  - 阅读器是独立的悬浮窗口 reader.html，由页面脚本调用 utools.createBrowserWindow 创建并持有窗口句柄
 *  - 本 preload 负责：Node 侧数据能力（书库/导入/设置）、把阅读器窗口 preload 通过 sendToParent 发来的
 *    窗口请求/进度/设置变更转发给页面（services.on 事件）
 */
const { ipcRenderer } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { createStore } = require('./lib/store.js');
const { makeLogger } = require('./lib/debug-log.js');
const importer = require('./lib/importer.js');
const { searchText } = require('./js/shared/chapters.js');

let dataDir = '';
try { dataDir = utools.getPluginLocalDataPath(); } catch (e) { dataDir = ''; }
const log = makeLogger(dataDir || os.tmpdir(), 'main');
const store = createStore(dataDir);
log('main preload loaded', { dataDir, href: (() => { try { return location.pathname; } catch (e) { return '?'; } })() });

const listeners = {};
function emit(ev, data) {
  (listeners[ev] || []).forEach((cb) => {
    try { cb(data); } catch (e) { console.error('[moyu] listener error', e); }
  });
}

let cachedSettings = store.getSettings();

function coverMime(ext) {
  return { '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' }[ext] || 'image/jpeg';
}

function decorate(book) {
  const out = Object.assign({}, book);
  out.coverDataUrl = '';
  if (book.coverFile) {
    try {
      const abs = path.join(store.dataDir, book.coverFile);
      const buf = fs.readFileSync(abs);
      if (buf.length < 3 * 1024 * 1024) {
        out.coverDataUrl = 'data:' + coverMime(path.extname(book.coverFile).toLowerCase()) + ';base64,' + buf.toString('base64');
      }
    } catch (e) { /* ignore */ }
  }
  return out;
}

function importPaths(paths) {
  const result = { added: [], duplicates: [], errors: [] };
  (paths || []).forEach((p) => {
    try {
      const r = importer.importFile(store, p);
      if (r.duplicate) result.duplicates.push(decorate(r.book));
      else result.added.push(decorate(r.book));
    } catch (e) {
      result.errors.push({ name: path.basename(String(p)), error: e && e.message ? e.message : String(e) });
    }
  });
  return result;
}

function pickBookFile() {
  return utools.showOpenDialog({
    title: '选择书籍',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '电子书 (txt / epub / mobi)', extensions: ['txt', 'epub', 'mobi'] }]
  });
}

const services = {
  env: {
    isUtools: true,
    isMock: false,
    isMac: !!utools.isMacOS(),
    isWindows: !!utools.isWindows(),
    platform: utools.isMacOS() ? 'darwin' : (utools.isWindows() ? 'win32' : 'linux'),
    dataDir: store.dataDir
  },

  library: {
    list() {
      return store.listBooks().map(decorate);
    },

    importFiles() {
      const paths = pickBookFile();
      if (!paths || !paths.length) return { added: [], duplicates: [], errors: [], canceled: true };
      return importPaths(paths);
    },

    importPaths(paths) {
      return importPaths(paths);
    },

    async importFromUrl(url) {
      try {
        const book = await importer.importFromUrl(store, url);
        return { ok: true, book: decorate(book) };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },

    importSamples() {
      const dir = path.join(__dirname, 'samples');
      let files = [];
      try { files = fs.readdirSync(dir).filter((f) => /\.txt$/i.test(f)).map((f) => path.join(dir, f)); } catch (e) { /* ignore */ }
      return importPaths(files);
    },

    remove(id) {
      return { ok: store.removeBook(id) };
    },

    update(id, patch) {
      const allow = {};
      if (patch && typeof patch.title === 'string') allow.title = patch.title.trim().slice(0, 80) || '未命名书籍';
      if (patch && typeof patch.author === 'string') allow.author = patch.author.trim().slice(0, 40);
      if (patch && typeof patch.category === 'string') allow.category = patch.category.trim().slice(0, 20);
      const book = store.updateBook(id, allow);
      return book ? decorate(book) : null;
    },

    setCover(id) {
      const book = store.getBook(id);
      if (!book) return { ok: false, error: '书籍不存在' };
      const paths = utools.showOpenDialog({
        title: '选择封面图片',
        properties: ['openFile'],
        filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }]
      });
      if (!paths || !paths.length) return { ok: false, canceled: true };
      try {
        let ext = path.extname(paths[0]).toLowerCase();
        if (ext === '.jpeg') ext = '.jpg';
        if (!['.jpg', '.png', '.gif', '.webp'].includes(ext)) return { ok: false, error: '仅支持 jpg / png / gif / webp 图片' };
        if (book.coverFile) {
          try { fs.unlinkSync(path.join(store.dataDir, book.coverFile)); } catch (e) { /* ignore */ }
        }
        const rel = 'covers/' + id + ext;
        fs.copyFileSync(paths[0], path.join(store.dataDir, rel));
        const updated = store.updateBook(id, { coverFile: rel });
        return { ok: true, book: decorate(updated) };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },

    changeSource(id) {
      const book = store.getBook(id);
      if (!book) return { ok: false, error: '书籍不存在' };
      const paths = utools.showOpenDialog({
        title: '重新选择书籍文件',
        properties: ['openFile'],
        filters: [{ name: '电子书 (txt / epub / mobi)', extensions: ['txt', 'epub', 'mobi'] }]
      });
      if (!paths || !paths.length) return { ok: false, canceled: true };
      try {
        const updated = importer.replaceSource(store, id, paths[0]);
        return { ok: true, book: decorate(updated) };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },

    chapters(id) {
      try { return store.readChapters(id); } catch (e) { return []; }
    },

    search(id, keyword) {
      try {
        const text = store.readText(id);
        const chapters = store.readChapters(id);
        return searchText(text, keyword, chapters, 200);
      } catch (e) {
        return [];
      }
    }
  },

  icon: {
    /** 选择一张本地图片作为「缩小为小图标」的自定义图标，返回 dataURL（压缩由页面 canvas 完成） */
    pick() {
      const paths = utools.showOpenDialog({
        title: '选择图标图片',
        properties: ['openFile'],
        filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'ico'] }]
      });
      if (!paths || !paths.length) return { ok: false, canceled: true };
      try {
        const p = paths[0];
        const ext = path.extname(p).toLowerCase();
        const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon' }[ext] || 'image/png';
        const buf = fs.readFileSync(p);
        if (buf.length > 8 * 1024 * 1024) return { ok: false, error: '图片过大（超过 8MB）' };
        return { ok: true, dataUrl: 'data:' + mime + ';base64,' + buf.toString('base64') };
      } catch (e) {
        return { ok: false, error: (e && e.message) || '读取图片失败' };
      }
    }
  },

  colorPicker: {
    /** 屏幕截屏取色兜底（页面优先用 EyeDropper API；不可用时退回 uTools 框选截屏，取选区中心颜色） */
    capture() {
      return new Promise(function (resolve) {
        try {
          if (!utools || typeof utools.screenCapture !== 'function') return resolve(null);
          var ret = utools.screenCapture(function (imgBase64) { resolve(imgBase64 || null); });
          if (ret && typeof ret.then === 'function') {
            ret.then(function (v) { resolve(v || null); }, function () { resolve(null); });
          }
        } catch (e) { resolve(null); }
      });
    }
  },

  settings: {
    get() {
      return cachedSettings;
    },
    save(next) {
      const saved = store.saveSettings(next);
      cachedSettings = saved;
      log('settings saved', { windowMove: saved.windowMove, quickHide: saved.quickHide, bgTransparency: saved.bgTransparency, shelfView: saved.shelfView });
      return saved;
    }
  },

  app: {
    minimize() {
      try { utools.hideMainWindow(); } catch (e) { /* ignore */ }
    },
    close() {
      try { utools.outPlugin(); } catch (e) { /* ignore */ }
    },
    openDataDir() {
      try { utools.shellOpenPath(store.dataDir); } catch (e) { /* ignore */ }
    }
  },

  on(event, cb) {
    if (typeof cb !== 'function') return;
    (listeners[event] = listeners[event] || []).push(cb);
  },

  ready() {
    cachedSettings = store.getSettings();
    log('shelf ready');
  }
};

/* ------------------------------ 来自阅读器窗口的消息（reader-preload -> sendToParent） ------------------------------ */

ipcRenderer.on('reader:win', (e, payload) => {
  if (!payload) return;
  if (payload.action !== 'resize') log('reader:win', payload.action, payload.dir || '');
  emit('reader-win', payload);
});
ipcRenderer.on('reader:progress', (e, payload) => {
  emit('reader-progress', payload);
});
ipcRenderer.on('reader:settings-changed', (e, settings) => {
  if (!settings) return;
  cachedSettings = settings;
  log('reader:settings-changed', { windowMove: settings.windowMove, quickHide: settings.quickHide });
  emit('settings-changed', settings);
});
ipcRenderer.on('reader:log', (e, msg) => {
  if (msg) log('[reader]', msg);
});

window.services = services;
