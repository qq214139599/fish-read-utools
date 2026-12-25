'use strict';
/**
 * 浏览器预览模式的端到端冒烟测试（可选，需要本机有 Playwright 的 Chromium）
 * 运行：node test/e2e-preview.js
 * 依赖解析顺序：require('playwright-core') → 环境变量 PLAYWRIGHT_CORE_PATH → 常见全局路径
 * 浏览器：环境变量 CHROME_PATH → 自动在 ~/Library/Caches/ms-playwright 中查找 chromium
 * 截图输出：test/screenshots/
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

function loadPlaywright() {
  const candidates = ['playwright-core', 'playwright', process.env.PLAYWRIGHT_CORE_PATH].filter(Boolean);
  for (const c of candidates) {
    try { return require(c); } catch (e) { /* next */ }
  }
  return null;
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const base = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  if (!fs.existsSync(base)) return undefined;
  const dirs = fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse();
  for (const d of dirs) {
    const p = path.join(base, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json' };

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let rel = decodeURIComponent((req.url || '/').split('?')[0]);
      if (rel === '/') rel = '/index.html';
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

(async () => {
  const pw = loadPlaywright();
  if (!pw || !pw.chromium) {
    console.log('未找到 playwright-core，跳过 E2E（可先 npm i -D playwright-core 并安装 Chromium）');
    return;
  }
  const server = await startServer();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await pw.chromium.launch({ executablePath: findChrome(), headless: true });
  const context = await browser.newContext({ viewport: { width: 980, height: 720 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const issues = [];
  page.on('pageerror', (e) => issues.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') issues.push('console: ' + m.text()); });

  const shot = (name) => page.screenshot({ path: path.join(SHOTS, name) });
  const readerBox = () => page.$eval('#readerRoot', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const leaveReader = () => page.evaluate(() => document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, relatedTarget: null })));
  const enterReader = () => page.evaluate(() => document.getElementById('readerRoot').dispatchEvent(new MouseEvent('mouseenter', { bubbles: false })));
  const openSettingsTab = async (tab) => {
    await page.click('#btnSettings');
    await page.waitForSelector('.modal-settings');
    await page.waitForTimeout(250);
    if (tab) {
      await page.click('[data-settings-tab="' + tab + '"]');
      await page.waitForTimeout(180);
    }
  };
  const closeReaderByEsc = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  };

  await page.goto(base + '/index.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.book-card');
  const titles = await page.$$eval('.book-title', (els) => els.map((e) => e.textContent));
  console.log('书架示例书:', titles.join('、'));
  await shot('01-shelf.png');

  // 视图偏好记忆：切到列表 → 刷新后仍为列表
  await page.click('#fabView');
  await page.waitForTimeout(250);
  if (!(await page.$eval('#bookGrid', (el) => el.classList.contains('list-view')))) issues.push('切换列表视图失败');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.book-card');
  const stillList = await page.$eval('#bookGrid', (el) => el.classList.contains('list-view'));
  console.log('列表视图刷新后保持:', stillList);
  if (!stillList) issues.push('列表视图偏好没有被记住');
  await page.click('#fabView'); // 切回网格
  await page.waitForTimeout(250);

  // 设置：录入快捷键 q；快速隐藏 icon；透明度 100%
  await openSettingsTab('function');
  await shot('04-settings-function.png');
  await (await page.$('[data-combo-field="prevKeys"]')).click();
  await page.keyboard.press('q');
  // 退出阅读快捷键设为 x
  await (await page.$('[data-combo-field="exitKeys"]')).click();
  await page.keyboard.press('x');
  await page.selectOption('[data-field="quickHide"]', 'icon');
  await page.click('[data-settings-tab="appearance"]');
  await page.waitForTimeout(200);
  // 屏幕取色（用假 EyeDropper 模拟系统取色器返回 #336699）
  await page.evaluate(() => {
    window.__pickCount = 0;
    window.EyeDropper = function () {
      this.open = function () { window.__pickCount++; return Promise.resolve({ sRGBHex: '#336699' }); };
    };
  });
  await page.click('[data-pick="bgColor"]');
  await page.waitForTimeout(250);
  const pickedBg = await page.$eval('[data-field="bgColor"]', (el) => el.value.toLowerCase());
  const pickedHex = await page.$eval('.color-hex[data-hex="bgColor"]', (el) => el.textContent);
  const pickedPreview = await page.$eval('#settingsPreview', (el) => getComputedStyle(el).backgroundColor);
  const pickCount = await page.evaluate(() => window.__pickCount);
  console.log('屏幕取色:', pickedBg, pickedHex, pickedPreview);
  if (pickCount !== 1) issues.push('取色按钮未调用 EyeDropper');
  if (pickedBg !== '#336699') issues.push('取色后颜色输入框未更新: ' + pickedBg);
  if (pickedHex !== '#336699') issues.push('取色后 hex 文本未更新: ' + pickedHex);
  if (pickedPreview.indexOf('51, 102, 153') === -1) issues.push('取色后预览背景未更新: ' + pickedPreview);
  // 取色后恢复默认主题背景，避免影响后续背景透明度断言
  await page.click('.swatch[data-theme="0"]');
  await page.waitForTimeout(150);
  // 段间距 20px
  await page.fill('[data-field="paragraphSpacing"]', '20');
  await page.$eval('[data-field="bgTransparency"]', (el) => { el.value = '1'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(400);
  const pvBgFull = await page.$eval('#settingsPreview', (el) => getComputedStyle(el).backgroundColor);
  if (!/rgba\(247, 241, 227, 0\)/.test(pvBgFull)) issues.push('100% 透明度预览应完全透明: ' + pvBgFull);
  await shot('10-settings-opacity.png');
  await page.click('[data-action="settings-save"]');
  await page.waitForTimeout(500);

  // 打开阅读器（嵌入同一窗口，不新开窗口）
  await page.click('.book-card:has(.book-title:text("摸鱼修仙传"))');
  await page.waitForSelector('#readerView:not(.hidden)');
  await page.waitForTimeout(400);
  const reading = await page.evaluate(() => document.body.classList.contains('reading'));
  const p1 = await page.$eval('#percent', (e) => e.textContent);
  const tag1 = await page.$eval('#chapterTag', (e) => e.textContent);
  console.log('嵌入阅读视图:', reading, tag1, p1);
  if (!reading) issues.push('打开阅读后 body 未进入 reading 状态');
  if (tag1.indexOf('第一章') === -1) issues.push('章节名不对: ' + tag1);
  const bgInfo = await page.evaluate(() => ({
    root: getComputedStyle(document.getElementById('readerRoot')).backgroundColor
  }));
  console.log('阅读背景(100% 透明):', bgInfo.root);
  if (!/rgba\(247, 241, 227, 0\)/.test(bgInfo.root)) issues.push('阅读视图背景未透明: ' + bgInfo.root);
  // 段间距：原文空行合并为段落分隔（不再单独占一行），非末段段落 padding-bottom = 20px
  const paraInfo = await page.evaluate(() => {
    const lns = Array.prototype.slice.call(document.querySelectorAll('#page .ln'));
    const first = lns[0];
    const last = lns[lns.length - 1];
    return {
      count: lns.length,
      emptyCount: lns.filter((el) => !el.textContent.trim()).length,
      firstPad: first ? getComputedStyle(first).paddingBottom : null,
      lastPad: last ? getComputedStyle(last).paddingBottom : null,
      gapVar: getComputedStyle(document.documentElement).getPropertyValue('--reader-para-gap').trim()
    };
  });
  console.log('段间距渲染:', JSON.stringify(paraInfo));
  if (paraInfo.count < 3) issues.push('页面未按段落块渲染');
  if (paraInfo.emptyCount !== 0) issues.push('原文空行不应再渲染成空白段落块: ' + paraInfo.emptyCount);
  if (paraInfo.firstPad !== '20px') issues.push('段间距未生效: ' + paraInfo.firstPad);
  if (paraInfo.lastPad !== '0px') issues.push('末段不应追加段间距: ' + paraInfo.lastPad);
  if (paraInfo.gapVar !== '20px') issues.push('--reader-para-gap 未生效: ' + paraInfo.gapVar);
  await shot('02-reader-embedded.png');

  // 键盘翻页：点击阅读区（默认左键下一页）→ 按 q（上一页）
  await page.click('#readerRoot', { position: { x: 60, y: 60 } });
  await page.waitForTimeout(150);
  const p2 = await page.$eval('#percent', (e) => e.textContent);
  await page.keyboard.press('q');
  await page.waitForTimeout(150);
  const p3 = await page.$eval('#percent', (e) => e.textContent);
  console.log('翻页:', p1, '->(点击)', p2, '->(q)', p3);
  if (p2 === p1) issues.push('鼠标左键翻页无效');
  if (p3 === p2) issues.push('自定义快捷键 q 翻页无效');

  // 退出阅读快捷键 x：按下立即关闭阅读器（预览里为关闭阅读卡片），随后重新打开继续测试
  await page.keyboard.press('x');
  await page.waitForTimeout(400);
  const closedByX = !(await page.evaluate(() => document.body.classList.contains('reading')));
  console.log('退出阅读快捷键 x 关闭阅读器:', closedByX);
  if (!closedByX) issues.push('退出阅读快捷键 x 未关闭阅读器');
  await page.click('.book-card:has(.book-title:text("摸鱼修仙传"))');
  await page.waitForSelector('#readerView:not(.hidden)');
  await page.waitForTimeout(400);

  // 快速隐藏：缩小为图标（无动画）→ 移回恢复
  await leaveReader();
  await page.waitForTimeout(900);
  const small = await readerBox();
  await shot('05-quickhide-icon.png');
  if (Math.round(small.w) !== 56 || Math.round(small.h) !== 56) issues.push('快速隐藏缩小失败: ' + small.w + 'x' + small.h);
  await enterReader();
  await page.waitForTimeout(700);
  const restored = await readerBox();
  console.log('快速隐藏图标:', Math.round(small.w) + 'x' + Math.round(small.h), '→ 恢复:', Math.round(restored.w) + 'x' + Math.round(restored.h));
  if (Math.round(restored.w) !== 520 || Math.round(restored.h) !== 380) issues.push('快速隐藏恢复失败: ' + restored.w + 'x' + restored.h);

  // ESC 退出阅读视图回到书架
  await closeReaderByEsc();
  if (await page.evaluate(() => document.body.classList.contains('reading'))) issues.push('ESC 未退出阅读视图');
  if (!(await page.isVisible('#shelfView'))) issues.push('退出阅读后书架未显示');

  // 右键 → 章节列表（每页 100 章）→ 跳转第三章
  await page.click('.book-card:has(.book-title:text("摸鱼修仙传"))', { button: 'right' });
  await page.waitForSelector('#ctxMenu:not(.hidden)');
  await shot('06-context-menu.png');
  await page.click('#ctxMenu .menu-item:has-text("章节列表")');
  await page.waitForSelector('.modal-chapter');
  await page.waitForTimeout(350);
  await shot('07-chapters.png');
  await page.click('.chapter-row[data-chapter-index="2"]');
  await page.waitForTimeout(700);
  const tag = await page.$eval('#chapterTag', (e) => e.textContent);
  console.log('章节跳转:', tag, await page.$eval('#percent', (e) => e.textContent));
  if (tag.indexOf('第三章') === -1) issues.push('章节跳转失败: ' + tag);

  // ESC → 右键 → 搜索跳转
  await closeReaderByEsc();
  await page.click('.book-card:has(.book-title:text("摸鱼修仙传"))', { button: 'right' });
  await page.click('#ctxMenu .menu-item:has-text("搜索跳转")');
  await page.waitForSelector('#searchJumpInput');
  await page.fill('#searchJumpInput', '摸鱼');
  await page.waitForTimeout(500);
  const hits = await page.$$eval('.search-result', (els) => els.length);
  await shot('08-search.png');
  console.log('搜索命中:', hits);
  if (!hits) issues.push('搜索跳转没有结果');
  await page.click('.search-result');
  await page.waitForTimeout(500);

  // 使用说明弹窗 + ESC 关闭（先回到书架）
  await closeReaderByEsc();
  await page.click('#fabHelp');
  await page.waitForSelector('.modal-help');
  await page.waitForTimeout(350);
  await shot('09-help.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  if (await page.$('.modal-help')) issues.push('ESC 未关闭使用说明弹窗');

  // 快速隐藏：缩成小图标 + 双击图标恢复；同时开启窗口移动；图标大小 80 + 自定义上传图标
  await openSettingsTab('function');
  await page.selectOption('[data-field="quickHide"]', 'icon-dblclick');
  await page.$eval('[data-field="windowMove"]', (el) => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.fill('[data-field="iconSize"]', '80');
  const iconChooserPromise = page.waitForEvent('filechooser');
  await page.click('[data-action="icon-upload"]');
  const iconChooser = await iconChooserPromise;
  await iconChooser.setFiles(path.join(ROOT, 'assets/logo-128.png'));
  await page.waitForTimeout(600);
  const iconPreviewSrc = await page.$eval('#iconPreview', (el) => el.getAttribute('src') || '');
  const iconHiddenVal = await page.$eval('input[data-field="customIcon"]', (el) => el.value || '');
  console.log('自定义图标上传:', iconPreviewSrc.slice(0, 32) + '...', 'len=' + iconHiddenVal.length);
  if (iconPreviewSrc.indexOf('data:image/') !== 0) issues.push('上传自定义图标后预览未更新为 dataURL');
  if (iconHiddenVal.indexOf('data:image/') !== 0) issues.push('customIcon 表单值未写入 dataURL');
  await page.click('[data-action="settings-save"]');
  await page.waitForTimeout(600);
  await page.click('.book-card:has(.book-title:text("摸鱼修仙传"))');
  await page.waitForSelector('#readerView:not(.hidden)');
  await page.waitForTimeout(400);
  // 窗口移动：按住拖动层中间拖动，卡片位置跟随移动
  const beforeMove = await readerBox();
  const mx = beforeMove.x + beforeMove.w / 2;
  const my = beforeMove.y + beforeMove.h / 2;
  await page.mouse.move(mx, my);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(mx + i * 8, my + i * 6, { steps: 2 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const afterMove = await readerBox();
  console.log('拖动窗口:', Math.round(beforeMove.x) + ',' + Math.round(beforeMove.y) + ' → ' + Math.round(afterMove.x) + ',' + Math.round(afterMove.y));
  if (Math.abs((afterMove.x - beforeMove.x) - 40) > 4 || Math.abs((afterMove.y - beforeMove.y) - 30) > 4) {
    issues.push('窗口移动拖拽无效: dx=' + (afterMove.x - beforeMove.x) + ' dy=' + (afterMove.y - beforeMove.y));
  }
  await leaveReader();
  await page.waitForTimeout(900);
  let b2 = await readerBox();
  const iconInfo = await page.evaluate(() => {
    const img = document.querySelector('#stealthIcon img');
    return { src: img ? (img.getAttribute('src') || '').slice(0, 22) : null, w: img ? getComputedStyle(img).width : null, h: img ? getComputedStyle(img).height : null };
  });
  console.log('缩小图标(80px 窗口):', Math.round(b2.w) + 'x' + Math.round(b2.h), JSON.stringify(iconInfo));
  if (Math.round(b2.w) !== 80 || Math.round(b2.h) !== 80) issues.push('icon-dblclick 未按 iconSize(80) 缩小: ' + b2.w + 'x' + b2.h);
  if (!iconInfo.src || iconInfo.src.indexOf('data:image/') !== 0) issues.push('缩小图标未使用自定义上传的图标: ' + iconInfo.src);
  if (iconInfo.w !== '45px' || iconInfo.h !== '45px') issues.push('图标显示尺寸未随 iconSize 缩放: ' + iconInfo.w + 'x' + iconInfo.h);
  await enterReader();
  await page.waitForTimeout(350);
  b2 = await readerBox();
  if (Math.round(b2.w) !== 80) issues.push('icon-dblclick 模式下 mouseenter 不应恢复');
  await page.mouse.dblclick(b2.x + b2.w / 2, b2.y + b2.h / 2);
  await page.waitForTimeout(800);
  b2 = await readerBox();
  console.log('双击图标恢复:', Math.round(b2.w) + 'x' + Math.round(b2.h));
  if (Math.round(b2.w) !== 520 || Math.round(b2.h) !== 380) issues.push('双击图标未恢复: ' + b2.w + 'x' + b2.h);

  // 拖拽右侧边缘把手调整阅读窗口大小（窗口移动开启时同样可用）
  const before = await readerBox();
  const hx = before.x + before.w - 3;
  const hy = before.y + before.h / 2;
  await page.mouse.move(hx, hy);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(hx + i * 10, hy, { steps: 2 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await readerBox();
  console.log('拖拽缩放:', Math.round(before.w) + '→' + Math.round(after.w), '高', Math.round(after.h));
  if (after.w - before.w < 40) issues.push('拖拽边缘缩放无效: ' + before.w + ' → ' + after.w);

  // 快速隐藏：完全隐藏（CSS 透明）+ 双击恢复
  await closeReaderByEsc();
  await openSettingsTab('function');
  await page.selectOption('[data-field="quickHide"]', 'hide-dblclick');
  await page.click('[data-action="settings-save"]');
  await page.waitForTimeout(600);
  await page.click('.book-card:has(.book-title:text("摸鱼修仙传"))');
  await page.waitForSelector('#readerView:not(.hidden)');
  await page.waitForTimeout(400);
  await leaveReader();
  await page.waitForTimeout(900);
  let op = await page.$eval('#readerRoot', (el) => getComputedStyle(el).opacity);
  if (op !== '0') {
    const dbg = await page.evaluate(() => ({ cls: document.body.className, st: window.MoyuReader.getState().stealth, qh: window.MoyuReader.getState().settings.quickHide, wm: window.MoyuReader.getState().settings.windowMove, active: window.MoyuReader.isActive() }));
    console.log('hide-dblclick debug:', JSON.stringify(dbg));
    issues.push('hide-dblclick 未隐藏: ' + op);
  }
  b2 = await readerBox();
  await page.mouse.dblclick(b2.x + b2.w / 2, b2.y + b2.h / 2);
  await page.waitForTimeout(500);
  op = await page.$eval('#readerRoot', (el) => getComputedStyle(el).opacity);
  console.log('双击窗口区域恢复 opacity:', op);
  if (op !== '1') issues.push('hide-dblclick 双击未恢复: ' + op);

  console.log(issues.length ? '\n存在问题:\n' + issues.join('\n') : '\nE2E 全部通过 ✓');
  await browser.close();
  server.close();
  if (issues.length) process.exit(1);
})().catch((e) => { console.error('E2E 运行失败:', e); process.exit(1); });
