'use strict';
/**
 * 仿真测试（不需要真正启动 uTools）
 * v3.0.0 架构：
 *  - preload.js        → uTools 主窗口（index.html，书架嵌在主窗口里）的 preload，暴露 services（书库/设置/转发）
 *  - reader-preload.js → 独立阅读器悬浮窗口（reader.html）的 preload，暴露 services.reader + 80ms 光标轮询
 *  - js/reader-window.js → 主界面侧管理阅读器窗口（utools.createBrowserWindow / setBounds / 缩放 / 关闭）
 * 验证：书库与设置、阅读器窗口创建参数、加载/续读、进度与设置同步、关键字指令转发、
 *       缩小/恢复无动画、拖拽缩放、光标轮询触发 enter/exit-stealth、关闭窗口回调。
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moyu-sim-'));

/* ------------------------------ 假 electron / utools ------------------------------ */
const mainIpc = new EventEmitter();
const readerIpc = new EventEmitter();
mainIpc.setMaxListeners(50);
readerIpc.setMaxListeners(50);
let ctxIpc = mainIpc;
const electronMock = { get ipcRenderer() { return ctxIpc; } };
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronMock;
  return origLoad.apply(this, arguments);
};

function makeReaderWin(url, options) {
  const w = {
    url,
    options: options || {},
    destroyed: false,
    visible: false,
    resizable: !(options && options.resizable === false),
    alwaysOnTop: !!(options && options.alwaysOnTop),
    lastAnimate: null,
    bounds: {
      x: (options && typeof options.x === 'number') ? options.x : 100,
      y: (options && typeof options.y === 'number') ? options.y : 120,
      width: (options && options.width) || 520,
      height: (options && options.height) || 380
    },
    sends: [],
    webContents: {
      send(ch, ...args) {
        w.sends.push([ch, ...args]);
        readerIpc.emit(ch, {}, ...args);
      }
    },
    show() { this.visible = true; },
    hide() { this.visible = false; },
    focus() {},
    isDestroyed() { return this.destroyed; },
    isVisible() { return this.visible; },
    getBounds() { return Object.assign({}, this.bounds); },
    setBounds(b, animate) { this.bounds = Object.assign({}, b); this.lastAnimate = !!animate; },
    setResizable(v) { this.resizable = !!v; },
    setAlwaysOnTop(v) { this.alwaysOnTop = !!v; },
    close() { this.destroyed = true; this.visible = false; }
  };
  return w;
}

const utoolsMock = {
  readerWin: null,
  created: [],
  cursor: { x: 5, y: 5 },
  dialogResult: undefined,
  onPluginEnter() {},
  onPluginOut() {},
  createBrowserWindow(url, options, cb) {
    const w = makeReaderWin(url, options);
    this.created.push(w);
    if (/^reader\.html/.test(url)) this.readerWin = w;
    if (cb) setImmediate(() => cb());
    return w;
  },
  hideMainWindow() {},
  outPlugin() {},
  getPluginLocalDataPath() { return dataDir; },
  isDev() { return true; },
  isMacOS() { return true; },
  isWindows() { return false; },
  getCursorScreenPoint() { return this.cursor; },
  getDisplayNearestPoint() { return { bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: { x: 0, y: 0, width: 1440, height: 900 } }; },
  showOpenDialog() { return this.dialogResult; },
  shellOpenPath() {},
  sendToParent(channel, payload) { mainIpc.emit(channel, {}, payload); }
};

global.utools = utoolsMock;
global.window = global;

// 阅读器窗口的几何属性（reader-preload 光标轮询读取 window.screenX/screenY/outerWidth/outerHeight）
Object.defineProperty(global, 'screenX', { configurable: true, get() { return utoolsMock.readerWin ? utoolsMock.readerWin.bounds.x : 0; } });
Object.defineProperty(global, 'screenY', { configurable: true, get() { return utoolsMock.readerWin ? utoolsMock.readerWin.bounds.y : 0; } });
Object.defineProperty(global, 'outerWidth', { configurable: true, get() { return utoolsMock.readerWin ? utoolsMock.readerWin.bounds.width : 0; } });
Object.defineProperty(global, 'outerHeight', { configurable: true, get() { return utoolsMock.readerWin ? utoolsMock.readerWin.bounds.height : 0; } });

const tick = (ms) => new Promise((r) => setTimeout(r, ms || 30));

