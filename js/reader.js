/**
 * 摸鱼阅读器（嵌入在书架窗口内的阅读视图）
 * 通过 window.MoyuReader 暴露：open / close / handleCommand / applySettings / isActive / onClose
 * 与宿主（书架界面）共享同一个页面与同一个窗口；窗口级操作（缩小、隐藏、缩放）由 services.reader 转交 preload/main 执行。
 */
(function () {
  'use strict';

  var D = window.MoyuDefaults;
  var Keys = window.MoyuKeys;
  var Paginator = window.MoyuPaginator;
  var svc = window.services;

  var els = {
    view: document.getElementById('readerView'),
    root: document.getElementById('readerRoot'),
    page: document.getElementById('page'),
    measure: document.getElementById('measure'),
    chapterTag: document.getElementById('chapterTag'),
    percent: document.getElementById('percent'),
    toast: document.getElementById('readerToast'),
    boot: document.getElementById('readerBoot'),
    dragLayer: document.getElementById('dragLayer'),
    stealthIcon: document.getElementById('stealthIcon')
  };

  if (!svc || !D || !Keys || !Paginator || !els.view || !els.root) {
    if (els.boot) els.boot.textContent = '阅读器初始化失败：缺少运行环境';
    return;
  }

  var state = {
    active: false,
    book: null,
    text: '',
    chapters: [],
    settings: D.normalizeSettings({}),
    paginator: null,
    blockIndex: 0,
    pageIndex: 0,
    current: null,
    stealth: null,
    autoOn: false,
    autoTimer: null,
    hideTimer: null,
    resizeTimer: null,
    saveTimer: null,
    toastTimer: null,
    lastWheel: 0
  };
  var closeCallbacks = [];
  var openToken = 0;

  function rlog() {
    try {
      if (svc.reader && typeof svc.reader.log === 'function') svc.reader.log.apply(null, arguments);
    } catch (e) { /* ignore */ }
  }

  function modalOpen() {
    var ml = document.getElementById('modalLayer');
    return !!(ml && !ml.classList.contains('hidden'));
  }

  /* ------------------------------ 工具 ------------------------------ */

  function toast(msg, ms) {
    if (!msg || !els.toast) return;
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { els.toast.classList.remove('show'); }, ms || 1400);
  }

  function applyStyles() {
    var s = state.settings;
    var rootStyle = document.documentElement.style;
    rootStyle.setProperty('--reader-bg', D.hexToRgba ? D.hexToRgba(s.bgColor, 1 - (s.bgTransparency || 0)) : s.bgColor);
    rootStyle.setProperty('--reader-fg', s.fgColor);
    rootStyle.setProperty('--reader-font-size', s.fontSize + 'px');
    rootStyle.setProperty('--reader-line-height', String(s.lineHeight));
    rootStyle.setProperty('--reader-para-gap', (Number(s.paragraphSpacing) || 0) + 'px');
    rootStyle.setProperty('--reader-font-family', D.FONT_STACKS[s.fontFamily] || D.FONT_STACKS.system);
    // 缩小为小图标：图标显示尺寸随「图标大小」变化（窗口 56px 时图标约 30px）
    var iconSize = Math.min(128, Math.max(32, Number(s.iconSize) || 56));
    rootStyle.setProperty('--reader-icon-size', Math.max(18, Math.round(iconSize * 0.56)) + 'px');
    var iconImg = els.stealthIcon ? els.stealthIcon.querySelector('img') : null;
    if (iconImg) {
      var wantSrc = (typeof s.customIcon === 'string' && s.customIcon.indexOf('data:image/') === 0) ? s.customIcon : 'assets/logo.png';
      if (iconImg.getAttribute('src') !== wantSrc) iconImg.setAttribute('src', wantSrc);
    }
    els.chapterTag.style.display = s.showChapter ? '' : 'none';
    els.percent.style.display = s.showPercent ? '' : 'none';
    document.body.classList.toggle('movable', !!s.windowMove && state.active && !state.stealth);
  }

  function computeLayout() {
    var rect = els.root.getBoundingClientRect();
    var cs = window.getComputedStyle(els.page);
    var padT = parseFloat(cs.paddingTop) || 0;
    var padR = parseFloat(cs.paddingRight) || 0;
    var padB = parseFloat(cs.paddingBottom) || 0;
    var padL = parseFloat(cs.paddingLeft) || 0;
    return {
      width: Math.max(40, Math.floor(rect.width - padL - padR)),
      height: Math.max(30, Math.floor(rect.height - padT - padB) - 1),
      charsPerPage: state.settings.charsPerPage || 0
    };
  }

  /* ------------------------------ 渲染 ------------------------------ */

  /**
   * 把文本按「段落」渲染成块（.ln），以支持「段间距」设置：
   *  - 原文中的空行只作为段落分隔，不再单独占一行（v3.1.1 起，修复段间距=0 时仍有一整行空白的问题）
   *  - 段落内部保留单个换行（硬换行的小说也能正常显示），超出自动换行
   *  - 段间距通过 CSS 变量 --reader-para-gap 给非末段段落追加 padding-bottom
   * 同时作为分页测量渲染器传给 Paginator，保证测量结果与页面渲染一致。
   */
  function fillPage(el, text) {
    if (!el) return;
    var frag = document.createDocumentFragment();
    var str = String(text == null ? '' : text).replace(/\n+$/, '');
    if (str === '') {
      var blank = document.createElement('div');
      blank.className = 'ln';
      blank.appendChild(document.createElement('br'));
      frag.appendChild(blank);
    } else {
      // 空行（可含空格/全角空格）作为段落分隔，连续多个空行只算一个分隔
      var paras = str.split(/\n[ \t\u3000]*\n+/);
      for (var i = 0; i < paras.length; i++) {
        var para = paras[i].replace(/^\n+|\n+$/g, '');
        if (para === '') continue;
        var div = document.createElement('div');
        div.className = 'ln';
        div.textContent = para;
        frag.appendChild(div);
      }
      if (!frag.childNodes.length) {
        var empty = document.createElement('div');
        empty.className = 'ln';
        empty.appendChild(document.createElement('br'));
        frag.appendChild(empty);
      }
    }
    el.textContent = '';
    el.appendChild(frag);
  }

  function render() {
    var p = state.paginator;
    if (!p || !state.current) return;
    var info = state.current;
    fillPage(els.page, info.text);
    els.chapterTag.textContent = info.chapterTitle || '';
    els.percent.textContent = (info.percent * 100).toFixed(1) + '%';
    scheduleSaveProgress();
  }

  function setPosition(blockIndex, pageIndex) {
    state.blockIndex = blockIndex;
    state.pageIndex = pageIndex;
    state.current = state.paginator.pageInfo(blockIndex, pageIndex);
    render();
  }

  function gotoOffset(offset, silent) {
    if (!state.paginator) return false;
    var r = state.paginator.locate(offset);
    if (!r) {
      if (!silent) toast('没有可显示的正文');
      return false;
    }
    setPosition(r.blockIndex, r.pageIndex);
    return true;
  }

  function scheduleRelayout(delay) {
    clearTimeout(state.resizeTimer);
    state.resizeTimer = setTimeout(function () { relayout(true); }, delay || 120);
  }

  function relayout(force) {
    if (!state.paginator || !state.book) return;
    var keep = state.current ? state.current.globalStart : 0;
    var nl = computeLayout();
    var old = state.paginator.layout;
    if (!force && old && old.width === nl.width && old.height === nl.height && old.charsPerPage === nl.charsPerPage) return;
    state.paginator.setLayout(nl);
    state.paginator.clearCache();
    if (!gotoOffset(keep, true)) {
      var first = state.paginator.firstPageOfChapter(0);
      if (first) setPosition(first.blockIndex, first.pageIndex);
    }
  }

  /* ------------------------------ 进度 ------------------------------ */

  function scheduleSaveProgress() {
    if (!state.settings.saveProgress || !state.current || !state.book) return;
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(flushProgress, 200);
  }

  function flushProgress() {
    clearTimeout(state.saveTimer);
    if (!state.settings.saveProgress || !state.current || !state.book) return;
    try {
      svc.reader.saveProgress({
        charOffset: state.current.globalStart,
        chapterIndex: state.current.chapterIndex
      });
    } catch (e) { /* ignore */ }
  }

  /* ------------------------------ 翻页 ------------------------------ */

  function nextPage(silent) {
    if (!state.paginator || !state.current) return false;
    var n = state.paginator.next(state.blockIndex, state.pageIndex);
    if (!n) {
      if (!silent) toast('已经是最后一页了');
      return false;
    }
    setPosition(n.blockIndex, n.pageIndex);
    return true;
  }

  function prevPage() {
    if (!state.paginator || !state.current) return false;
    var n = state.paginator.prev(state.blockIndex, state.pageIndex);
    if (!n) {
      toast('已经是第一页了');
      return false;
    }
    setPosition(n.blockIndex, n.pageIndex);
    return true;
  }

  function gotoChapter(ci, tip) {
    if (!state.paginator || !state.chapters.length) return;
    if (ci < 0 || ci >= state.chapters.length) {
      toast(tip || '没有更多章节了');
      return;
    }
    var r = state.paginator.firstPageOfChapter(ci);
    if (!r) {
      toast('该章节没有正文');
      return;
    }
    setPosition(r.blockIndex, r.pageIndex);
    if (state.chapters[ci].title) toast(state.chapters[ci].title, 1000);
  }

  function prevChapter() {
    if (!state.current) return;
    gotoChapter(state.current.chapterIndex - 1, '已经是第一章了');
  }

  function nextChapter() {
    if (!state.current) return;
    gotoChapter(state.current.chapterIndex + 1, '已经是最后一章了');
  }

  /* ------------------------------ 自动翻页 ------------------------------ */

  function updateAutoTimer() {
    if (state.autoTimer) { clearInterval(state.autoTimer); state.autoTimer = null; }
    var sec = state.settings.autoPageSeconds;
    if (state.autoOn && sec > 0) {
      state.autoTimer = setInterval(function () {
        if (state.stealth || !state.active) return;
        if (!nextPage(true)) {
          state.autoOn = false;
          updateAutoTimer();
          toast('已读完，自动翻页已停止', 1800);
        }
      }, Math.round(sec * 1000));
    }
  }

  function toggleAuto() {
    if (state.settings.autoPageSeconds <= 0) {
      toast('请先在设置中填写自动翻页间隔（秒）');
      return;
    }
    state.autoOn = !state.autoOn;
    updateAutoTimer();
    toast(state.autoOn ? '自动翻页已开启' : '自动翻页已关闭');
  }

  /* ------------------------------ 快速隐藏 ------------------------------ */

  function clearStealthClasses() {
    document.body.classList.remove('stealth-shrink-icon', 'stealth-shrink-percent', 'stealth-invisible');
  }

  function enterStealth() {
    var mode = state.settings.quickHide;
    if (!state.active || mode === 'off' || state.stealth) return;
    // 拖拽缩放窗口期间不进入隐藏态
    if (document.body.classList.contains('resizing')) return;
    rlog('enterStealth', mode, 'windowMove=' + !!state.settings.windowMove);
    // 进入隐藏态时先撤掉拖动层，避免缩小后的图标/透明窗口被 drag 区域挡住而无法双击恢复
    document.body.classList.remove('movable');
    if (mode === 'hide') {
      state.stealth = 'hide-window';
      svc.reader.stealth('hide-window');
    } else if (mode === 'percent') {
      state.stealth = 'shrink-percent';
      document.body.classList.add('stealth-shrink-percent');
      svc.reader.stealth('shrink', { to: 'percent' });
    } else if (mode === 'icon' || mode === 'icon-dblclick') {
      state.stealth = 'shrink-icon';
      document.body.classList.add('stealth-shrink-icon');
      svc.reader.stealth('shrink', { to: 'icon' });
    } else if (mode === 'hide-dblclick') {
      // 用 CSS 透明度隐藏（窗口是透明窗口，仍然可以接收双击）
      state.stealth = 'opacity';
      document.body.classList.add('stealth-invisible');
    }
  }

  function exitStealth() {
    if (!state.stealth) return;
    var mode = state.stealth;
    state.stealth = null;
    clearStealthClasses();
    document.body.classList.toggle('movable', !!state.settings.windowMove && state.active);
    rlog('exitStealth', mode);
    if (mode === 'shrink-icon' || mode === 'shrink-percent') {
      svc.reader.stealth('restore');
    } else if (mode === 'hide-window') {
      svc.reader.stealth('show-window');
    }
    scheduleRelayout(120);
  }

  function onStealthRestored() {
    rlog('stealth-restored cmd');
    state.stealth = null;
    clearStealthClasses();
    document.body.classList.toggle('movable', !!state.settings.windowMove && state.active);
    scheduleRelayout(120);
  }

  function onMouseLeave(e) {
    if (e && e.relatedTarget) return;
    // 正在拖拽边缘缩放窗口时（鼠标可能被拖出窗口范围）不触发快速隐藏
    if (document.body.classList.contains('resizing')) return;
    // 开启「窗口移动」后，鼠标经过 -webkit-app-region: drag 拖动层时页面会被误触发 mouseleave，
    // 此时完全交给 preload 的光标轮询判断（浏览器预览模式除外）
    var isMock = !!(svc.env && svc.env.isMock);
    if (!state.active || state.settings.quickHide === 'off' || (state.settings.windowMove && !isMock) || state.stealth || !state.book) return;
    clearTimeout(state.hideTimer);
    var delay = Math.max(0, state.settings.hideDelay || 0);
    state.hideTimer = setTimeout(function () {
      state.hideTimer = null;
      enterStealth();
    }, delay);
  }

  function onMouseEnter() {
    if (state.hideTimer) { clearTimeout(state.hideTimer); state.hideTimer = null; }
    if (!state.active || !state.stealth) return;
    if (state.stealth === 'opacity') return; // 需双击恢复
    if (state.stealth === 'shrink-icon' && state.settings.quickHide === 'icon-dblclick') return; // 需双击图标恢复
    exitStealth();
  }

  /* 双击恢复：dblclick + pointerdown 手动判定双保险 */
  var lastDownAt = 0;
  var lastDownX = 0;
  var lastDownY = 0;
  function shouldRestoreByDblclick() {
    return state.stealth === 'opacity' || (state.stealth === 'shrink-icon' && state.settings.quickHide === 'icon-dblclick');
  }
  function onPointerDown(e) {
    if (!shouldRestoreByDblclick()) return;
    if (e.button !== undefined && e.button !== 0) return;
    var now = Date.now();
    var x = e.clientX || 0;
    var y = e.clientY || 0;
    if (now - lastDownAt < 500 && Math.abs(x - lastDownX) < 30 && Math.abs(y - lastDownY) < 30) {
      lastDownAt = 0;
      rlog('pointerdown double-click -> restore');
      exitStealth();
      return;
    }
    lastDownAt = now;
    lastDownX = x;
    lastDownY = y;
  }

  /* ------------------------------ 快捷键 ------------------------------ */

  function matchCombo(list, combo) {
    return Array.isArray(list) && list.indexOf(combo) !== -1;
  }

  function onKeyDown(e) {
    if (!state.active || e.isComposing) return;
    if (modalOpen()) return;
    if (e.key === 'Escape') {
      if (e.__moyuEscHandled) return;
      e.preventDefault();
      rlog('ESC -> close reader');
      closeBook();
      return;
    }
    var combo = Keys.comboFromEvent(e);
    if (!combo) return;
    var s = state.settings;
    // 退出阅读快捷键：在阅读器窗口按该键立即关闭阅读窗口
    if (matchCombo(s.exitKeys, combo)) {
      e.preventDefault();
      rlog('exit key -> close reader', combo);
      closeBook();
      return;
    }
    if (matchCombo(s.prevKeys, combo)) { e.preventDefault(); prevPage(); return; }
    if (matchCombo(s.nextKeys, combo)) { e.preventDefault(); nextPage(); return; }
    if (matchCombo(s.prevChapterKeys, combo)) { e.preventDefault(); prevChapter(); return; }
    if (matchCombo(s.nextChapterKeys, combo)) { e.preventDefault(); nextChapter(); return; }
  }

  /* ------------------------------ 拖拽移动窗口（手动实现，不依赖 -webkit-app-region） ------------------------------ */

  var dragState = null;

  function onDragDown(e) {
    if (!state.active || !state.settings.windowMove || state.stealth) return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (state.hideTimer) { clearTimeout(state.hideTimer); state.hideTimer = null; }
    dragState = { x: e.screenX || 0, y: e.screenY || 0 };
    try { els.dragLayer.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    document.body.classList.add('dragging');
  }

  function onDragMove(e) {
    if (!dragState) return;
    var dx = (e.screenX || 0) - dragState.x;
    var dy = (e.screenY || 0) - dragState.y;
    if (!dx && !dy) return;
    dragState.x = e.screenX || 0;
    dragState.y = e.screenY || 0;
    if (svc.reader && typeof svc.reader.moveBy === 'function') svc.reader.moveBy(dx, dy);
  }

  function onDragUp() {
    if (!dragState) return;
    dragState = null;
    document.body.classList.remove('dragging');
    if (svc.reader && typeof svc.reader.moveEnd === 'function') svc.reader.moveEnd();
  }

  /* ------------------------------ 拖拽边缘调整窗口大小 ------------------------------ */

  var resizeState = null;

  function onResizeDown(e) {
    if (!state.active || state.stealth) return;
    var dir = this.getAttribute('data-dir');
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    if (state.hideTimer) { clearTimeout(state.hideTimer); state.hideTimer = null; }
    resizeState = { dir: dir, x: e.clientX, y: e.clientY };
    try { this.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    document.body.classList.add('resizing');
  }

  function onResizeMove(e) {
    if (dragState) { onDragMove(e); return; }
    if (!resizeState) return;
    var dx = e.clientX - resizeState.x;
    var dy = e.clientY - resizeState.y;
    if (!dx && !dy) return;
    resizeState.x = e.clientX;
    resizeState.y = e.clientY;
    if (svc.reader && typeof svc.reader.resize === 'function') svc.reader.resize(resizeState.dir, dx, dy);
  }

  function onResizeUp() {
    if (dragState) onDragUp();
    if (!resizeState) return;
    var dir = resizeState.dir;
    resizeState = null;
    document.body.classList.remove('resizing');
    if (svc.reader && typeof svc.reader.resizeEnd === 'function') svc.reader.resizeEnd(dir);
    scheduleRelayout(80);
  }

  /* ------------------------------ 命令处理 ------------------------------ */

  function toggleWindowMove() {
    var next = !state.settings.windowMove;
    var saved = svc.reader.patchSettings({ windowMove: next });
    applySettings(saved || Object.assign({}, state.settings, { windowMove: next }));
    toast(next ? '窗口移动：开启（可拖动窗口）' : '窗口移动：关闭');
  }

  function applySettings(next) {
    var prevQuickHide = state.settings.quickHide;
    var prevMove = state.settings.windowMove;
    state.settings = D.normalizeSettings(next);
    rlog('applySettings', { quickHide: state.settings.quickHide, hideDelay: state.settings.hideDelay, bgTransparency: state.settings.bgTransparency, windowMove: state.settings.windowMove });
    // 当前正处于隐藏/缩小状态时：关闭快速隐藏、切换隐藏方式或开启窗口移动，先恢复到正常状态
    if (state.stealth && (state.settings.quickHide === 'off' || state.settings.quickHide !== prevQuickHide || state.settings.windowMove || (!prevMove && state.settings.windowMove))) {
      exitStealth();
    }
    applyStyles();
    relayout(true);
    updateAutoTimer();
  }

  function handleCommand(payload) {
    var cmd = payload && payload.cmd;
    if (!cmd) return;
    if (cmd !== 'settings') rlog('command', cmd);
    if (cmd === 'prev-page') prevPage();
    else if (cmd === 'next-page') nextPage();
    else if (cmd === 'prev-chapter') prevChapter();
    else if (cmd === 'next-chapter') nextChapter();
    else if (cmd === 'toggle-auto') toggleAuto();
    else if (cmd === 'toggle-window-move') toggleWindowMove();
    else if (cmd === 'goto-offset') gotoOffset(payload.offset);
    else if (cmd === 'settings') applySettings(payload.settings);
    else if (cmd === 'stealth-restored') onStealthRestored();
    else if (cmd === 'enter-stealth') enterStealth();
    else if (cmd === 'exit-stealth') { if (state.stealth) exitStealth(); }
    else if (cmd === 'close-reader') closeBook();
  }

  /* ------------------------------ 打开 / 关闭 ------------------------------ */

  function showError(msg) {
    els.boot.classList.remove('hide');
    els.boot.textContent = msg || '加载失败';
  }

  function applyPayload(payload) {
    if (!payload || payload.error) {
      showError(payload && payload.error ? '加载失败：' + payload.error : '加载失败');
      return;
    }
    state.book = payload.book;
    state.text = payload.text || '';
    state.chapters = (payload.chapters && payload.chapters.length)
      ? payload.chapters
      : [{ title: '全文', start: 0, end: state.text.length }];
    state.settings = D.normalizeSettings(payload.settings);
    rlog('applyPayload', { bookId: state.book && state.book.id, quickHide: state.settings.quickHide, bgTransparency: state.settings.bgTransparency, windowMove: state.settings.windowMove });
    state.stealth = null;
    state.autoOn = false;
    clearStealthClasses();
    applyStyles();
    // 浏览器预览模式：先让 mock 把阅读视图摆成悬浮小窗尺寸，再测量分页
    if (svc.reader && typeof svc.reader.layout === 'function') svc.reader.layout();
    state.paginator = new Paginator(state.text, state.chapters, els.measure, fillPage);
    state.paginator.setLayout(computeLayout());
    state.current = null;
    var offset = typeof payload.offset === 'number' ? payload.offset : 0;
    if (!gotoOffset(offset, true)) {
      var first = state.paginator.firstPageOfChapter(0);
      if (first) setPosition(first.blockIndex, first.pageIndex);
      else showError('本书没有可显示的正文');
    }
    els.boot.classList.add('hide');
    updateAutoTimer();
  }

  function openBook(bookId, opts) {
    opts = opts || {};
    var token = ++openToken;
    rlog('open', bookId, opts.offset);
    var payload;
    try {
      payload = svc.reader.load(bookId, { offset: typeof opts.offset === 'number' ? opts.offset : null });
    } catch (e) {
      payload = { error: (e && e.message) || '加载书籍失败' };
    }
    Promise.resolve(payload).then(function (p) {
      if (token !== openToken) return;
      state.active = true;
      document.body.classList.add('reading');
      els.view.classList.remove('hidden');
      els.view.setAttribute('aria-hidden', 'false');
      if (svc.reader.setMode) svc.reader.setMode(true);
      if (svc.reader.layout) svc.reader.layout();
      if (!p || p.error) {
        showError(p && p.error ? '加载失败：' + p.error : '加载失败');
        return;
      }
      applyPayload(p);
    });
  }

  function closeBook() {
    if (!state.active) return;
    openToken++;
    flushProgress();
    if (state.autoTimer) { clearInterval(state.autoTimer); state.autoTimer = null; }
    state.autoOn = false;
    clearTimeout(state.hideTimer);
    state.hideTimer = null;
    // 如果处于隐藏/缩小状态，先恢复窗口
    if (state.stealth) {
      var m = state.stealth;
      state.stealth = null;
      clearStealthClasses();
      if (m === 'shrink-icon' || m === 'shrink-percent') svc.reader.stealth('restore');
      else if (m === 'hide-window') svc.reader.stealth('show-window');
    }
    state.active = false;
    state.book = null;
    state.current = null;
    state.paginator = null;
    document.body.classList.remove('reading', 'movable');
    els.view.classList.add('hidden');
    els.view.setAttribute('aria-hidden', 'true');
    if (svc.reader.setMode) svc.reader.setMode(false);
    rlog('closed');
    closeCallbacks.slice().forEach(function (cb) {
      try { cb(); } catch (e) { /* ignore */ }
    });
  }

  /* ------------------------------ 事件绑定 ------------------------------ */

  els.root.addEventListener('click', function (e) {
    if (!state.active || e.button !== 0) return;
    if (state.stealth || state.settings.windowMove || state.settings.mousePage === 'off') return;
    if (state.settings.mousePage === 'lr') nextPage();
    else prevPage();
  });

  els.root.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    if (!state.active || state.stealth || state.settings.windowMove || state.settings.mousePage === 'off') return;
    if (state.settings.mousePage === 'lr') prevPage();
    else nextPage();
  });

  els.root.addEventListener('pointerdown', onPointerDown);

  els.root.addEventListener('dblclick', function () {
    if (!state.active || !shouldRestoreByDblclick()) return;
    rlog('dblclick -> restore');
    exitStealth();
  });

  els.root.addEventListener('wheel', function (e) {
    if (!state.active || state.stealth || state.settings.windowMove || state.settings.wheelPage === 'off') return;
    if (Math.abs(e.deltaY) < 4) return;
    e.preventDefault();
    var now = Date.now();
    if (now - state.lastWheel < state.settings.wheelDelay) return;
    state.lastWheel = now;
    var forward = e.deltaY > 0;
    if (state.settings.wheelPage === 'natural') {
      if (forward) nextPage(); else prevPage();
    } else {
      if (forward) prevPage(); else nextPage();
    }
  }, { passive: false });

  document.documentElement.addEventListener('mouseleave', onMouseLeave);
  els.root.addEventListener('mouseenter', onMouseEnter);
  document.documentElement.addEventListener('mouseenter', onMouseEnter);

  window.addEventListener('keydown', onKeyDown);

  window.addEventListener('resize', function () {
    if (!state.active || document.body.classList.contains('resizing')) return;
    if (state.stealth === 'shrink-icon' || state.stealth === 'shrink-percent' || state.stealth === 'hide-window') return;
    clearTimeout(state.resizeTimer);
    state.resizeTimer = setTimeout(function () { relayout(false); }, 120);
  });

  window.addEventListener('beforeunload', flushProgress);

  // 拖动窗口（窗口移动开启时，按住中间拖动层移动窗口）
  els.dragLayer.addEventListener('pointerdown', onDragDown);

  // 缩放把手
  var handles = els.root.querySelectorAll('.rs');
  Array.prototype.forEach.call(handles, function (h) {
    h.addEventListener('pointerdown', onResizeDown);
  });
  window.addEventListener('pointermove', onResizeMove);
  window.addEventListener('pointerup', onResizeUp);
  window.addEventListener('pointercancel', onResizeUp);

  /* ------------------------------ 对外 API ------------------------------ */

  window.MoyuReader = {
    open: openBook,
    close: closeBook,
    handleCommand: handleCommand,
    applySettings: applySettings,
    isActive: function () { return state.active; },
    onClose: function (cb) { if (typeof cb === 'function') closeCallbacks.push(cb); },
    /** 供书架/测试读取当前状态（只读快照） */
    getState: function () {
      return {
        active: state.active,
        bookId: state.book && state.book.id,
        stealth: state.stealth,
        settings: state.settings,
        current: state.current
      };
    }
  };
})();
