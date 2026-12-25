/**
 * 摸鱼阅读 · 书架界面逻辑
 */
(function () {
  'use strict';

  var svc = window.services;
  var D = window.MoyuDefaults;
  var Keys = window.MoyuKeys;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  if (!svc) {
    document.body.innerHTML = '<div style="padding:40px;text-align:center;color:#888">初始化失败：缺少 services</div>';
    return;
  }

  var els = {
    window: $('#window'),
    searchInput: $('#searchInput'),
    searchClear: $('#searchClear'),
    bookGrid: $('#bookGrid'),
    bookArea: $('#bookArea'),
    emptyState: $('#emptyState'),
    emptyTitle: $('#emptyTitle'),
    emptySub: $('#emptySub'),
    emptyActions: $('.empty-actions'),
    cats: $('#cats'),
    sortLabel: $('#sortLabel'),
    btnSort: $('#btnSort'),
    btnEdit: $('#btnEdit'),
    btnMenu: $('#btnMenu'),
    btnMoveToggle: $('#btnMoveToggle'),
    moveToggleText: $('#moveToggleText'),
    btnCloseReader: $('#btnCloseReader'),
    btnImport: $('#btnImport'),
    btnSettings: $('#btnSettings'),
    btnEmptyImport: $('#btnEmptyImport'),
    btnEmptyDemo: $('#btnEmptyDemo'),
    btnWinClose: $('#btnWinClose'),
    btnWinMin: $('#btnWinMin'),
    fabView: $('#fabView'),
    fabTheme: $('#fabTheme'),
    fabHelp: $('#fabHelp'),
    modalLayer: $('#modalLayer'),
    modalBox: $('#modalBox'),
    ctxMenu: $('#ctxMenu'),
    toastStack: $('#toastStack'),
    globalTip: $('#globalTip')
  };

  var state = {
    books: [],
    settings: D.normalizeSettings(svc.settings.get()),
    category: '全部',
    sort: 'recent',
    editMode: false,
    view: 'grid',
    shelfQuery: '',
    readerOpen: false,
    readerBookId: null,
    modal: null,
    settingsForm: null,
    settingsTab: 'appearance',
    captureCombo: null,
    captureOld: '',
    captureGot: false,
    chapters: null,
    search: null,
    ctxActions: null
  };

  var SORT_OPTIONS = [
    { value: 'recent', label: '最近阅读' },
    { value: 'added', label: '最近添加' },
    { value: 'title', label: '按书名' }
  ];

  // 恢复上次选择的网格/列表视图
  state.view = state.settings.shelfView === 'list' ? 'list' : 'grid';

  // 浏览器预览模式：阅读器是页面内的模拟卡片（MoyuReader）；uTools 模式：阅读器是独立悬浮窗口（MoyuReaderWindow）
  var isMock = !!(svc.env && svc.env.isMock);

  /** 设置变化后统一同步到界面与阅读器（预览卡片 / 独立阅读器窗口） */
  function applySettingsLocally(next) {
    state.settings = D.normalizeSettings(next);
    updateToolbar();
    if (isMock) {
      if (window.MoyuReader && window.MoyuReader.isActive()) window.MoyuReader.applySettings(state.settings);
    } else if (window.MoyuReaderWindow) {
      window.MoyuReaderWindow.applySettings(state.settings);
      window.MoyuReaderWindow.command({ cmd: 'settings', settings: state.settings });
    }
  }

  /* ------------------------------ 通用 UI ------------------------------ */

  function showToast(msg, type, ms) {
    var el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    el.textContent = msg;
    els.toastStack.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .25s ease';
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 260);
    }, ms || 2400);
  }

  function hideCtxMenu() {
    els.ctxMenu.classList.add('hidden');
    els.ctxMenu.innerHTML = '';
    state.ctxActions = null;
  }

  /** items: [{label, icon(svg string), action(fn), danger, sep}] */
  function showMenuAt(items, x, y) {
    var actions = {};
    var html = '';
    items.forEach(function (it, i) {
      if (it.sep) { html += '<div class="menu-sep"></div>'; return; }
      var key = 'm' + i;
      if (it.action) actions[key] = it.action;
      html += '<div class="menu-item' + (it.danger ? ' danger' : '') + (it.checked ? ' checked' : '') + '" data-key="' + key + '">' +
        (it.icon || '') + '<span>' + esc(it.label) + '</span></div>';
    });
    els.ctxMenu.innerHTML = html;
    state.ctxActions = actions;
    els.ctxMenu.classList.remove('hidden');
    var w = els.ctxMenu.offsetWidth || 190;
    var h = els.ctxMenu.offsetHeight || 200;
    var maxX = window.innerWidth - w - 8;
    var maxY = window.innerHeight - h - 8;
    els.ctxMenu.style.left = Math.max(8, Math.min(x, maxX)) + 'px';
    els.ctxMenu.style.top = Math.max(8, Math.min(y, maxY)) + 'px';
  }

  els.ctxMenu.addEventListener('click', function (e) {
    var item = e.target.closest('.menu-item');
    if (!item || !state.ctxActions) return;
    var fn = state.ctxActions[item.dataset.key];
    hideCtxMenu();
    if (fn) fn();
  });

  /* ------------------------------ 悬浮提示 ------------------------------ */

  function showTip(el) {
    var text = el.getAttribute('data-tip');
    if (!text) return;
    var tip = els.globalTip;
    tip.textContent = text;
    tip.classList.remove('hidden', 'below');
    tip.style.left = '0px';
    tip.style.top = '0px';
    var rect = el.getBoundingClientRect();
    var tw = tip.offsetWidth;
    var th = tip.offsetHeight;
    var left = Math.max(8, Math.min(rect.left + rect.width / 2 - tw / 2, window.innerWidth - tw - 8));
    var top = rect.top - th - 10;
    var below = false;
    if (top < 8) { top = rect.bottom + 10; below = true; }
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
    tip.style.setProperty('--arrow-x', Math.max(10, Math.min(tw - 22, rect.left + rect.width / 2 - left - 5)) + 'px');
    tip.classList.toggle('below', below);
  }
  function hideTip() { els.globalTip.classList.add('hidden'); }

  document.addEventListener('mouseover', function (e) {
    var tip = e.target.closest ? e.target.closest('.tip') : null;
    if (tip) showTip(tip);
  });
  document.addEventListener('mouseout', function (e) {
    var tip = e.target.closest ? e.target.closest('.tip') : null;
    if (tip) hideTip();
  });

  /* ------------------------------ 书架渲染 ------------------------------ */

  function loadBooks() {
    try {
      state.books = svc.library.list() || [];
    } catch (e) {
      state.books = [];
      showToast('读取书架失败：' + (e && e.message ? e.message : e), 'error');
    }
    renderAll();
  }

  function categories() {
    var set = [];
    state.books.forEach(function (b) {
      if (b.category && set.indexOf(b.category) === -1) set.push(b.category);
    });
    return ['全部'].concat(set);
  }

  function sortedBooks(list) {
    var arr = list.slice();
    if (state.sort === 'title') {
      arr.sort(function (a, b) { return String(a.title).localeCompare(String(b.title), 'zh-Hans-CN'); });
    } else if (state.sort === 'added') {
      arr.sort(function (a, b) { return (b.addedAt || 0) - (a.addedAt || 0); });
    } else {
      arr.sort(function (a, b) {
        return (b.lastReadAt || 0) - (a.lastReadAt || 0) || (b.addedAt || 0) - (a.addedAt || 0);
      });
    }
    return arr;
  }

  function renderCats() {
    var cats = categories();
    if (cats.indexOf(state.category) === -1) state.category = '全部';
    els.cats.innerHTML = cats.map(function (c) {
      return '<button class="cat-tab' + (c === state.category ? ' active' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
  }

  function cardHtml(b) {
    var pct = b.progress && b.progress.percent > 0 ? Math.min(100, Math.round(b.progress.percent * 100)) : 0;
    var hasImg = !!b.coverDataUrl;
    var coverAttr = hasImg ? ' style="background-image:url(\'' + b.coverDataUrl + '\')"' : '';
    return '<div class="book-card" data-id="' + esc(b.id) + '">' +
      '<div class="cover' + (hasImg ? ' has-img' : '') + '"' + coverAttr + '>' +
        '<div class="cover-title">' + esc(b.title) + '</div>' +
        '<span class="badge-format">' + esc(b.format || 'txt') + '</span>' +
        (pct > 0 ? '<span class="badge-progress" data-progress="' + esc(b.id) + '">' + pct + '%</span>' : '') +
        (state.editMode ? '<button class="del-btn" data-del="' + esc(b.id) + '">删除</button>' : '') +
      '</div>' +
      '<div class="book-title" title="' + esc(b.title) + '">' + esc(b.title) + '</div>' +
      (state.view === 'list' ? '<div class="book-meta">' + esc(b.author || '') + (pct > 0 ? (b.author ? ' · ' : '') + '已读 ' + pct + '%' : '') + '</div>' : '') +
    '</div>';
  }

  function addCardHtml() {
    return '<div class="add-card">' +
      '<button class="add-half" data-add="local" title="导入本地 TXT / EPUB / MOBI 书籍">' +
        '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="4.5" width="17" height="11" rx="1.6"/><path d="M8.5 20h7M12 15.5V20"/></svg>' +
        '<span>添加本地书籍</span></button>' +
      '<button class="add-half" data-add="online" title="从网址导入 TXT 直链">' +
        '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 13a7 7 0 0 1 14 0"/><path d="M8.5 16a3.5 3.5 0 0 1 7 0"/><circle cx="12" cy="19" r="1.1" fill="currentColor" stroke="none"/><path d="M2.5 10a10 10 0 0 1 19 0"/></svg>' +
        '<span>添加在线书籍</span></button>' +
    '</div>';
  }

  function renderBooks() {
    var q = state.shelfQuery.trim().toLowerCase();
    var visible = state.books.filter(function (b) {
      if (state.category !== '全部' && b.category !== state.category) return false;
      if (!q) return true;
      return (String(b.title).toLowerCase().indexOf(q) !== -1) || (String(b.author || '').toLowerCase().indexOf(q) !== -1);
    });
    visible = sortedBooks(visible);

    els.bookGrid.className = 'grid' + (state.view === 'list' ? ' list-view' : '');
    var html = visible.map(cardHtml).join('');
    var showAdd = state.category === '全部' && !q;
    if (showAdd && state.books.length > 0) html += addCardHtml();
    els.bookGrid.innerHTML = html;

    if (state.books.length === 0) {
      els.emptyState.classList.remove('hidden');
      els.emptyTitle.textContent = '书架还是空的';
      els.emptySub.textContent = '点击「添加本地书籍」导入 TXT / EPUB / MOBI，或先导入示例书籍试试';
      els.emptyActions.classList.remove('hidden');
      els.bookGrid.innerHTML = '';
    } else if (visible.length === 0) {
      els.emptyState.classList.remove('hidden');
      els.emptyTitle.textContent = '没有找到匹配的书籍';
      els.emptySub.textContent = q ? '换个关键词试试，或清空搜索框' : '当前分类下还没有书籍';
      els.emptyActions.classList.add('hidden');
    } else {
      els.emptyState.classList.add('hidden');
    }
  }

  function updateToolbar() {
    var mv = !!state.settings.windowMove;
    els.moveToggleText.textContent = mv ? '关闭窗口移动' : '开启窗口移动';
    els.btnMoveToggle.title = mv
      ? '当前已开启窗口移动：阅读器可直接拖动，快速隐藏仍然有效。点击关闭（关闭后可用鼠标/滚轮翻页，并可拖拽边缘调整窗口大小）'
      : '当前已关闭窗口移动。点击开启后可直接拖动阅读器窗口';
    els.btnCloseReader.disabled = !state.readerOpen;
    els.btnEdit.textContent = state.editMode ? '完成' : '编辑';
    els.btnEdit.classList.toggle('active', state.editMode);
    var sortOpt = SORT_OPTIONS.filter(function (o) { return o.value === state.sort; })[0];
    els.sortLabel.textContent = sortOpt ? sortOpt.label : '最近阅读';
  }

  function renderAll() {
    renderCats();
    renderBooks();
    updateToolbar();
  }

  /* ------------------------------ 导入 / 删除 ------------------------------ */

  function handleImportResult(res) {
    if (!res || res.canceled) return;
    var added = res.added || [];
    var dups = res.duplicates || [];
    var errors = res.errors || [];
    if (added.length) {
      loadBooks();
      showToast('添加成功' + (added.length > 1 ? ' ' + added.length + ' 本' : '：《' + added[0].title + '》'), 'success');
    }
    if (dups.length) {
      showToast('已在书架中：《' + dups[0].title + '》', 'info');
    }
    if (errors.length) {
      var e = errors[0];
      showToast('导入失败：' + e.name + '（' + e.error + '）', 'error', 3400);
    }
  }

  function runMaybeAsync(fn, onResult, onError) {
    try {
      var r = fn();
      if (r && typeof r.then === 'function') r.then(onResult, onError);
      else onResult(r);
    } catch (e) { onError(e); }
  }

  function doImportLocal() {
    runMaybeAsync(function () { return svc.library.importFiles(); }, handleImportResult, function (e) {
      showToast('导入失败：' + (e && e.message ? e.message : e), 'error');
    });
  }

  function doImportSamples() {
    runMaybeAsync(function () { return svc.library.importSamples(); }, handleImportResult, function (e) {
      showToast('导入示例失败：' + (e && e.message ? e.message : e), 'error');
    });
  }

  function doRemoveBook(bookId) {
    var book = state.books.filter(function (b) { return b.id === bookId; })[0];
    if (!book) return;
    openConfirmModal({
      title: '删除书籍',
      message: '确定要从书架删除《' + book.title + '》吗？',
      sub: '只会删除书架记录与插件内的正文缓存，不会删除你的原始文件。',
      confirmText: '删除',
      danger: true,
      onConfirm: function () {
        svc.library.remove(bookId);
        closeModal();
        loadBooks();
        showToast('已删除《' + book.title + '》', 'success');
      }
    });
  }

  function doChangeSource(bookId) {
    runMaybeAsync(function () { return svc.library.changeSource(bookId); }, function (res) {
      if (!res || res.canceled) return;
      if (res.ok) {
        loadBooks();
        showToast('已更新书籍文件，阅读进度已重置', 'success');
      } else {
        showToast('修改失败：' + (res.error || '未知错误'), 'error', 3200);
      }
    }, function (e) {
      showToast('修改失败：' + (e && e.message ? e.message : e), 'error', 3200);
    });
  }

  function doSetCover(bookId) {
    runMaybeAsync(function () { return svc.library.setCover(bookId); }, function (res) {
      if (!res || res.canceled) return;
      if (res.ok) {
        loadBooks();
        showToast('封面已更新', 'success');
      } else {
        showToast('设置封面失败：' + (res.error || '未知错误'), 'error', 3200);
      }
    }, function (e) {
      showToast('设置封面失败：' + (e && e.message ? e.message : e), 'error', 3200);
    });
  }

  function openReader(bookId, opts) {
    opts = opts || {};
    state.readerOpen = true;
    state.readerBookId = bookId;
    updateToolbar();
    if (isMock) {
      // 浏览器预览：在页面内以悬浮卡片打开
      if (window.MoyuReader) window.MoyuReader.open(bookId, opts);
      return;
    }
    // uTools：打开独立的阅读器悬浮窗口（书库嵌在 uTools 主窗口里）
    if (window.MoyuReaderWindow) window.MoyuReaderWindow.open(bookId, opts);
  }

  function closeReaderView() {
    if (isMock) {
      if (window.MoyuReader) window.MoyuReader.close();
    } else if (window.MoyuReaderWindow) {
      window.MoyuReaderWindow.close();
    }
  }

  function readerCommand(payload) {
    if (isMock) {
      if (window.MoyuReader) window.MoyuReader.handleCommand(payload);
    } else if (window.MoyuReaderWindow) {
      window.MoyuReaderWindow.command(payload);
    }
  }

  function readerToggleShow() {
    if (!isMock && window.MoyuReaderWindow) window.MoyuReaderWindow.toggleShow();
  }

  /* ------------------------------ 书籍右键菜单 ------------------------------ */

  var MENU_ICONS = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.2h8A1.5 1.5 0 0 1 20.5 9.7v7.8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-10Z"/></svg>',
    tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5.5V11l8.5 8.5a1.5 1.5 0 0 0 2.1 0l4-4a1.5 1.5 0 0 0 0-2.1L10 5H5.5A1.5 1.5 0 0 0 4 6.5Z"/><circle cx="8" cy="9" r="1.2" fill="currentColor" stroke="none"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.4"/><path d="m4.5 17 5-4.5 3.5 3 3-2.5 3.5 3"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4.5 7h15M9.5 7V5h5v2M6.5 7l.8 12h9.4l.8-12M10 11v5M14 11v5"/></svg>'
  };

  function showBookMenu(x, y, bookId) {
    showMenuAt([
      { label: '搜索跳转', icon: MENU_ICONS.search, action: function () { openSearchModal(bookId); } },
      { label: '章节列表', icon: MENU_ICONS.list, action: function () { openChapters(bookId); } },
      { label: '修改本地路径', icon: MENU_ICONS.file, action: function () { doChangeSource(bookId); } },
      { sep: true },
      { label: '设置分类', icon: MENU_ICONS.tag, action: function () { openCategoryModal(bookId); } },
      { label: '设置封面', icon: MENU_ICONS.image, action: function () { doSetCover(bookId); } },
      { sep: true },
      { label: '删除书籍', icon: MENU_ICONS.trash, danger: true, action: function () { doRemoveBook(bookId); } }
    ], x, y);
  }

  /* ------------------------------ 模态框基础 ------------------------------ */

  function openModal(name, html, cls) {
    state.modal = name;
    els.modalBox.className = 'modal ' + (cls || '');
    els.modalBox.innerHTML = html;
    els.modalLayer.classList.remove('hidden');
  }

  function closeModal() {
    els.modalLayer.classList.add('hidden');
    els.modalBox.innerHTML = '';
    els.modalBox.className = 'modal';
    state.modal = null;
    state.settingsForm = null;
    state.chapters = null;
    state.search = null;
    state.captureCombo = null;
    state.confirmHandler = null;
    state.categoryBookId = null;
    hideTip();
  }

  els.modalLayer.addEventListener('mousedown', function (e) {
    if (e.target === els.modalLayer) closeModal();
  });

  /* ------------------------------ 设置弹窗 ------------------------------ */

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function field(label, ctrl, tip, extraClass) {
    return '<div class="field' + (extraClass ? ' ' + extraClass : '') + '">' +
      '<div class="field-label">' + esc(label) + (tip ? '<span class="tip" data-tip="' + esc(tip) + '">i</span>' : '') + '</div>' +
      '<div class="field-ctrl">' + ctrl + '</div>' +
    '</div>';
  }

  function switchHtml(name, checked) {
    return '<label class="switch"><input type="checkbox" data-field="' + name + '"' + (checked ? ' checked' : '') + '><span class="slider"></span></label>';
  }

  function selectHtml(name, options, value) {
    return '<select class="inp" data-field="' + name + '">' + options.map(function (o) {
      return '<option value="' + esc(o.value) + '"' + (o.value === value ? ' selected' : '') + '>' + esc(o.label) + '</option>';
    }).join('') + '</select>';
  }

  function numberHtml(name, value, min, max, step) {
    return '<input class="inp" type="number" data-field="' + name + '" value="' + esc(value) + '" min="' + min + '" max="' + max + '" step="' + (step || 1) + '">';
  }

  function colorHtml(name, value) {
    return '<div class="color-field"><input type="color" data-field="' + name + '" value="' + esc(value) + '"><span class="color-hex" data-hex="' + name + '">' + esc(String(value).toUpperCase()) + '</span>' +
      '<button type="button" class="pick-btn" data-pick="' + name + '" title="屏幕取色：到别的应用里取色">' +
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M18.5 3.5a2.1 2.1 0 0 1 3 3l-2.3 2.3 1 1-1.6 1.6-1-1L9 19l-4.5 1 1-4.5L14.1 6.9l-1-1L14.7 4.3l1 1 2.8-1.8Z"/><path d="m6.5 15.5 2 2"/></svg>' +
      '</button></div>';
  }

  function comboHtml(name, list) {
    var combo = (list && list[0]) || '';
    return '<div class="combo-wrap">' +
      '<input class="combo-input" type="text" readonly data-combo-field="' + name + '" data-combo="' + esc(combo) + '" value="' + esc(combo ? Keys.comboLabel(combo) : '') + '" placeholder="未设置">' +
      '<button class="combo-clear" data-clear-combo="' + name + '" title="清除">×</button>' +
    '</div>';
  }

  function appearanceFields(f) {
    var swatches = D.THEMES.map(function (t, i) {
      var active = t.bg.toLowerCase() === String(f.bgColor).toLowerCase() && t.fg.toLowerCase() === String(f.fgColor).toLowerCase();
      return '<button class="swatch' + (active ? ' active' : '') + '" data-theme="' + i + '" title="' + esc(t.name) + '" style="background:linear-gradient(135deg,' + t.bg + ' 0 50%,' + t.fg + ' 50% 100%)"></button>';
    }).join('');

    return '' +
      field('主题配色', '<div class="swatches">' + swatches + '</div>', '点击快速切换阅读器背景色与文字颜色', 'span-2') +
      field('背景颜色', colorHtml('bgColor', f.bgColor)) +
      field('背景透明度', '<input type="range" class="range" data-field="bgTransparency" min="0" max="1" step="0.05" value="' + esc(f.bgTransparency) + '"><span class="opacity-val" id="bgTransparencyVal">' + Math.round(f.bgTransparency * 100) + '%</span>', '0% 为完全不透明，100% 为背景完全透明（只剩文字）。只调整背景的透明程度，文字始终保持不透明；调高后可以透出后面的桌面或其它窗口内容，适合摸鱼时与背景融合。') +
      field('文字颜色', colorHtml('fgColor', f.fgColor)) +
      field('字体', selectHtml('fontFamily', D.FONT_OPTIONS, f.fontFamily)) +
      field('字号', numberHtml('fontSize', f.fontSize, 11, 42, 1) + '<span class="field-hint">px</span>') +
      field('行高', numberHtml('lineHeight', f.lineHeight, 1.2, 3.2, 0.05)) +
      field('段间距', numberHtml('paragraphSpacing', f.paragraphSpacing, 0, 60, 1) + '<span class="field-hint">px</span>', '段落之间的间距（px）。原文中的空行只作为段落分隔，不再单独占一行；由这里控制段落之间的留白，0 为段落紧贴（不额外留白）。') +
      field('每页字数', numberHtml('charsPerPage', f.charsPerPage, 0, 5000, 10) + '<span class="field-hint">0 = 自动</span>', '每页最多显示多少个字。填 0 表示按窗口大小自动分页；填正数则每页不超过该字数（可能留白）。') +
      field('窗口宽度', numberHtml('readerWidth', f.readerWidth, 260, 2400, 10) + '<span class="field-hint">px</span>', '阅读器窗口宽度。保存设置后会立即调整已打开的阅读器窗口大小。') +
      field('窗口高度', numberHtml('readerHeight', f.readerHeight, 180, 1600, 10) + '<span class="field-hint">px</span>', '阅读器窗口高度。保存设置后会立即调整已打开的阅读器窗口大小。') +
      field('显示进度百分比', switchHtml('showPercent', f.showPercent), '在阅读器右下角显示当前阅读进度百分比。') +
      field('显示章节名', switchHtml('showChapter', f.showChapter), '在阅读器左上角以浅色小字显示当前章节标题。') +
      field('实时预览', '<div class="pv-wrap"><div class="settings-preview" id="settingsPreview">' +
        '<div class="pv-chapter">第一章 外门弟子</div>' +
        '<div class="pv-text pv-p1">青云宗外门，晨钟刚响过三声，演武场上已经站满了人。</div>' +
        '<div class="pv-text pv-p2">摸鱼不是偷懒，是把每一分力气都用在刀刃上。</div>' +
      '</div></div>', '', 'span-2');
  }

  function functionFields(f) {
    return '' +
      field('上一页', comboHtml('prevKeys', f.prevKeys), '阅读器内部快捷键：点击输入框后直接按下想要的键（支持单键如 q、w，或组合键如 Command+ArrowLeft）。仅在阅读器窗口激活时生效。每个动作支持 1 个快捷键。') +
      field('下一页', comboHtml('nextKeys', f.nextKeys), '阅读器内部快捷键：点击输入框后直接按下想要的键。仅在阅读器窗口激活时生效。') +
      field('上一章', comboHtml('prevChapterKeys', f.prevChapterKeys), '阅读器内部快捷键：跳转到上一章开头。') +
      field('下一章', comboHtml('nextChapterKeys', f.nextChapterKeys), '阅读器内部快捷键：跳转到下一章开头。') +
      field('退出阅读', comboHtml('exitKeys', f.exitKeys), '在阅读器窗口中按下该快捷键会立即关闭阅读器窗口（ESC 始终可用）。点击输入框后直接按键录入；点右侧 × 可清除。') +
      field('窗口移动', switchHtml('windowMove', f.windowMove), '打开此选项后可直接按住阅读器窗口拖动位置，窗口四周留了 7px 边缘仍可拖拽调整大小。开启后鼠标翻页、滚轮翻页会失效（拖动层拦截点击）；快速隐藏已改为由主进程轮询鼠标位置触发，可与窗口移动同时使用。') +
      field('快速隐藏', selectHtml('quickHide', D.QUICK_HIDE_OPTIONS, f.quickHide), '鼠标移出阅读器窗口时的老板键行为。已与「窗口移动」兼容：开启窗口移动后由主进程轮询鼠标位置触发隐藏与恢复。') +
      field('移入延迟', numberHtml('hideDelay', f.hideDelay, 0, 5000, 50) + '<span class="field-hint">ms</span>', '鼠标移出后等待多少毫秒再隐藏，0 为立即隐藏。') +
      field('图标大小', numberHtml('iconSize', f.iconSize, 32, 128, 4) + '<span class="field-hint">px</span>', '「缩小为小图标」模式下小窗口的尺寸（32–128px），图标会随窗口等比缩放。') +
      field('自定义图标', '<div class="icon-set">' +
        '<img id="iconPreview" class="icon-preview" src="' + esc(f.customIcon || 'assets/logo.png') + '" alt="">' +
        '<input type="hidden" data-field="customIcon" value="' + esc(f.customIcon || '') + '">' +
        '<button type="button" class="btn outline btn-sm" data-action="icon-upload">上传图片</button>' +
        '<button type="button" class="btn outline btn-sm" data-action="icon-reset">恢复默认</button>' +
      '</div>', '上传自己的图片作为「缩小为小图标」时显示的图标（建议透明底 PNG；最大 8MB，会自动压缩到 128px 以内）。') +
      field('鼠标翻页', selectHtml('mousePage', D.MOUSE_PAGE_OPTIONS, f.mousePage), '鼠标左键/右键点击阅读器翻页。Windows 系统下需要关闭「窗口移动」选项才能生效。') +
      field('滚轮翻页', selectHtml('wheelPage', D.WHEEL_PAGE_OPTIONS, f.wheelPage), '在阅读器范围内滚动鼠标滚轮翻页。Windows 系统下需要关闭「窗口移动」选项才能生效。') +
      field('滚轮延迟', numberHtml('wheelDelay', f.wheelDelay, 80, 3000, 50) + '<span class="field-hint">ms</span>', '两次滚轮翻页之间的最小间隔，防止一次滚动连续翻好几页。') +
      field('自动翻页', numberHtml('autoPageSeconds', f.autoPageSeconds, 0, 600, 0.5) + '<span class="field-hint">秒（0 关闭）</span>', '每隔多少秒自动翻一页，0 为关闭。开启后可用全局关键字 toggle-auto-page 随时开始/停止自动翻页。');
  }

  function otherFields(f) {
    var isMock = svc.env && svc.env.isMock;
    var dataDir = (svc.env && svc.env.dataDir) || '';
    return '' +
      field('窗口置顶', switchHtml('alwaysOnTop', f.alwaysOnTop), '阅读器窗口是否始终显示在其他窗口之上。') +
      field('自动保存进度', switchHtml('saveProgress', f.saveProgress), '每次翻页后自动记录阅读位置，下次打开同一本书会从上次的位置继续阅读。') +
      field('数据目录', '<div class="data-path-row"><input class="inp" type="text" readonly value="' + esc(isMock ? '浏览器预览模式（localStorage / IndexedDB）' : dataDir) + '">' +
        (isMock ? '' : '<button class="btn outline" data-action="open-data-dir">打开</button>') + '</div>', '书架数据、正文缓存、封面与设置都保存在这个目录中。', 'span-2') +
      field('关于', '<div style="font-size:12.5px;color:#6b7684;line-height:1.7">摸鱼阅读 · 复刻版 v3.3.0 —— 根据公开教程与关键字约定复刻的练习作品，支持本地 TXT / EPUB / MOBI、分页阅读、老板键快速隐藏与全局关键字控制。</div>', '', 'span-2');
  }

  function renderSettingsModal() {
    var f = state.settingsForm;
    var tab = state.settingsTab;
    var tabs = [['appearance', '阅读器外观'], ['function', '阅读器功能'], ['other', '其他']];
    var body = tab === 'appearance' ? appearanceFields(f) : (tab === 'function' ? functionFields(f) : otherFields(f));
    var html = '' +
      '<div class="modal-head">' +
        '<div class="modal-head-title">插件设置</div>' +
        '<div class="modal-head-right"><button class="head-link" data-action="help-bosskey"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 1 1 3.7 2.3c-.8.4-1.2.9-1.2 1.7"/><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/></svg>如何设置老板键</button></div>' +
      '</div>' +
      '<div class="modal-body">' +
        '<div class="settings-tabs">' + tabs.map(function (t) {
          return '<button class="settings-tab' + (t[0] === tab ? ' active' : '') + '" data-settings-tab="' + t[0] + '">' + t[1] + '</button>';
        }).join('') + '</div>' +
        '<div class="settings-grid">' + body + '</div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<span class="foot-left">按 ESC 或点击遮罩可关闭，修改后需点击「保存」生效</span>' +
        '<button class="btn outline" data-action="settings-reset">恢复默认设置</button>' +
        '<button class="btn primary" data-action="settings-save">保存</button>' +
      '</div>';
    openModal('settings', html, 'modal-settings');
    updatePreviewDom();
  }

  function openSettings(tab) {
    state.settingsForm = clone(state.settings);
    state.settingsTab = tab || 'appearance';
    renderSettingsModal();
  }

  function readSettingsForm() {
    var f = state.settingsForm || clone(state.settings);
    $$('[data-field]', els.modalBox).forEach(function (el) {
      var k = el.dataset.field;
      if (el.type === 'checkbox') f[k] = el.checked;
      else if (el.type === 'number' || el.type === 'range') {
        var n = Number(el.value);
        f[k] = isFinite(n) && el.value !== '' ? n : D.DEFAULT_SETTINGS[k];
      } else {
        f[k] = el.value;
      }
    });
    $$('[data-combo-field]', els.modalBox).forEach(function (el) {
      var k = el.dataset.comboField;
      var v = el.dataset.combo || '';
      f[k] = v ? [v] : [];
    });
    state.settingsForm = f;
    return f;
  }

  function updatePreviewDom() {
    var pv = $('#settingsPreview', els.modalBox);
    if (!pv) return;
    var f = readSettingsForm();
    pv.style.background = D.hexToRgba ? D.hexToRgba(f.bgColor, 1 - (Number(f.bgTransparency) || 0)) : f.bgColor;
    pv.style.color = f.fgColor;
    var opVal = $('#bgTransparencyVal', els.modalBox);
    if (opVal) opVal.textContent = Math.round((Number(f.bgTransparency) || 0) * 100) + '%';
    pv.style.fontFamily = D.FONT_STACKS[f.fontFamily] || D.FONT_STACKS.system;
    pv.style.fontSize = (Number(f.fontSize) || 17) + 'px';
    pv.style.lineHeight = Number(f.lineHeight) || 1.9;
    var p2 = pv.querySelector('.pv-p2');
    if (p2) p2.style.marginTop = (Number(f.paragraphSpacing) || 0) + 'px';
    $$('.color-hex', els.modalBox).forEach(function (s) {
      var v = f[s.dataset.hex];
      if (v) s.textContent = String(v).toUpperCase();
    });
    $$('.swatch', els.modalBox).forEach(function (sw, i) {
      var t = D.THEMES[i];
      var active = t.bg.toLowerCase() === String(f.bgColor).toLowerCase() && t.fg.toLowerCase() === String(f.fgColor).toLowerCase();
      sw.classList.toggle('active', active);
    });
  }

  function startCapture(inp) {
    state.captureCombo = inp;
    state.captureOld = inp.dataset.combo || '';
    state.captureGot = false;
    inp.classList.add('capturing');
    inp.value = '';
    inp.placeholder = '请按下快捷键…';
    inp.focus();
  }

  function endCapture(cancel) {
    var inp = state.captureCombo;
    if (!inp) return;
    state.captureCombo = null;
    inp.classList.remove('capturing');
    if (cancel || !state.captureGot) inp.dataset.combo = state.captureOld;
    var v = inp.dataset.combo || '';
    inp.value = v ? Keys.comboLabel(v) : '';
    inp.placeholder = '未设置';
    inp.blur();
  }

  function saveSettings() {
    var f = readSettingsForm();
    var saved;
    try {
      saved = svc.settings.save(f);
    } catch (e) {
      showToast('保存失败：' + (e && e.message ? e.message : e), 'error');
      return;
    }
    closeModal();
    applySettingsLocally(saved || f);
    showToast('设置已保存', 'success');
  }

  /* ------------------------------ 自定义小图标 ------------------------------ */

  function setCustomIconInForm(dataUrl) {
    var hidden = els.modalBox.querySelector('input[data-field="customIcon"]');
    if (hidden) hidden.value = dataUrl || '';
    var preview = els.modalBox.querySelector('#iconPreview');
    if (preview) preview.src = dataUrl || 'assets/logo.png';
    readSettingsForm();
  }

  /** 把任意图片压缩成 ≤128px 的 PNG dataURL（透明底保留） */
  function compressIcon(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var max = 128;
          var scale = Math.min(1, max / Math.max(img.width, img.height));
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL('image/png'));
        } catch (e) { resolve(dataUrl); }
      };
      img.onerror = function () { resolve(''); };
      img.src = dataUrl;
    });
  }

  function uploadCustomIcon() {
    if (!svc.icon || typeof svc.icon.pick !== 'function') {
      showToast('当前环境不支持上传图标', 'info');
      return;
    }
    var r;
    try { r = svc.icon.pick(); } catch (e) { showToast('选择图片失败：' + (e && e.message ? e.message : e), 'error'); return; }
    Promise.resolve(r).then(function (res) {
      if (!res || res.canceled) return;
      if (!res.ok || !res.dataUrl) { showToast('读取图片失败：' + ((res && res.error) || '未知错误'), 'error', 2600); return; }
      return compressIcon(res.dataUrl).then(function (small) {
        if (!small || small.indexOf('data:image/') !== 0) { showToast('图片无法处理，请换一张试试', 'error'); return; }
        setCustomIconInForm(small);
        showToast('图标已更新，点击「保存」后生效', 'success', 1600);
      });
    }).catch(function (e) {
      showToast('上传图标失败：' + (e && e.message ? e.message : e), 'error', 2400);
    });
  }

  function resetCustomIcon() {
    setCustomIconInForm('');
    showToast('已恢复默认图标，点击「保存」后生效', 'info', 1600);
  }

  /* ------------------------------ 屏幕取色（取色器） ------------------------------ */

  function applyPickedColor(name, hex) {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex || '')) return;
    var input = els.modalBox.querySelector('input[data-field="' + name + '"]');
    if (!input) return;
    input.value = hex.toLowerCase();
    var hexEl = els.modalBox.querySelector('.color-hex[data-hex="' + name + '"]');
    if (hexEl) hexEl.textContent = hex.toUpperCase();
    // 同步到表单数据与实时预览
    readSettingsForm();
    updatePreviewDom();
    showToast('已取色：' + hex.toUpperCase(), 'success', 1200);
  }

  /** 对截屏 dataURL 取中心区域平均色（utools.screenCapture 兜底路径） */
  function sampleColorFromDataUrl(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var sw = Math.max(1, Math.min(9, img.width));
          var sh = Math.max(1, Math.min(9, img.height));
          var sx = Math.max(0, Math.floor((img.width - sw) / 2));
          var sy = Math.max(0, Math.floor((img.height - sh) / 2));
          var cv = document.createElement('canvas');
          cv.width = sw;
          cv.height = sh;
          var ctx = cv.getContext('2d');
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
          var d = ctx.getImageData(0, 0, sw, sh).data;
          var r = 0, g = 0, b = 0, n = sw * sh;
          for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
          r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
          var hex = '#' + [r, g, b].map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
          resolve(hex);
        } catch (e) { resolve(null); }
      };
      img.onerror = function () { resolve(null); };
      img.src = dataUrl;
    });
  }

  function pickScreenColor(name) {
    // 1) EyeDropper API：系统级取色器，可在任意应用上点选取色（Chromium 99+ / Electron 支持）
    if (typeof window.EyeDropper === 'function') {
      try {
        var ed = new window.EyeDropper();
        ed.open().then(function (res) {
          if (res && res.sRGBHex) applyPickedColor(name, res.sRGBHex);
        }).catch(function () { /* 用户按 ESC 取消 */ });
        return;
      } catch (e) { /* 走兜底 */ }
    }
    // 2) uTools 截屏框选取色（取所选区域中心颜色）
    if (svc.colorPicker && typeof svc.colorPicker.capture === 'function') {
      showToast('请拖拽框选要取色的区域（取选区中心颜色）', 'info', 1800);
      Promise.resolve(svc.colorPicker.capture()).then(function (dataUrl) {
        if (!dataUrl) return null;
        return sampleColorFromDataUrl(dataUrl);
      }).then(function (hex) {
        if (hex) applyPickedColor(name, hex);
        else showToast('未取到颜色（可能已取消）', 'info', 1400);
      }).catch(function () { showToast('取色失败', 'error', 1400); });
      return;
    }
    showToast('当前环境不支持屏幕取色', 'info');
  }

  /* ------------------------------ 章节列表弹窗 ------------------------------ */

  function openChapters(bookId) {
    var book = state.books.filter(function (b) { return b.id === bookId; })[0];
    if (!book) return;
    var list = [];
    try { list = svc.library.chapters(bookId) || []; } catch (e) { list = []; }
    state.chapters = { bookId: bookId, bookTitle: book.title, list: list, page: 0, pageSize: 100, query: '', searchOpen: false, current: (book.progress && book.progress.chapterIndex) || 0 };
    var html = '' +
      '<div class="modal-head">' +
        '<div class="modal-head-left"><span>' + esc(book.title) + '</span><span class="chapter-count">共 ' + list.length + ' 章</span></div>' +
        '<div class="modal-head-right"><button class="head-link" data-action="chapter-search-toggle" title="搜索章节"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></button></div>' +
      '</div>' +
      '<div class="chapter-search hidden" id="chapterSearchRow"><input class="inp" id="chapterSearchInput" placeholder="输入章节名关键字筛选..." autocomplete="off"></div>' +
      '<div class="chapter-body" id="chapterBody"></div>' +
      '<div class="chapter-foot" id="chapterFoot"></div>';
    openModal('chapters', html, 'modal-chapter');
    renderChapterList();
  }

  function pageNumbers(total, current) {
    // 返回页码数组（1 起始），'...' 表示省略
    if (total <= 7) {
      var all = [];
      for (var i = 1; i <= total; i++) all.push(i);
      return all;
    }
    var set = { 1: 1, 2: 1, [total]: 1, [total - 1]: 1 };
    for (var k = current - 1; k <= current + 1; k++) if (k >= 1 && k <= total) set[k] = 1;
    var nums = Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
    var out = [];
    nums.forEach(function (n, idx) {
      if (idx > 0 && n - nums[idx - 1] > 1) out.push('...');
      out.push(n);
    });
    return out;
  }

  function renderChapterList() {
    var c = state.chapters;
    if (!c) return;
    var q = c.query.trim().toLowerCase();
    var filtered = [];
    c.list.forEach(function (ch, i) {
      if (!q || String(ch.title).toLowerCase().indexOf(q) !== -1) filtered.push({ ch: ch, i: i });
    });
    var totalPages = Math.max(1, Math.ceil(filtered.length / c.pageSize));
    if (c.page > totalPages - 1) c.page = totalPages - 1;
    if (c.page < 0) c.page = 0;
    var slice = filtered.slice(c.page * c.pageSize, (c.page + 1) * c.pageSize);

    var body = $('#chapterBody');
    var foot = $('#chapterFoot');
    if (!body || !foot) return;
    if (!slice.length) {
      body.innerHTML = '<div class="chapter-empty">' + (q ? '没有找到匹配的章节' : '这本书没有解析到章节') + '</div>';
    } else {
      body.innerHTML = slice.map(function (item) {
        var active = item.i === c.current;
        return '<div class="chapter-row' + (active ? ' active' : '') + '" data-chapter-index="' + item.i + '">' +
          '<span class="chapter-num">' + (item.i + 1) + '</span>' +
          '<span class="chapter-title">' + esc(item.ch.title) + '</span>' +
        '</div>';
      }).join('');
    }

    var nums = pageNumbers(totalPages, c.page + 1);
    var pg = '<button class="pg-btn" data-pg="prev"' + (c.page === 0 ? ' disabled' : '') + ' title="上一页">‹</button>';
    nums.forEach(function (n) {
      if (n === '...') pg += '<span class="pg-dots">…</span>';
      else pg += '<button class="pg-btn' + (n === c.page + 1 ? ' active' : '') + '" data-pg="' + n + '">' + n + '</button>';
    });
    pg += '<button class="pg-btn" data-pg="next"' + (c.page >= totalPages - 1 ? ' disabled' : '') + ' title="下一页">›</button>';
    pg += '<span class="chapter-jump">跳转 <input id="chapterJumpInput" type="number" min="1" max="' + totalPages + '" value="' + (c.page + 1) + '"> / ' + totalPages + '</span>';
    foot.innerHTML = pg;
  }

  function openChapterAt(index) {
    var c = state.chapters;
    if (!c) return;
    var ch = c.list[index];
    if (!ch) return;
    var bookId = c.bookId;
    closeModal();
    openReader(bookId, { offset: ch.start });
  }

  /* ------------------------------ 搜索跳转弹窗 ------------------------------ */

  function highlightSnippet(hit) {
    return esc(hit.before) + '<mark>' + esc(hit.match) + '</mark>' + esc(hit.after);
  }

  function openSearchModal(bookId) {
    var book = state.books.filter(function (b) { return b.id === bookId; })[0];
    if (!book) return;
    state.search = { bookId: bookId, keyword: '', hits: [], searched: false, timer: null };
    var html = '' +
      '<div class="modal-head">' +
        '<div class="modal-head-title">搜索跳转</div>' +
        '<div class="modal-head-right"><span style="opacity:.85;font-size:12px">' + esc(book.title) + '</span></div>' +
      '</div>' +
      '<div class="search-modal-body">' +
        '<div class="search-input-row"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>' +
          '<input id="searchJumpInput" placeholder="输入文章内容关键字，自动搜索全文" autocomplete="off" spellcheck="false"></div>' +
        '<div class="search-hint" id="searchHint">输入关键字后自动搜索，点击结果即可从对应位置开始阅读</div>' +
        '<div class="search-results" id="searchResults"></div>' +
      '</div>';
    openModal('search', html, 'modal-md');
    var input = $('#searchJumpInput');
    if (input) setTimeout(function () { input.focus(); }, 30);
  }

  function doSearchJump() {
    var s = state.search;
    if (!s) return;
    var input = $('#searchJumpInput');
    var kw = input ? input.value.trim() : '';
    s.keyword = kw;
    var hint = $('#searchHint');
    var box = $('#searchResults');
    if (!box) return;
    if (!kw) {
      s.hits = [];
      s.searched = false;
      if (hint) hint.textContent = '输入关键字后自动搜索，点击结果即可从对应位置开始阅读';
      box.innerHTML = '';
      return;
    }
    var hits = [];
    try { hits = svc.library.search(s.bookId, kw) || []; } catch (e) { hits = []; }
    s.hits = hits;
    s.searched = true;
    if (hint) {
      hint.textContent = hits.length
        ? '找到 ' + hits.length + ' 处匹配' + (hits.length >= 200 ? '（最多显示 200 处，可换更精确的关键字）' : '') + '，点击结果跳转阅读'
        : '没有找到包含「' + kw + '」的内容';
    }
    if (!hits.length) {
      box.innerHTML = '<div class="res-empty">换个关键字试试吧</div>';
      return;
    }
    box.innerHTML = hits.map(function (h, i) {
      return '<div class="search-result" data-hit="' + i + '">' +
        '<div class="res-chapter"><span>' + esc(h.chapterTitle) + '</span><span class="res-pct">' + (h.percent * 100).toFixed(1) + '%</span></div>' +
        '<div class="res-text">' + highlightSnippet(h) + '</div>' +
      '</div>';
    }).join('');
  }

  /* ------------------------------ 分类 / 确认 / 网址导入 ------------------------------ */

  function openCategoryModal(bookId) {
    var book = state.books.filter(function (b) { return b.id === bookId; })[0];
    if (!book) return;
    state.categoryBookId = bookId;
    var cats = categories().filter(function (c) { return c !== '全部'; });
    var html = '' +
      '<div class="modal-head"><div class="modal-head-title">设置分类</div></div>' +
      '<div class="prompt-body">' +
        '<div class="prompt-label">为《' + esc(book.title) + '》设置分类。可输入新分类名，或留空表示不分类。</div>' +
        '<input class="inp" id="categoryInput" type="text" maxlength="20" list="categoryList" placeholder="例如：修仙、历史、技术..." value="' + esc(book.category || '') + '">' +
        '<datalist id="categoryList">' + cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn outline" data-action="close">取消</button><button class="btn primary" data-action="category-save">确定</button></div>';
    openModal('category', html, 'modal-sm');
    var input = $('#categoryInput');
    if (input) setTimeout(function () { input.focus(); input.select(); }, 30);
  }

  function openConfirmModal(opts) {
    var html = '' +
      '<div class="modal-head"><div class="modal-head-title">' + esc(opts.title || '确认') + '</div></div>' +
      '<div class="prompt-body">' +
        '<div class="prompt-label">' + esc(opts.message || '') + '</div>' +
        (opts.sub ? '<div style="font-size:12.5px;color:#8a94a3;line-height:1.7">' + esc(opts.sub) + '</div>' : '') +
      '</div>' +
      '<div class="modal-foot"><button class="btn outline" data-action="close">取消</button>' +
      '<button class="btn ' + (opts.danger ? 'danger' : 'primary') + '" data-action="confirm-ok">' + esc(opts.confirmText || '确定') + '</button></div>';
    state.confirmHandler = opts.onConfirm;
    openModal('confirm', html, 'modal-sm');
  }

  function openUrlModal() {
    var html = '' +
      '<div class="modal-head"><div class="modal-head-title">添加在线书籍</div></div>' +
      '<div class="prompt-body">' +
        '<div class="prompt-label">输入 TXT 文件的直链地址（http / https）。<br><span style="color:#8a94a3;font-size:12.5px">说明：在线书源是原版的付费功能，复刻版只实现了「TXT 直链下载导入」，EPUB / MOBI 请下载到本地后导入。</span></div>' +
        '<input class="inp" id="urlInput" type="url" placeholder="https://example.com/book.txt" autocomplete="off">' +
        '<div class="prompt-error" id="urlError"></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn outline" data-action="close">取消</button><button class="btn primary" data-action="url-import">导入</button></div>';
    openModal('url', html, 'modal-sm');
    var input = $('#urlInput');
    if (input) setTimeout(function () { input.focus(); }, 30);
  }

  function doUrlImport() {
    var input = $('#urlInput');
    var errEl = $('#urlError');
    var btn = $('[data-action="url-import"]', els.modalBox);
    var url = input ? input.value.trim() : '';
    if (!/^https?:\/\/\S+$/i.test(url)) {
      if (errEl) errEl.textContent = '请输入以 http:// 或 https:// 开头的有效链接';
      return;
    }
    if (errEl) errEl.textContent = '';
    if (btn) { btn.disabled = true; btn.textContent = '导入中…'; }
    Promise.resolve(svc.library.importFromUrl(url)).then(function (res) {
      if (res && res.ok && res.book) {
        closeModal();
        loadBooks();
        showToast('添加成功：《' + res.book.title + '》', 'success');
      } else {
        if (errEl) errEl.textContent = (res && res.error) || '导入失败';
        if (btn) { btn.disabled = false; btn.textContent = '导入'; }
      }
    }).catch(function (e) {
      if (errEl) errEl.textContent = (e && e.message) || '导入失败';
      if (btn) { btn.disabled = false; btn.textContent = '导入'; }
    });
  }

  /* ------------------------------ 使用说明 ------------------------------ */

  function helpHtml() {
    var isMock = svc.env && svc.env.isMock;
    return '' +
      (isMock ? '<div class="note">当前是浏览器预览模式：只支持导入 TXT。书架直接显示在页面里（对应 uTools 中嵌在主窗口内的书架）；点击封面后阅读器以悬浮卡片形式叠在页面上（模拟 uTools 中的独立悬浮阅读窗口），可拖边缘缩放、缩成小图标或透明隐藏。完整的系统窗口行为与全局关键字请在 uTools 中加载插件体验。</div>' : '') +
      '<h3>一、添加本地书籍</h3>' +
      '<p>支持 <code>txt</code>、<code>epub</code>、<code>mobi</code>（无 DRM）三种格式。点击书架右上角「添加书籍」或卡片区的「添加本地书籍」；也可以在 uTools 搜索框里直接拖入 / 选中书籍文件，匹配「添加书籍」指令导入。TXT 会自动识别 UTF-8 / GBK / UTF-16 编码。</p>' +
      '<h3>二、开始阅读与跳转</h3>' +
      '<ul>' +
        '<li>触发关键词后，<b>书架直接嵌在 uTools 主窗口里</b>（不另开书架窗口）；左键点击书籍封面，才会打开<b>独立的悬浮阅读器窗口</b>，再次打开同一本书会从上次进度继续。</li>' +
        '<li>在阅读器窗口里按 <code>ESC</code>、或使用全局关键字 <code>close-fish-book</code>，即可关闭阅读器窗口；回到 uTools 窗口（或再次触发关键词）继续选书。</li>' +
        '<li>书架支持网格 / 列表两种视图，右下角第一个按钮切换，选择会被记住（下次打开仍保持）。</li>' +
        '<li>在封面上点<b>右键</b>打开菜单：<b>搜索跳转</b>（全文关键字定位）、<b>章节列表</b>（分页 + 搜索章节）、<b>修改本地路径</b>、<b>设置分类</b>、<b>设置封面</b>、<b>删除书籍</b>。</li>' +
        '<li>阅读器按页展示：先看右下角百分比，再翻页。窗口很小？可以调大窗口或调小字号。</li>' +
      '</ul>' +
      '<h3>三、翻页方式</h3>' +
      '<ol>' +
        '<li><b>快捷键翻页</b>：在「设置 → 阅读器功能」里给上一页 / 下一页 / 上一章 / 下一章各绑定一个按键（如 <code>q</code>、<code>w</code> 或 <code>Command+ArrowLeft</code>）。这些是阅读器窗口内部快捷键，阅读器窗口激活时生效。</li>' +
        '<li><b>鼠标翻页</b>：默认左键下一页、右键上一页；可在设置里关闭或反过来。开启「窗口移动」时会失效（拖动层拦截点击），需要翻页时请关闭窗口移动。</li>' +
        '<li><b>滚轮翻页</b>：默认上滚上一页、下滚下一页；可调滚轮延迟。开启「窗口移动」时会失效，需要时请关闭窗口移动。</li>' +
        '<li><b>自动翻页</b>：在设置里填自动翻页间隔（秒），再用全局关键字 <code>toggle-auto-page</code> 开始 / 停止。</li>' +
        '<li><b>退出阅读</b>：在「设置 → 阅读器功能 → 退出阅读」里可录入一个快捷键，阅读器窗口激活时按下立即关闭阅读窗口（<code>ESC</code> 始终可用）。</li>' +
      '</ol>' +
      '<h3>四、老板键与全局快捷键关键字</h3>' +
      '<p>在 uTools「设置 → 快捷方式」中新增全局快捷键，目标填写下面的关键字（或在「已安装插件 → 摸鱼阅读·复刻版」中点击对应指令 →「设置全局快捷键」）：</p>' +
      '<table><tr><th>关键字</th><th>含义</th></tr>' +
      '<tr><td><code>secret-reader-prev-page</code></td><td>阅读器翻页 - 上一页</td></tr>' +
      '<tr><td><code>secret-reader-next-page</code></td><td>阅读器翻页 - 下一页</td></tr>' +
      '<tr><td><code>secret-reader-prev-chapter</code></td><td>切换章节 - 上一章</td></tr>' +
      '<tr><td><code>secret-reader-next-chapter</code></td><td>切换章节 - 下一章</td></tr>' +
      '<tr><td><code>close-fish-book</code></td><td>关闭阅读器窗口</td></tr>' +
      '<tr><td><code>toggle-show-fish-book</code></td><td>隐藏 / 显示阅读器窗口</td></tr>' +
      '<tr><td><code>toggle-auto-page</code></td><td>开始 / 停止自动翻页</td></tr>' +
      '<tr><td><code>toggle-window-move</code></td><td>切换「窗口移动」开关状态</td></tr>' +
      '</table>' +
      '<div class="note">全局快捷键由 uTools 触发：会先弹出 uTools 输入框并自动执行对应关键字，因此可能会看到主输入框闪一下，这是 uTools 的机制，插件无法避免。</div>' +
      '<h3>五、快速隐藏（老板键）与背景透明</h3>' +
      '<p>在「设置 → 阅读器功能 → 快速隐藏」中选择鼠标移出窗口时的行为：完全隐藏（移回显示）、只保留右下角百分比、缩小为小图标（移回或双击图标显示）、完全隐藏后双击窗口区域显示等。选择「双击…恢复」的模式时，把鼠标移到小图标 / 原窗口区域双击即可恢复。</p>' +
      '<p>快速隐藏作用于<b>阅读器悬浮窗口</b>：由阅读器窗口 preload 每 80ms 轮询鼠标位置触发（窗口设置了 backgroundThrottling:false，不会被后台节流），缩小/恢复<b>没有动画、立即生效</b>。开启「窗口移动」时快速隐藏依然有效；鼠标翻页 / 滚轮翻页会被拖动层拦截，需要翻页时请关闭窗口移动。</p>' +
      '<p>「缩小为小图标」模式可在「设置 → 阅读器功能」里调整「图标大小」（32–128px）并「上传图片」换成自己的图标（可随时点「恢复默认」换回小鱼图标）。</p>' +
      '<p>窗口是透明窗口：在「设置 → 阅读器外观 → 背景透明度」可把背景调到 0%–100%（0% 完全不透明，100% 背景完全透明只剩文字），只有背景变透明、文字始终保持不透明，越透明越能透出后面的桌面或其它窗口。</p>' +
      '<p>段落排版：在「设置 → 阅读器外观」可调整「字号 / 行高 / 段间距」。原文中的空行只作为段落分隔（不再单独占一行），段落之间的留白由「段间距」控制，0 为段落紧贴；颜色右侧的取色按钮可用系统取色器从其它应用取色。</p>' +
      '<h3>六、调整阅读器窗口大小</h3>' +
      '<p>把鼠标移到阅读器窗口<b>四周或四个角</b>（8 个方向把手）按住拖动即可调整大小，开启「窗口移动」时同样可用（中间区域用于拖动窗口）；也可以在「设置 → 阅读器外观」中填写窗口宽度、高度。调整后约 10 秒自动保存窗口位置与尺寸。</p>' +
      '<h3>七、弹窗关闭方式</h3>' +
      '<p>所有弹窗都没有右上角关闭按钮：按 <code>ESC</code> 键，或点击弹窗外的黑色遮罩即可关闭。</p>';
  }

  function openHelp() {
    var html = '' +
      '<div class="modal-head"><div class="modal-head-title">使用说明</div></div>' +
      '<div class="modal-body help-body">' + helpHtml() + '</div>' +
      '<div class="modal-foot"><button class="btn primary" data-action="close">我知道了</button></div>';
    openModal('help', html, 'modal-help');
  }

  /* ------------------------------ 顶部菜单 ------------------------------ */

  function showMainMenu() {
    var rect = els.btnMenu.getBoundingClientRect();
    showMenuAt([
      { label: '导入本地书籍', icon: MENU_ICONS.file, action: doImportLocal },
      { label: '从网址导入 TXT', icon: MENU_ICONS.search, action: openUrlModal },
      { label: '导入示例书籍', icon: MENU_ICONS.list, action: doImportSamples },
      { sep: true },
      { label: '阅读器设置', icon: MENU_ICONS.tag, action: function () { openSettings('appearance'); } },
      { label: '使用说明', icon: MENU_ICONS.image, action: openHelp },
      { sep: true },
      { label: '打开数据目录', icon: MENU_ICONS.file, action: function () {
          if (svc.app.openDataDir) svc.app.openDataDir();
        } }
    ], rect.right - 190, rect.bottom + 4);
  }

  function showSortMenu() {
    var rect = els.btnSort.getBoundingClientRect();
    showMenuAt(SORT_OPTIONS.map(function (o) {
      return {
        label: o.label,
        checked: o.value === state.sort,
        action: function () {
          state.sort = o.value;
          renderBooks();
          updateToolbar();
        }
      };
    }), rect.left, rect.bottom + 4);
  }

  /* ------------------------------ 事件绑定 ------------------------------ */

  els.btnWinClose.addEventListener('click', function () { svc.app.close(); });
  els.btnWinMin.addEventListener('click', function () { svc.app.minimize(); });
  els.btnMenu.addEventListener('click', function (e) { e.stopPropagation(); showMainMenu(); });
  els.btnSort.addEventListener('click', function (e) { e.stopPropagation(); showSortMenu(); });

  els.btnImport.addEventListener('click', doImportLocal);
  els.btnEmptyImport.addEventListener('click', doImportLocal);
  els.btnEmptyDemo.addEventListener('click', doImportSamples);
  els.btnSettings.addEventListener('click', function () { openSettings('appearance'); });
  els.fabTheme.addEventListener('click', function () { openSettings('appearance'); });
  els.fabHelp.addEventListener('click', openHelp);
  els.fabView.addEventListener('click', function () {
    state.view = state.view === 'grid' ? 'list' : 'grid';
    renderBooks();
    // 记住网格/列表视图选择（下次打开插件仍保持）
    try {
      var savedView = svc.settings.save({ shelfView: state.view });
      if (savedView) applySettingsLocally(savedView);
    } catch (e) { /* ignore */ }
    showToast(state.view === 'list' ? '已切换为列表视图（已记住）' : '已切换为网格视图（已记住）', 'info', 1400);
  });
  els.btnEdit.addEventListener('click', function () {
    state.editMode = !state.editMode;
    renderBooks();
    updateToolbar();
  });
  els.btnMoveToggle.addEventListener('click', function () {
    var next = !state.settings.windowMove;
    applySettingsLocally(svc.settings.save({ windowMove: next }));
    showToast(next ? '窗口移动已开启：阅读时可直接拖动窗口（四周 7px 边缘仍可缩放）' : '窗口移动已关闭：鼠标/滚轮翻页已恢复', 'info', 2200);
  });
  els.btnCloseReader.addEventListener('click', function () {
    closeReaderView();
  });

  els.searchInput.addEventListener('input', function () {
    state.shelfQuery = els.searchInput.value;
    els.searchClear.classList.toggle('hidden', !state.shelfQuery);
    renderBooks();
  });
  els.searchClear.addEventListener('click', function () {
    els.searchInput.value = '';
    state.shelfQuery = '';
    els.searchClear.classList.add('hidden');
    renderBooks();
    els.searchInput.focus();
  });

  els.cats.addEventListener('click', function (e) {
    var tab = e.target.closest('.cat-tab');
    if (!tab) return;
    state.category = tab.dataset.cat;
    renderCats();
    renderBooks();
  });

  els.bookGrid.addEventListener('click', function (e) {
    var add = e.target.closest('.add-half');
    if (add) {
      if (add.dataset.add === 'local') doImportLocal();
      else openUrlModal();
      return;
    }
    var del = e.target.closest('.del-btn');
    if (del) {
      e.stopPropagation();
      doRemoveBook(del.dataset.del);
      return;
    }
    var card = e.target.closest('.book-card');
    if (!card) return;
    if (state.editMode) return;
    openReader(card.dataset.id);
  });

  els.bookGrid.addEventListener('contextmenu', function (e) {
    var card = e.target.closest('.book-card');
    if (!card) return;
    e.preventDefault();
    hideCtxMenu();
    showBookMenu(e.clientX, e.clientY, card.dataset.id);
  });

  // 点击空白处收起菜单
  document.addEventListener('mousedown', function (e) {
    if (e.target.closest && e.target.closest('#ctxMenu')) return;
    hideCtxMenu();
    if (state.captureCombo && e.target !== state.captureCombo) endCapture(false);
  }, true);

  window.addEventListener('blur', function () { hideCtxMenu(); });
  window.addEventListener('resize', function () { hideCtxMenu(); hideTip(); });

  /* ---------- 弹窗内事件委托 ---------- */

  els.modalBox.addEventListener('click', function (e) {
    var pickEl = e.target.closest('[data-pick]');
    if (pickEl) {
      e.preventDefault();
      e.stopPropagation();
      pickScreenColor(pickEl.getAttribute('data-pick'));
      return;
    }
    var actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      var action = actionEl.dataset.action;
      if (action === 'close') { closeModal(); return; }
      if (action === 'help-bosskey') { openHelp(); return; }
      if (action === 'settings-reset') {
        state.settingsForm = clone(D.DEFAULT_SETTINGS);
        renderSettingsModal();
        showToast('已恢复默认值，点击「保存」后生效', 'info');
        return;
      }
      if (action === 'settings-save') { saveSettings(); return; }
      if (action === 'icon-upload') { uploadCustomIcon(); return; }
      if (action === 'icon-reset') { resetCustomIcon(); return; }
      if (action === 'open-data-dir') { if (svc.app.openDataDir) svc.app.openDataDir(); return; }
      if (action === 'chapter-search-toggle') {
        if (!state.chapters) return;
        state.chapters.searchOpen = !state.chapters.searchOpen;
        var row = $('#chapterSearchRow');
        if (row) row.classList.toggle('hidden', !state.chapters.searchOpen);
        if (state.chapters.searchOpen) { var si = $('#chapterSearchInput'); if (si) si.focus(); }
        else { state.chapters.query = ''; state.chapters.page = 0; renderChapterList(); }
        return;
      }
      if (action === 'category-save') {
        var input = $('#categoryInput');
        var cat = input ? input.value.trim() : '';
        var modalBookId = state.categoryBookId;
        if (modalBookId) {
          svc.library.update(modalBookId, { category: cat });
          closeModal();
          loadBooks();
          showToast(cat ? '已设置分类：' + cat : '已取消分类', 'success');
        }
        return;
      }
      if (action === 'confirm-ok') {
        var fn = state.confirmHandler;
        if (fn) fn();
        return;
      }
      if (action === 'url-import') { doUrlImport(); return; }
      return;
    }

    var stab = e.target.closest('[data-settings-tab]');
    if (stab) {
      readSettingsForm();
      state.settingsTab = stab.dataset.settingsTab;
      renderSettingsModal();
      return;
    }
    var sw = e.target.closest('.swatch');
    if (sw) {
      var f = readSettingsForm();
      var theme = D.THEMES[Number(sw.dataset.theme)];
      if (theme) {
        f.bgColor = theme.bg;
        f.fgColor = theme.fg;
        state.settingsForm = f;
        renderSettingsModal();
      }
      return;
    }
    var clearBtn = e.target.closest('[data-clear-combo]');
    if (clearBtn) {
      var wrap = clearBtn.closest('.combo-wrap');
      var inp = wrap ? wrap.querySelector('.combo-input') : null;
      if (inp) {
        inp.dataset.combo = '';
        inp.value = '';
        inp.placeholder = '未设置';
      }
      e.stopPropagation();
      return;
    }
    var comboInp = e.target.closest('.combo-input');
    if (comboInp) {
      e.preventDefault();
      startCapture(comboInp);
      return;
    }
    var chapterRow = e.target.closest('[data-chapter-index]');
    if (chapterRow) { openChapterAt(Number(chapterRow.dataset.chapterIndex)); return; }
    var pgBtn = e.target.closest('[data-pg]');
    if (pgBtn && state.chapters) {
      var v = pgBtn.dataset.pg;
      if (v === 'prev') state.chapters.page = Math.max(0, state.chapters.page - 1);
      else if (v === 'next') state.chapters.page = state.chapters.page + 1;
      else state.chapters.page = Number(v) - 1;
      renderChapterList();
      return;
    }
    var hitEl = e.target.closest('[data-hit]');
    if (hitEl && state.search) {
      var hit = state.search.hits[Number(hitEl.dataset.hit)];
      if (hit) {
        var bookId = state.search.bookId;
        closeModal();
        openReader(bookId, { offset: hit.offset });
      }
      return;
    }
  });

  els.modalBox.addEventListener('input', function (e) {
    if (e.target.id === 'searchJumpInput') {
      var s = state.search;
      if (!s) return;
      clearTimeout(s.timer);
      s.timer = setTimeout(doSearchJump, 220);
      return;
    }
    if (e.target.id === 'chapterSearchInput' && state.chapters) {
      state.chapters.query = e.target.value;
      state.chapters.page = 0;
      renderChapterList();
      var si = $('#chapterSearchInput');
      if (si) { si.focus(); si.setSelectionRange(si.value.length, si.value.length); }
      return;
    }
    if (e.target.closest('.settings-grid')) updatePreviewDom();
  });

  els.modalBox.addEventListener('change', function (e) {
    if (e.target.closest('.settings-grid')) updatePreviewDom();
  });

  els.modalBox.addEventListener('keydown', function (e) {
    if (e.target.id === 'chapterJumpInput' && e.key === 'Enter' && state.chapters) {
      var n = parseInt(e.target.value, 10);
      if (isFinite(n) && n >= 1) {
        state.chapters.page = n - 1;
        renderChapterList();
      }
      return;
    }
    if (e.target.id === 'searchJumpInput' && e.key === 'Enter') {
      if (state.search) clearTimeout(state.search.timer);
      doSearchJump();
      return;
    }
    if (e.target.id === 'categoryInput' && e.key === 'Enter') {
      var btn = $('[data-action="category-save"]', els.modalBox);
      if (btn) btn.click();
      return;
    }
    if (e.target.id === 'urlInput' && e.key === 'Enter') {
      doUrlImport();
      return;
    }
  });

  // 捕获阶段：快捷键录入 / ESC 关闭
  window.addEventListener('keydown', function (e) {
    if (state.captureCombo) {
      e.preventDefault();
      e.stopPropagation();
      var inp = state.captureCombo;
      if (e.key === 'Escape') { endCapture(true); return; }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        inp.dataset.combo = '';
        state.captureGot = true;
        endCapture(false);
        return;
      }
      var combo = Keys.comboFromEvent(e);
      if (!combo) return;
      inp.dataset.combo = combo;
      state.captureGot = true;
      endCapture(false);
      return;
    }
    if (e.key === 'Escape') {
      if (!els.ctxMenu.classList.contains('hidden')) { hideCtxMenu(); e.__moyuEscHandled = true; return; }
      if (state.modal) { closeModal(); e.__moyuEscHandled = true; return; }
    }
  }, true);

  /* ---------- 来自主进程 / 阅读器的事件 ---------- */

  function onReaderClosed() {
    state.readerOpen = false;
    state.readerBookId = null;
    updateToolbar();
    loadBooks();
  }

  if (isMock) {
    // 预览模式：嵌入阅读卡片关闭（ESC / 关闭按钮）后回到书架
    if (window.MoyuReader) window.MoyuReader.onClose(onReaderClosed);
  } else if (window.MoyuReaderWindow) {
    // uTools：独立阅读器窗口关闭（ESC / 关键字 close-fish-book / 关闭按钮）后刷新书架状态
    window.MoyuReaderWindow.onClosed(onReaderClosed);
  }

  // uTools 主窗口：页面层直接响应功能指令 / 全局关键字
  if (!isMock && window.utools && typeof utools.onPluginEnter === 'function') {
    utools.onPluginEnter(function (action) {
      var code = action && action.code;
      var type = action && action.type;
      var payload = action && action.payload;
      if (code === 'secret-reader') {
        // 拖入/选中书籍文件进入：直接导入
        if (type === 'files' && Array.isArray(payload)) {
          var paths = [];
          payload.forEach(function (f) {
            if (f && f.isFile && /\.(txt|epub|mobi)$/i.test(f.name || f.path || '')) paths.push(f.path);
          });
          if (paths.length) {
            try { handleImportResult(svc.library.importPaths(paths)); } catch (e) { showToast('导入失败：' + (e && e.message ? e.message : e), 'error'); }
          }
        }
        return;
      }
      // 控制关键字：只作用于阅读器悬浮窗口；阅读器未打开时什么都不做（当前主窗口本身就是书架）
      if (code === 'close-reader') { closeReaderView(); return; }
      if (code === 'toggle-reader') { readerToggleShow(); return; }
      if (code === 'toggle-auto') { readerCommand({ cmd: 'toggle-auto' }); return; }
      if (code === 'change-page') {
        if (payload === 'secret-reader-prev-page') readerCommand({ cmd: 'prev-page' });
        else if (payload === 'secret-reader-next-page') readerCommand({ cmd: 'next-page' });
        return;
      }
      if (code === 'change-chapter') {
        if (payload === 'secret-reader-prev-chapter') readerCommand({ cmd: 'prev-chapter' });
        else if (payload === 'secret-reader-next-chapter') readerCommand({ cmd: 'next-chapter' });
        return;
      }
      if (code === 'toggle-move') { readerCommand({ cmd: 'toggle-window-move' }); return; }
    });
  }

  if (svc.on) {
    svc.on('reader-progress', function (p) {
      if (!p || !p.bookId || !p.progress) return;
      var b = state.books.filter(function (x) { return x.id === p.bookId; })[0];
      if (b) {
        b.progress = p.progress;
        b.lastReadAt = Date.now();
        var badge = $('[data-progress="' + b.id + '"]');
        var pct = Math.round((p.progress.percent || 0) * 100);
        if (badge) badge.textContent = pct + '%';
        else if (pct > 0) {
          var cover = $('.book-card[data-id="' + b.id + '"] .cover');
          if (cover) {
            var span = document.createElement('span');
            span.className = 'badge-progress';
            span.dataset.progress = b.id;
            span.textContent = pct + '%';
            cover.appendChild(span);
          }
        }
      }
    });
    svc.on('settings-changed', function (settings) {
      if (settings) applySettingsLocally(settings);
    });
    svc.on('import-result', handleImportResult);
    svc.on('library-changed', function () { if (!state.modal) loadBooks(); });
  }

  /* ------------------------------ 启动 ------------------------------ */

  loadBooks();
  if (svc.ready) svc.ready();
})();