(async () => {
  // 1) 阅读器窗口 preload（reader-preload.js）
  ctxIpc = readerIpc;
  require(path.join(ROOT, 'reader-preload.js'));
  const readerSvc = window.services;
  assert.ok(readerSvc && readerSvc.reader, '阅读器 services 已注入');
  const readerEvents = { opens: [], cmds: [] };
  readerSvc.reader.onOpen((req) => readerEvents.opens.push(req));
  readerSvc.reader.onCommand((p) => readerEvents.cmds.push(p && p.cmd));

  // 2) 主窗口 preload（preload.js）
  ctxIpc = mainIpc;
  require(path.join(ROOT, 'preload.js'));
  const mainSvc = window.services;
  assert.ok(mainSvc && mainSvc.library && mainSvc.settings, '主窗口 services 已注入');
  assert.strictEqual(mainSvc.env.isUtools, true);
  assert.strictEqual(mainSvc.env.isMock, false);

  // 3) 书库 / 设置
  utoolsMock.dialogResult = [path.join(ROOT, 'samples/半仙.txt')];
  let r = mainSvc.library.importFiles();
  assert.strictEqual(r.added.length, 1, '导入本地 TXT');
  assert.strictEqual(r.added[0].title, '半仙');
  const imp = await mainSvc.library.importSamples();
  assert.ok(imp.added.length >= 1 && imp.duplicates.length >= 1, '示例导入：新增 + 去重');
  const book = mainSvc.library.list().find((b) => b.title === '摸鱼修仙传');
  const other = mainSvc.library.list().find((b) => b.title === '半仙');
  assert.strictEqual(mainSvc.library.chapters(book.id).length, 6);
  assert.ok(mainSvc.library.search(book.id, '摸鱼').length >= 5);
  let saved = mainSvc.settings.save({ fontSize: 20, shelfView: 'list', quickHide: 'off' });
  assert.strictEqual(saved.shelfView, 'list');
  assert.strictEqual(mainSvc.settings.get().shelfView, 'list', '列表视图偏好被保存');

  // 4) 主界面侧：加载 reader-window.js 并打开阅读器悬浮窗口
  global.services = mainSvc;
  require(path.join(ROOT, 'js/reader-window.js'));
  const RW = window.MoyuReaderWindow;
  assert.ok(RW, 'MoyuReaderWindow 已加载');
  let closedCount = 0;
  RW.onClosed(() => { closedCount++; });
  RW.open(book.id);
  await tick(30);
  const win = utoolsMock.readerWin;
  assert.ok(win, '通过 utools.createBrowserWindow 创建了阅读器窗口');
  assert.ok(win.url.indexOf('reader.html?bookId=' + encodeURIComponent(book.id)) === 0, '窗口 URL 携带 bookId');
  assert.strictEqual(win.options.frame, false);
  assert.strictEqual(win.options.transparent, true, '阅读器为透明窗口');
  assert.strictEqual(win.options.hasShadow, false, '无系统阴影/边框');
  assert.strictEqual(win.options.roundedCorners, false);
  assert.strictEqual(win.options.acceptFirstMouse, true);
  assert.strictEqual(win.options.alwaysOnTop, true);
  assert.strictEqual(win.options.skipTaskbar, true);
  assert.strictEqual(win.options.webPreferences.preload, 'reader-preload.js');
  assert.strictEqual(win.options.webPreferences.backgroundThrottling, false, '关闭后台节流');
  assert.strictEqual(win.visible, true);
  assert.strictEqual(RW.isOpen(), true);

  // 5) 阅读器数据加载 / 续读 / 进度同步
  let payload = readerSvc.reader.load(book.id);
  assert.strictEqual(payload.book.id, book.id);
  assert.ok(payload.text.includes('青云宗外门'));
  assert.strictEqual(payload.chapters.length, 6);
  assert.strictEqual(payload.settings.fontSize, 20);
  assert.strictEqual(payload.offset, 0);

  let progressEvents = [];
  mainSvc.on('reader-progress', (p) => progressEvents.push(p));
  const prog = readerSvc.reader.saveProgress({ charOffset: 500, chapterIndex: 1 });
  assert.ok(prog.percent > 0);
  assert.strictEqual(mainSvc.library.list().find((b) => b.id === book.id).progress.charOffset, 500);
  assert.strictEqual(progressEvents.length, 1, '进度通过 sendToParent 同步到主界面');
  assert.strictEqual(readerSvc.reader.load(book.id, { offset: null }).offset, 500, 'offset=null 时续读进度');
  assert.strictEqual(readerSvc.reader.load(book.id, { offset: 0 }).offset, 0, '显式 offset=0 从头读');

  // 6) 主界面 → 阅读器窗口 的指令 / 切换书籍
  RW.command({ cmd: 'next-page' });
  assert.ok(readerEvents.cmds.includes('next-page'), '阅读器收到翻页指令');
  RW.open(other.id, { offset: 0 });
  await tick(10);
  assert.ok(readerEvents.opens.some((o) => o.bookId === other.id && o.offset === 0), '已打开的窗口切换书籍');
  // 同书内跳转
  RW.open(other.id, { offset: 120 });
  await tick(10);
  assert.ok(win.sends.some((s) => s[0] === 'reader:command' && s[1].cmd === 'goto-offset' && s[1].offset === 120), '同书跳转发 goto-offset');
  RW.open(book.id); // 切回第一本
  await tick(10);

  // 7) 隐藏 / 显示阅读器窗口（关键字 toggle-show-fish-book）
  assert.strictEqual(RW.toggleShow(), true);
  assert.strictEqual(win.visible, false, 'toggleShow 隐藏窗口');
  RW.toggleShow();
  assert.strictEqual(win.visible, true, 'toggleShow 再次显示窗口');

  // 8) 快速隐藏：缩小（无动画）/ 恢复；光标轮询在 reader-preload 中
  mainSvc.settings.save({ quickHide: 'icon', hideDelay: 0, windowMove: true, iconSize: 80 });
  // 主界面保存设置后会把新设置发给阅读器窗口
  win.webContents.send('reader:command', { cmd: 'settings', settings: mainSvc.settings.get() });
  assert.ok(readerEvents.cmds.includes('settings'), '阅读器收到 settings 指令');
  utoolsMock.cursor = { x: 5, y: 5 }; // 窗口 (100,120)-(620,500) 之外
  await tick(330);
  assert.ok(readerEvents.cmds.includes('enter-stealth'), '鼠标移出后 reader-preload 轮询下发 enter-stealth');
  const beforeShrink = win.getBounds();
  readerSvc.reader.stealth('shrink', { to: 'icon' });
  await tick(20);
  assert.deepStrictEqual(win.getBounds(), { x: beforeShrink.x + beforeShrink.width - 80, y: beforeShrink.y + beforeShrink.height - 80, width: 80, height: 80 }, '缩小为 iconSize(80x80) 锚定右下角');
  assert.strictEqual(win.lastAnimate, false, '缩小无动画');
  assert.strictEqual(win.resizable, false, '缩小态不可缩放');
  const shrunkBounds = win.getBounds();
  assert.strictEqual(shrunkBounds.width, 80, '小图标窗口尺寸跟随 iconSize 设置');
  const exitBefore = readerEvents.cmds.filter((c) => c === 'exit-stealth').length;
  utoolsMock.cursor = { x: shrunkBounds.x + 10, y: shrunkBounds.y + 10 }; // 鼠标移回小图标
  await tick(330);
  const exitAfter = readerEvents.cmds.filter((c) => c === 'exit-stealth').length;
  assert.ok(exitAfter > exitBefore, '鼠标移回小图标后下发 exit-stealth');
  readerSvc.reader.stealth('restore');
  await tick(20);
  assert.deepStrictEqual(win.getBounds(), beforeShrink, '恢复原窗口大小');
  assert.strictEqual(win.lastAnimate, false, '恢复无动画');
  assert.strictEqual(win.resizable, true);
  assert.ok(win.sends.some((s) => s[0] === 'reader:command' && s[1].cmd === 'stealth-restored'), '恢复后通知页面退出隐藏态');

  // 9) 隐藏窗口（hide 模式）
  readerSvc.reader.stealth('hide-window');
  await tick(15);
  assert.strictEqual(win.visible, false, 'hide-window 隐藏窗口');
  readerSvc.reader.stealth('show-window');
  await tick(15);
  assert.strictEqual(win.visible, true, 'show-window 显示窗口');

  // 10) 拖拽边缘缩放（reader-window.js 按方向调整 bounds）
  const b0 = win.getBounds();
  readerSvc.reader.resize('e', 40, 0);
  assert.strictEqual(win.getBounds().width, b0.width + 40);
  assert.strictEqual(win.getBounds().x, b0.x);
  readerSvc.reader.resize('w', 20, 0);
  assert.strictEqual(win.getBounds().x, b0.x + 20);
  assert.strictEqual(win.getBounds().width, b0.width + 20);
  readerSvc.reader.resize('se', 10, 15);
  assert.strictEqual(win.getBounds().width, b0.width + 30);
  assert.strictEqual(win.getBounds().height, b0.height + 15);
  readerSvc.reader.resize('e', -5000, 0);
  assert.strictEqual(win.getBounds().width, 260, '宽度不小于最小值 260');
  readerSvc.reader.resizeEnd();
  await tick(15);
  assert.strictEqual(mainSvc.settings.get().readerWidth, 260, '缩放结束后写入设置');
  win.setBounds(b0);
  readerSvc.reader.resizeEnd();
  await tick(15);

  // 10.2) 拖动窗口（窗口移动）：按屏幕坐标增量移动窗口并保存位置
  const m0 = win.getBounds();
  readerSvc.reader.moveBy(35, -25);
  assert.strictEqual(win.getBounds().x, m0.x + 35, '拖动窗口 x 偏移生效');
  assert.strictEqual(win.getBounds().y, m0.y - 25, '拖动窗口 y 偏移生效');
  assert.strictEqual(win.getBounds().width, m0.width);
  readerSvc.reader.moveBy(5, 5);
  assert.strictEqual(win.getBounds().x, m0.x + 40);
  readerSvc.reader.moveEnd();
  await tick(10);
  assert.strictEqual(mainSvc.settings.get().readerBounds.x, m0.x + 40, '拖动结束后保存窗口位置');
  win.setBounds(m0);
  readerSvc.reader.moveEnd();
  await tick(10);

  // 10.5) 拖拽缩放期间鼠标拖到窗口外不触发快速隐藏；松手后宽限期结束恢复检测
  // （此时 quickHide=icon、hideDelay=0、windowMove=true）
  utoolsMock.cursor = { x: 5, y: 5 };
  await tick(600); // 等上一步 resizeEnd 的宽限期过去
  readerEvents.cmds.length = 0;
  readerSvc.reader.resize('e', 12, 0); // 模拟正在拖拽右侧把手，鼠标已在窗口外
  await tick(320);
  assert.ok(!readerEvents.cmds.includes('enter-stealth'), '缩放拖拽期间鼠标在窗口外不触发快速隐藏');
  readerSvc.reader.resize('e', 12, 0); // 持续拖拽
  await tick(300);
  assert.ok(!readerEvents.cmds.includes('enter-stealth'), '持续拖拽期间仍不触发快速隐藏');
  readerSvc.reader.resizeEnd(); // 松手
  await tick(200);
  assert.ok(!readerEvents.cmds.includes('enter-stealth'), '松手后的宽限期内不触发快速隐藏');
  await tick(520);
  assert.ok(readerEvents.cmds.includes('enter-stealth'), '宽限期结束后鼠标仍在窗口外则恢复触发快速隐藏');
  win.setBounds(b0);
  readerEvents.cmds.length = 0;

  // 11) 阅读器内切换窗口移动（patchSettings）→ 同步到主界面
  let synced = null;
  mainSvc.on('settings-changed', (s) => { synced = s; });
  readerSvc.reader.patchSettings({ windowMove: false });
  await tick(15);
  assert.ok(synced && synced.windowMove === false, '阅读器 patchSettings 同步到主界面');
  assert.strictEqual(mainSvc.settings.get().windowMove, false);
  // 关闭快速隐藏，避免后续轮询干扰
  readerSvc.reader.patchSettings({ quickHide: 'off' });
  await tick(15);

  // 12) 关闭阅读器窗口（阅读器请求关闭）
  readerSvc.reader.requestClose();
  await tick(30);
  assert.strictEqual(win.destroyed, true, '阅读器窗口已关闭');
  assert.strictEqual(closedCount, 1, '主界面收到关闭回调');
  assert.strictEqual(RW.isOpen(), false);

  // 13) 再次打开后由主界面关闭（关键字 close-fish-book）
  RW.open(book.id);
  await tick(30);
  const win2 = utoolsMock.readerWin;
  assert.notStrictEqual(win2, win);
  RW.close();
  await tick(20);
  assert.strictEqual(win2.destroyed, true);
  assert.strictEqual(closedCount, 2);

  console.log('preload / 阅读器窗口仿真测试全部通过 ✓');
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => {
  console.error('仿真测试失败：', e);
  process.exit(1);
});
