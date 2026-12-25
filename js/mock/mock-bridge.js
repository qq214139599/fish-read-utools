/**
 * 浏览器预览模式的桥接层（仅在非 uTools 环境下生效）
 * 单窗口 / 嵌入阅读器架构：
 *  - 同一页面里模拟「书架视图 ↔ 阅读视图」切换
 *  - 阅读视图在预览里被摆成一个居中的悬浮卡片（可拖边缘缩放、可缩成图标/透明隐藏），用来演示窗口级交互
 *  - 数据：localStorage（书架/设置/章节/文本）+ IndexedDB（大文本兜底）
 */
(function () {
  'use strict';

  if (window.utools && window.services) return; // uTools 环境：preload 已注入 services
  if (window.services) return;

  var D = window.MoyuDefaults;
  var C = window.MoyuChapters;
  if (!D || !C) return;

  var LS_LIB = 'moyu.mock.library.v1';
  var LS_SET = 'moyu.mock.settings.v1';
  var LS_TEXT = 'moyu.mock.text.';

  try { document.body.classList.add('mock'); } catch (e) { /* ignore */ }

  /* ------------------------------ 存储工具 ------------------------------ */

  function readLS(key, fb) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fb;
    } catch (e) { return fb; }
  }
  function writeLS(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }

  var dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      try {
        var req = indexedDB.open('moyu-mock', 1);
        req.onupgradeneeded = function () {
          if (!req.result.objectStoreNames.contains('texts')) req.result.createObjectStore('texts', { keyPath: 'id' });
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      } catch (e) { reject(e); }
    });
    return dbPromise;
  }
  function idbPut(id, text) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('texts', 'readwrite');
        tx.objectStore('texts').put({ id: id, text: text });
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    }).catch(function () { /* ignore */ });
  }
  function idbGet(id) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('texts', 'readonly');
        var req = tx.objectStore('texts').get(id);
        req.onsuccess = function () { resolve(req.result ? req.result.text : null); };
        req.onerror = function () { reject(req.error); };
      });
    }).catch(function () { return null; });
  }
  function idbDelete(id) {
    return openDB().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction('texts', 'readwrite');
        tx.objectStore('texts').delete(id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { resolve(); };
      });
    }).catch(function () {});
  }

  var textCache = {};

  function saveText(id, text) {
    textCache[id] = text;
    var ok = false;
    try { localStorage.setItem(LS_TEXT + id, text); ok = true; } catch (e) { ok = false; }
    if (!ok) idbPut(id, text);
  }
  function getTextSync(id) {
    if (textCache[id] !== undefined) return textCache[id];
    try {
      var t = localStorage.getItem(LS_TEXT + id);
      if (t !== null) { textCache[id] = t; return t; }
    } catch (e) { /* ignore */ }
    return null;
  }
  function getTextAsync(id) {
    var t = getTextSync(id);
    if (t !== null) return Promise.resolve(t);
    return idbGet(id).then(function (v) {
      if (v !== null) textCache[id] = v;
      return v;
    });
  }

  function sampleFallback(title) {
    var list = window.MOYU_SAMPLE_BOOKS || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].title === title) return C.normalizeText(list[i].text);
    }
    return null;
  }

  /* ------------------------------ 示例书 & 书架数据 ------------------------------ */

  function newId(prefix) {
    return (prefix || 'm') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function hashCode(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    return h;
  }

  function makeBook(title, text, fileName, format, id) {
    text = C.normalizeText(text);
    var chapters = C.splitChapters(text);
    return {
      id: id || newId('m'),
      title: (title || '未命名书籍').replace(/\.[^.]+$/, ''),
      author: '',
      format: format || 'txt',
      sourcePath: '',
      fileName: fileName || '',
      size: text.length,
      encoding: '',
      textFile: '',
      chaptersFile: '',
      coverFile: null,
      coverDataUrl: '',
      charCount: text.length,
      chapterCount: chapters.length,
      category: '',
      addedAt: Date.now(),
      lastReadAt: 0,
      progress: { charOffset: 0, percent: 0, chapterIndex: 0, updatedAt: 0 },
      chapters: chapters
    };
  }

  var memLib = null;
  var memSettings = null;

  function getLib() {
    var lib = readLS(LS_LIB, null);
    if (lib && Array.isArray(lib.books)) { memLib = lib; return lib; }
    if (memLib) return memLib;
    return { books: [] };
  }
  function setLib(lib) { memLib = lib; writeLS(LS_LIB, lib); }

  function getSettingsStored() {
    var s = readLS(LS_SET, null);
    if (s && typeof s === 'object') { memSettings = s; return s; }
    return memSettings || {};
  }
  function setSettingsStored(s) { memSettings = s; writeLS(LS_SET, s); }

  function seedSamplesIfEmpty() {
    var lib = readLS(LS_LIB, null);
    if (lib && Array.isArray(lib.books)) return;
    lib = { books: [] };
    var baseTime = Date.now();
    (window.MOYU_SAMPLE_BOOKS || []).forEach(function (s, i) {
      var text = C.normalizeText(s.text);
      var id = 'sample-' + Math.abs(hashCode(s.title)).toString(36);
      var book = makeBook(s.title, text, s.fileName, 'txt', id);
      book.addedAt = baseTime - i; // 保证示例书顺序稳定（摸鱼修仙传在前）
      saveText(id, text);
      lib.books.push(book);
    });
    setLib(lib);
  }

  function publicBook(b) {
    var out = {};
    Object.keys(b).forEach(function (k) { if (k !== 'chapters') out[k] = b[k]; });
    out.coverDataUrl = b.coverDataUrl || '';
    return out;
  }

  function updateProgressInLib(bookId, progress) {
    var lib = getLib();
    var b = lib.books.filter(function (x) { return x.id === bookId; })[0];
    if (!b) return null;
    var total = Math.max(1, b.charCount || 1);
    var offset = Math.max(0, Math.min(total, Math.round(Number(progress && progress.charOffset) || 0)));
    b.progress = {
      charOffset: offset,
      percent: Math.round((offset / total) * 10000) / 10000,
      chapterIndex: Math.max(0, Math.round(Number(progress && progress.chapterIndex) || 0)),
      updatedAt: Date.now()
    };
    b.lastReadAt = Date.now();
    setLib(lib);
    return b.progress;
  }

  function pickFiles(accept, multiple) {
    return new Promise(function (resolve) {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = accept || '';
      input.multiple = !!multiple;
      input.style.position = 'fixed';
      input.style.left = '-9999px';
      document.body.appendChild(input);
      var done = false;
      function finish(files) {
        if (done) return;
        done = true;
        resolve(files || []);
        setTimeout(function () { input.remove(); }, 50);
      }
      input.addEventListener('change', function () { finish(Array.prototype.slice.call(input.files || [])); });
      input.addEventListener('cancel', function () { finish([]); });
      input.click();
    });
  }

  function decodeTxt(u8) {
    if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
      return new TextDecoder('utf-8').decode(u8.slice(3));
    }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch (e) { /* next */ }
    try { return new TextDecoder('gb18030').decode(u8); } catch (e) { /* next */ }
    try { return new TextDecoder('gbk').decode(u8); } catch (e) { /* next */ }
    return new TextDecoder('utf-8').decode(u8);
  }

  function mockToast(msg, type) {
    var stack = document.getElementById('toastStack');
    if (!stack) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .25s';
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 260);
    }, 2600);
  }

  /* ------------------------------ 预览模式：模拟窗口尺寸/缩小/隐藏 ------------------------------ */

  var listeners = {};
  function emit(ev, data) {
    (listeners[ev] || []).forEach(function (cb) {
      try { cb(data); } catch (e) { console.error(e); }
    });
  }

  var mockWin = {
    reading: false,
    shrunk: null, // null | 'icon' | 'percent'
    card: { x: 0, y: 0, w: 520, h: 380 }, // 正常状态下阅读卡片在预览容器内的位置尺寸
    fullCard: null
  };

  function readerRootEl() { return document.getElementById('readerRoot'); }
  function readerViewEl() { return document.getElementById('readerView'); }

  function clampCard() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var c = mockWin.card;
    c.w = Math.max(280, Math.min(c.w, vw - 24));
    c.h = Math.max(200, Math.min(c.h, vh - 24));
    c.x = Math.max(6, Math.min(c.x, vw - c.w - 6));
    c.y = Math.max(6, Math.min(c.y, vh - c.h - 6));
  }

  function applyCardStyle() {
    var el = readerRootEl();
    if (!el) return;
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var style = el.style;
    if (mockWin.shrunk) {
      var cur = D.normalizeSettings(getSettingsStored());
      var iconPx = Math.min(128, Math.max(32, Math.round((Number(cur.iconSize) || 56) / 4) * 4));
      var w = mockWin.shrunk === 'percent' ? 80 : iconPx;
      var h = mockWin.shrunk === 'percent' ? 32 : iconPx;
      style.left = (vw - w - 22) + 'px';
      style.top = (vh - h - 22) + 'px';
      style.width = w + 'px';
      style.height = h + 'px';
    } else {
      clampCard();
      style.left = mockWin.card.x + 'px';
      style.top = mockWin.card.y + 'px';
      style.width = mockWin.card.w + 'px';
      style.height = mockWin.card.h + 'px';
    }
    style.position = 'absolute';
  }

  function initCardFromSettings(settings) {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var w = Math.min(Math.max(280, settings.readerWidth || 520), vw - 24);
    var h = Math.min(Math.max(200, settings.readerHeight || 380), vh - 24);
    mockWin.card = { x: Math.round((vw - w) / 2), y: Math.round((vh - h) / 2), w: w, h: h };
    applyCardStyle();
  }

  function mockResize(dir, dx, dy) {
    if (mockWin.shrunk) return;
    var c = mockWin.card;
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var x = c.x, y = c.y, w = c.w, h = c.h;
    if (dir.indexOf('e') !== -1) w = Math.max(280, Math.min(vw - x - 6, w + dx));
    if (dir.indexOf('s') !== -1) h = Math.max(200, Math.min(vh - y - 6, h + dy));
    if (dir.indexOf('w') !== -1) { var nw = Math.max(280, Math.min(x + w - 6, w - dx)); x = x + w - nw; w = nw; }
    if (dir.indexOf('n') !== -1) { var nh = Math.max(200, Math.min(y + h - 6, h - dy)); y = y + h - nh; h = nh; }
    mockWin.card = { x: x, y: y, w: w, h: h };
    applyCardStyle();
  }

  /* ------------------------------ services ------------------------------ */

  function mockImportTxtFiles(files) {
    var res = { added: [], duplicates: [], errors: [] };
    var chain = Promise.resolve();
    (files || []).forEach(function (file) {
      chain = chain.then(function () {
        var ext = (file.name.split('.').pop() || '').toLowerCase();
        if (ext !== 'txt') {
          res.errors.push({ name: file.name, error: '浏览器预览模式仅支持 TXT，EPUB / MOBI 请在 uTools 中导入' });
          return;
        }
        return file.arrayBuffer().then(function (buf) {
          var text = decodeTxt(new Uint8Array(buf));
          text = C.normalizeText(text);
          if (!text) throw new Error('未解析到正文内容');
          var lib = getLib();
          var title = file.name.replace(/\.[^.]+$/, '');
          if (lib.books.some(function (b) { return b.title === title && b.format === 'txt' && b.sourcePath === 'mock:' + file.name; })) {
            res.duplicates.push(publicBook(lib.books.filter(function (b) { return b.title === title; })[0]));
            return;
          }
          var book = makeBook(title, text, file.name, 'txt');
          book.sourcePath = 'mock:' + file.name;
          saveText(book.id, text);
          lib.books.push(book);
          setLib(lib);
          res.added.push(publicBook(book));
        }).catch(function (err) {
          res.errors.push({ name: file.name, error: (err && err.message) || String(err) });
        });
      });
    });
    return chain.then(function () { return res; });
  }

  function mockImportSamples() {
    var lib = getLib();
    var res = { added: [], duplicates: [], errors: [] };
    var sampleBase = Date.now();
    (window.MOYU_SAMPLE_BOOKS || []).forEach(function (s, i) {
      var exist = lib.books.filter(function (b) { return b.title === s.title; })[0];
      if (exist) { res.duplicates.push(publicBook(exist)); return; }
      var text = C.normalizeText(s.text);
      var id = 'sample-' + Math.abs(hashCode(s.title)).toString(36) + '-' + sampleBase.toString(36);
      var book = makeBook(s.title, text, s.fileName, 'txt', id);
      book.addedAt = sampleBase - i;
      saveText(id, text);
      lib.books.push(book);
      res.added.push(publicBook(book));
    });
    if (res.added.length) setLib(lib);
    return Promise.resolve(res);
  }

  var currentBookId = null;

  function buildReaderPayload(bookId, opts) {
    return new Promise(function (resolve) {
      var lib = getLib();
      var book = lib.books.filter(function (b) { return b.id === bookId; })[0] || lib.books[0];
      if (!book) {
        var samples = window.MOYU_SAMPLE_BOOKS || [];
        var sample = samples.filter(function (s) {
          return bookId && bookId.indexOf('sample-' + Math.abs(hashCode(s.title)).toString(36)) === 0;
        })[0] || samples[0];
        if (sample) {
          var stext = C.normalizeText(sample.text);
          var sch = C.splitChapters(stext);
          currentBookId = null;
          resolve({
            book: { id: bookId || 'sample', title: sample.title, author: '', format: 'txt', charCount: stext.length, chapterCount: sch.length },
            text: stext, chapters: sch, settings: D.normalizeSettings(getSettingsStored()), offset: 0
          });
          return;
        }
        resolve({ error: '书架中没有书籍，请先回到书架导入' });
        return;
      }
      getTextAsync(book.id).then(function (text) {
        if (!text) text = sampleFallback(book.title);
        if (!text) { resolve({ error: '找不到这本书的正文内容，请重新导入' }); return; }
        var chapters = book.chapters && book.chapters.length ? book.chapters : C.splitChapters(text);
        var settings = D.normalizeSettings(getSettingsStored());
        var offset = 0;
        var reqOffset = opts && typeof opts.offset === 'number' ? opts.offset : null;
        if (reqOffset !== null && reqOffset >= 0) offset = reqOffset;
        else if (settings.saveProgress && book.progress && book.progress.charOffset > 0) offset = book.progress.charOffset;
        currentBookId = book.id;
        resolve({
          book: { id: book.id, title: book.title, author: book.author || '', format: book.format, charCount: text.length, chapterCount: chapters.length },
          text: text, chapters: chapters, settings: settings, offset: offset
        });
      });
    });
  }

  var services = {
    env: {
      isMock: true,
      isUtools: false,
      isMac: /Mac|iPhone|iPad/.test(navigator.platform),
      isWindows: /Win/.test(navigator.platform),
      dataDir: ''
    },

    library: {
      list: function () { return getLib().books.map(publicBook); },

      importFiles: function () { return pickFiles('.txt,.epub,.mobi', true).then(mockImportTxtFiles); },

      importFromUrl: function (url) {
        return fetch(url).then(function (resp) {
          if (!resp.ok) throw new Error('下载失败，HTTP ' + resp.status);
          return resp.text();
        }).then(function (text) {
          text = C.normalizeText(text);
          if (!text) throw new Error('下载内容为空');
          var name = '在线书籍';
          try { name = decodeURIComponent(new URL(url).pathname.split('/').pop() || '') || '在线书籍'; } catch (e) { /* ignore */ }
          var lib = getLib();
          var book = makeBook(name.replace(/\.[^.]+$/, ''), text, name, 'txt');
          book.sourcePath = url;
          saveText(book.id, text);
          lib.books.push(book);
          setLib(lib);
          return { ok: true, book: publicBook(book) };
        }).catch(function (err) {
          return { ok: false, error: '浏览器预览受跨域限制或网络影响，无法下载该链接（' + ((err && err.message) || err) + '）；请在 uTools 中导入在线 TXT' };
        });
      },

      importSamples: function () { return mockImportSamples(); },

      remove: function (id) {
        var lib = getLib();
        lib.books = lib.books.filter(function (b) { return b.id !== id; });
        setLib(lib);
        try { localStorage.removeItem(LS_TEXT + id); } catch (e) { /* ignore */ }
        delete textCache[id];
        idbDelete(id);
        return { ok: true };
      },

      update: function (id, patch) {
        var lib = getLib();
        var b = lib.books.filter(function (x) { return x.id === id; })[0];
        if (!b) return null;
        if (patch && typeof patch.title === 'string') b.title = patch.title.trim().slice(0, 80) || '未命名书籍';
        if (patch && typeof patch.author === 'string') b.author = patch.author.trim().slice(0, 40);
        if (patch && typeof patch.category === 'string') b.category = patch.category.trim().slice(0, 20);
        setLib(lib);
        return publicBook(b);
      },

      setCover: function (id) {
        return pickFiles('image/jpeg,image/png,image/gif,image/webp', false).then(function (files) {
          if (!files.length) return { ok: false, canceled: true };
          var file = files[0];
          return new Promise(function (resolve) {
            var reader = new FileReader();
            reader.onload = function () {
              var img = new Image();
              img.onload = function () {
                try {
                  var maxW = 240, maxH = 320;
                  var scale = Math.min(1, maxW / img.width, maxH / img.height);
                  var cv = document.createElement('canvas');
                  cv.width = Math.max(1, Math.round(img.width * scale));
                  cv.height = Math.max(1, Math.round(img.height * scale));
                  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
                  var dataUrl = cv.toDataURL('image/jpeg', 0.82);
                  var lib = getLib();
                  var b = lib.books.filter(function (x) { return x.id === id; })[0];
                  if (!b) return resolve({ ok: false, error: '书籍不存在' });
                  b.coverDataUrl = dataUrl;
                  setLib(lib);
                  resolve({ ok: true, book: publicBook(b) });
                } catch (e) { resolve({ ok: false, error: '处理图片失败' }); }
              };
              img.onerror = function () { resolve({ ok: false, error: '图片无法读取' }); };
              img.src = reader.result;
            };
            reader.onerror = function () { resolve({ ok: false, error: '读取图片失败' }); };
            reader.readAsDataURL(file);
          });
        });
      },

      changeSource: function (id) {
        return pickFiles('.txt', false).then(function (files) {
          if (!files.length) return { ok: false, canceled: true };
          var file = files[0];
          var ext = (file.name.split('.').pop() || '').toLowerCase();
          if (ext !== 'txt') return { ok: false, error: '浏览器预览模式仅支持 TXT' };
          return file.arrayBuffer().then(function (buf) {
            var text = C.normalizeText(decodeTxt(new Uint8Array(buf)));
            if (!text) throw new Error('未解析到正文内容');
            var lib = getLib();
            var b = lib.books.filter(function (x) { return x.id === id; })[0];
            if (!b) return { ok: false, error: '书籍不存在' };
            var chapters = C.splitChapters(text);
            b.chapters = chapters;
            b.chapterCount = chapters.length;
            b.charCount = text.length;
            b.fileName = file.name;
            b.sourcePath = 'mock:' + file.name;
            b.progress = { charOffset: 0, percent: 0, chapterIndex: 0, updatedAt: 0 };
            saveText(id, text);
            setLib(lib);
            return { ok: true, book: publicBook(b) };
          }).catch(function (err) {
            return { ok: false, error: (err && err.message) || String(err) };
          });
        });
      },

      chapters: function (id) {
        var b = getLib().books.filter(function (x) { return x.id === id; })[0];
        return b && b.chapters ? b.chapters : [];
      },

      search: function (id, keyword) {
        var b = getLib().books.filter(function (x) { return x.id === id; })[0];
        if (!b) return [];
        var text = getTextSync(id);
        if (text === null) return [];
        var chapters = b.chapters && b.chapters.length ? b.chapters : C.splitChapters(text);
        return C.searchText(text, keyword, chapters, 200);
      }
    },

    reader: {
      load: function (bookId, opts) { return buildReaderPayload(bookId, opts || {}); },

      saveProgress: function (progress) {
        if (!currentBookId) return null;
        var saved = updateProgressInLib(currentBookId, progress);
        if (saved) emit('reader-progress', { bookId: currentBookId, progress: saved });
        return saved;
      },

      patchSettings: function (patch) {
        var merged = D.normalizeSettings(Object.assign({}, getSettingsStored(), patch || {}));
        setSettingsStored(merged);
        emit('settings-changed', merged);
        return merged;
      },

      setMode: function (active) {
        mockWin.reading = !!active;
        if (active) {
          initCardFromSettings(D.normalizeSettings(getSettingsStored()));
        } else {
          mockWin.shrunk = null;
          document.body.classList.remove('mock-stealth-hidden');
        }
      },

      layout: function () {
        if (mockWin.reading) initCardFromSettings(D.normalizeSettings(getSettingsStored()));
      },

      stealth: function (action, extra) {
        var el = readerRootEl();
        if (!el) return;
        var e = extra || {};
        if (action === 'shrink') {
          if (!mockWin.shrunk) mockWin.fullCard = { x: mockWin.card.x, y: mockWin.card.y, w: mockWin.card.w, h: mockWin.card.h };
          mockWin.shrunk = e.to === 'percent' ? 'percent' : 'icon';
          applyCardStyle();
        } else if (action === 'restore') {
          mockWin.shrunk = null;
          if (mockWin.fullCard) mockWin.card = mockWin.fullCard;
          applyCardStyle();
          document.body.classList.remove('mock-stealth-hidden');
        } else if (action === 'hide-window') {
          // 不用内联 opacity（会覆盖 stealth-invisible 等 CSS 规则），改用 body class
          document.body.classList.add('mock-stealth-hidden');
        } else if (action === 'show-window') {
          document.body.classList.remove('mock-stealth-hidden');
        }
      },

      moveBy: function (dx, dy) {
        if (!mockWin.reading || mockWin.shrunk) return;
        mockWin.card.x += Math.round(Number(dx) || 0);
        mockWin.card.y += Math.round(Number(dy) || 0);
        clampCard();
        applyCardStyle();
      },

      moveEnd: function () {},

      resize: function (dir, dx, dy) { mockResize(dir, dx, dy); },

      resizeEnd: function () {
        var s = D.normalizeSettings(getSettingsStored());
        s.readerWidth = mockWin.card.w;
        s.readerHeight = mockWin.card.h;
        setSettingsStored(s);
      },

      log: function () { /* 浏览器预览模式不写日志文件 */ }
    },

    settings: {
      get: function () { return D.normalizeSettings(getSettingsStored()); },
      save: function (next) {
        var prev = D.normalizeSettings(getSettingsStored());
        var merged = D.normalizeSettings(Object.assign({}, prev, next || {}));
        setSettingsStored(merged);
        if (mockWin.reading && !mockWin.shrunk && (prev.readerWidth !== merged.readerWidth || prev.readerHeight !== merged.readerHeight)) {
          initCardFromSettings(merged);
        }
        return merged;
      }
    },

    icon: {
      /** 预览模式：用文件选择框选图片并读成 dataURL（压缩交给页面 canvas） */
      pick: function () {
        return pickFiles('image/png,image/jpeg,image/gif,image/webp', false).then(function (files) {
          if (!files.length) return { ok: false, canceled: true };
          var file = files[0];
          return new Promise(function (resolve) {
            var fr = new FileReader();
            fr.onload = function () { resolve({ ok: true, dataUrl: String(fr.result || '') }); };
            fr.onerror = function () { resolve({ ok: false, error: '读取图片失败' }); };
            fr.readAsDataURL(file);
          });
        });
      }
    },

    app: {
      minimize: function () { mockToast('浏览器预览模式无法最小化窗口', 'info'); },
      close: function () {
        try { window.close(); } catch (e) { /* ignore */ }
        setTimeout(function () { mockToast('这是浏览器预览页，直接关闭浏览器标签页即可', 'info'); }, 60);
      },
      openDataDir: function () { mockToast('浏览器预览模式的数据保存在 localStorage / IndexedDB 中', 'info'); }
    },

    on: function (ev, cb) {
      if (typeof cb !== 'function') return;
      (listeners[ev] = listeners[ev] || []).push(cb);
    },

    ready: function () {
      getLib().books.forEach(function (b) {
        if (getTextSync(b.id) !== null) return;
        getTextAsync(b.id);
      });
    }
  };

  seedSamplesIfEmpty();
  window.services = services;
})();
