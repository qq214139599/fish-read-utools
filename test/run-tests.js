'use strict';
/** Node 侧核心逻辑测试：解析器 / 分章 / 搜索 / 存储 / 导入（不依赖 uTools） */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const C = require('../js/shared/chapters.js');
const D = require('../js/shared/defaults.js');
const { createStore } = require('../lib/store.js');
const importer = require('../lib/importer.js');
const { readZip } = require('../lib/zip.js');
const { parseEpub } = require('../lib/parsers/epub.js');
const { parseTxt, decodeBuffer } = require('../lib/parsers/txt.js');
const { parseMobi, palmdocDecompress } = require('../lib/parsers/mobi.js');

let passed = 0;
const pending = [];
function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      pending.push(r.then(() => {
        passed++;
        console.log('  ✓ ' + name);
      }, (e) => {
        console.error('  ✗ ' + name);
        console.error(e);
        process.exitCode = 1;
      }));
      return;
    }
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    console.error('  ✗ ' + name);
    console.error(e);
    process.exitCode = 1;
  }
}

function buildMobi({ text, title, author, drm }) {
  const html = Buffer.from('<html><body><p>' + text + '</p></body></html>', 'utf8');
  const textRecords = [];
  for (let i = 0; i < html.length; i += 4096) textRecords.push(html.slice(i, i + 4096));
  const mobiLen = 0xe8;
  const nameBuf = Buffer.from(title, 'utf8');
  const a = Buffer.from(author || '', 'utf8');
  const exthRec = Buffer.alloc(8 + a.length);
  exthRec.writeUInt32BE(100, 0);
  exthRec.writeUInt32BE(8 + a.length, 4);
  a.copy(exthRec, 8);
  const exthHead = Buffer.alloc(12);
  exthHead.write('EXTH', 0, 'latin1');
  exthHead.writeUInt32BE(12 + exthRec.length, 4);
  exthHead.writeUInt32BE(1, 8);
  const exth = Buffer.concat([exthHead, exthRec]);

  const rec0 = Buffer.alloc(16 + mobiLen + nameBuf.length + exth.length);
  rec0.writeUInt16BE(1, 0);
  rec0.writeUInt32BE(html.length, 4);
  rec0.writeUInt16BE(textRecords.length, 8);
  rec0.writeUInt16BE(4096, 10);
  rec0.writeUInt16BE(drm ? 1 : 0, 12);
  rec0.write('MOBI', 16, 'latin1');
  rec0.writeUInt32BE(mobiLen, 20);
  rec0.writeUInt32BE(65001, 28);
  const nameOffset = 16 + mobiLen + exth.length;
  rec0.writeUInt32BE(nameOffset, 84);
  rec0.writeUInt32BE(nameBuf.length, 88);
  rec0.writeUInt16BE(0, 16 + 0xe2);
  nameBuf.copy(rec0, nameOffset);
  exth.copy(rec0, 16 + mobiLen);

  const records = [rec0].concat(textRecords);
  const headerLen = 78 + records.length * 8 + 2;
  const header = Buffer.alloc(headerLen);
  Buffer.from(title, 'utf8').copy(header, 0, 0, 31);
  header.writeUInt16BE(records.length, 76);
  let offset = headerLen;
  records.forEach((r, i) => {
    header.writeUInt32BE(offset, 78 + i * 8);
    offset += r.length;
  });
  return Buffer.concat([header].concat(records));
}

console.log('\n[1] 分章与搜索');
test('splitChapters 识别章节并把短书名页并入第一章', () => {
  const text = fs.readFileSync(path.join(ROOT, 'samples/摸鱼修仙传.txt'), 'utf8');
  const ch = C.splitChapters(text);
  assert.strictEqual(ch.length, 6);
  assert.strictEqual(ch[0].title, '第一章 外门弟子');
  assert.strictEqual(ch[0].start, 0);
  assert.strictEqual(ch[ch.length - 1].end, text.length);
  for (let i = 1; i < ch.length; i++) assert.strictEqual(ch[i].start, ch[i - 1].end);
});
test('splitChapters 无章节标题时返回全文', () => {
  const ch = C.splitChapters('只是一段没有章节的文字。\n第二行。');
  assert.strictEqual(ch.length, 1);
  assert.strictEqual(ch[0].title, '全文');
});
test('长前缀单独成为开篇', () => {
  const head = '这是一段很长的序言内容，'.repeat(5) + '\n\n';
  const text = head + '第一章 起点\n\n正文正文。\n';
  const ch = C.splitChapters(text);
  assert.strictEqual(ch[0].title, '开篇');
  assert.strictEqual(ch[1].title, '第一章 起点');
});
test('searchText 命中位置、章节与片段', () => {
  const text = fs.readFileSync(path.join(ROOT, 'samples/摸鱼修仙传.txt'), 'utf8');
  const ch = C.splitChapters(text);
  const hits = C.searchText(text, '摸鱼', ch, 50);
  assert.ok(hits.length >= 5);
  hits.forEach((h) => {
    assert.strictEqual(text.slice(h.offset, h.offset + h.match.length), h.match);
    assert.strictEqual(ch[h.chapterIndex].start <= h.offset && h.offset < ch[h.chapterIndex].end, true);
  });
  assert.strictEqual(C.searchText(text, '', ch).length, 0);
});

console.log('\n[2] TXT 编码');
test('UTF-8（含 BOM）解析', () => {
  const buf = fs.readFileSync(path.join(__dirname, 'fixtures/utf8.txt'));
  const r = parseTxt(buf, '《旧时光》作者：张三.txt');
  assert.strictEqual(r.encoding, 'utf-8');
  assert.strictEqual(r.title, '旧时光');
  assert.strictEqual(r.author, '张三');
  assert.ok(r.text.includes('GBK 编码的正文'));
});
test('GBK 自动识别', () => {
  const buf = fs.readFileSync(path.join(__dirname, 'fixtures/gbk.txt'));
  const r = parseTxt(buf, '《旧时光》作者：张三.txt');
  assert.ok(['gbk', 'gb18030'].includes(r.encoding));
  assert.ok(r.text.includes('GBK 编码的正文'));
  assert.strictEqual(r.author, '张三');
});
test('UTF-16LE 解码', () => {
  const s = '第一章 你好\n\n世界';
  const b = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
  const r = decodeBuffer(b);
  assert.strictEqual(r.encoding, 'utf-16le');
  assert.strictEqual(r.text, s);
});

console.log('\n[3] EPUB 解析');
test('readZip + parseEpub 提取元数据/章节/封面', () => {
  const buf = fs.readFileSync(path.join(__dirname, 'fixtures/sample.epub'));
  const entries = readZip(buf);
  assert.ok(entries.has('META-INF/container.xml'));
  const r = parseEpub(buf);
  assert.strictEqual(r.title, '测试之书');
  assert.strictEqual(r.author, '测试作者');
  assert.strictEqual(r.chapters.length, 2);
  assert.strictEqual(r.chapters[0].title, '第一章 初见');
  assert.strictEqual(r.chapters[1].title, '第二章 再会');
  assert.ok(r.text.includes('“引号”与&符号都要正确解码'));
  assert.ok(r.text.includes('第二章正文，包含 空格与'));
  assert.ok(r.cover && r.cover.data.length > 10 && r.cover.ext === '.png');
  assert.strictEqual(r.chapters[1].start, r.chapters[0].end);
  assert.strictEqual(r.chapters[1].end, r.text.length);
});

console.log('\n[4] MOBI 解析');
test('PalmDOC 解压：字面量 / 空格+字符 / 回指复制', () => {
  const input = Buffer.from([3, 0x41, 0x42, 0x43, 0x80, 24, 0xc1]);
  assert.strictEqual(palmdocDecompress(input).toString('latin1'), 'ABCABC A');
});
test('无 DRM MOBI：标题/作者/正文', () => {
  const buf = buildMobi({ text: '第一章 起风了\n\n这是一段MOBI正文。', title: '风起', author: '测试作者' });
  const r = parseMobi(buf, 'wind.mobi');
  assert.strictEqual(r.format, 'mobi');
  assert.strictEqual(r.title, '风起');
  assert.strictEqual(r.author, '测试作者');
  assert.ok(r.text.includes('这是一段MOBI正文'));
});
test('DRM MOBI 抛出友好错误', () => {
  const buf = buildMobi({ text: 'x', title: '加密书', drm: true });
  assert.throws(() => parseMobi(buf, 'drm.mobi'), /DRM/);
});

console.log('\n[5] 存储与导入');
test('导入 TXT/EPUB/MOBI -> 列表 -> 进度 -> 重设路径 -> 删除', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moyu-store-'));
  const store = createStore(dir);

  const r1 = importer.importFile(store, path.join(ROOT, 'samples/摸鱼修仙传.txt'));
  assert.ok(r1.book && !r1.duplicate);
  const dup = importer.importFile(store, path.join(ROOT, 'samples/摸鱼修仙传.txt'));
  assert.strictEqual(dup.duplicate, true);

  const r2 = importer.importFile(store, path.join(__dirname, 'fixtures/sample.epub'));
  assert.strictEqual(r2.book.format, 'epub');
  assert.strictEqual(r2.book.title, '测试之书');
  assert.ok(r2.book.coverFile && fs.existsSync(path.join(dir, r2.book.coverFile)));

  const mobiPath = path.join(dir, 'wind.mobi');
  fs.writeFileSync(mobiPath, buildMobi({ text: '第一章 风\n\nMOBI 导入测试正文。', title: '风起', author: '某人' }));
  const r3 = importer.importFile(store, mobiPath);
  assert.strictEqual(r3.book.format, 'mobi');
  assert.strictEqual(r3.book.title, '风起');
  assert.strictEqual(store.listBooks().length, 3);

  const payload = store.getReaderPayload(r2.book.id);
  assert.ok(payload.text.includes('第一章 初见'));
  assert.strictEqual(payload.chapters.length, 2);

  store.updateProgress(r2.book.id, { charOffset: 10, chapterIndex: 0 });
  const b = store.getBook(r2.book.id);
  assert.ok(b.progress.percent > 0 && b.lastReadAt > 0);

  // 修改本地路径（用 GBK 文件替换）
  const replaced = importer.replaceSource(store, r2.book.id, path.join(__dirname, 'fixtures/gbk.txt'));
  assert.strictEqual(replaced.format, 'txt');
  assert.strictEqual(replaced.progress.charOffset, 0);
  assert.ok(store.readText(r2.book.id).includes('GBK 编码的正文'));

  // 设置
  const s = store.saveSettings({ fontSize: 22, quickHide: 'icon', bgColor: '#000000' });
  assert.strictEqual(s.fontSize, 22);
  assert.strictEqual(store.getSettings().quickHide, 'icon');

  // 删除
  assert.strictEqual(store.removeBook(r3.book.id), true);
  assert.strictEqual(store.listBooks().length, 2);
  assert.ok(!store.getBook(r3.book.id));
  fs.rmSync(dir, { recursive: true, force: true });
});
test('URL 导入校验非法链接', async () => {
  // 同步测试仅覆盖 importFromUrl 的参数校验（异步 Promise 由调用方处理）
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moyu-store2-'));
  const store = createStore(dir);
  let err = null;
  await importer.importFromUrl(store, 'ftp://example.com/a.txt').catch((e) => { err = e; });
  assert.ok(err && /http/.test(err.message));
  fs.rmSync(dir, { recursive: true, force: true });
});

console.log('\n[6] 设置规范化');
test('normalizeSettings 合并默认值并限制范围', () => {
  const s = D.normalizeSettings({ fontSize: 999, lineHeight: 0.1, quickHide: 'icon', prevKeys: [] });
  assert.strictEqual(s.fontSize, 42);
  assert.strictEqual(s.lineHeight, 1.2);
  assert.strictEqual(s.quickHide, 'icon');
  assert.deepStrictEqual(s.prevKeys, []);
  assert.strictEqual(s.bgColor, D.DEFAULT_SETTINGS.bgColor);
  assert.strictEqual(D.normalizeSettings(null).fontSize, 17);
});
test('背景透明度（0=不透明，1=全透明）规范化、旧字段迁移与 hexToRgba', () => {
  assert.strictEqual(D.hexToRgba('#f7f1e3', 0.5), 'rgba(247, 241, 227, 0.5)');
  assert.strictEqual(D.hexToRgba('#fff', 1), 'rgba(255, 255, 255, 1)');
  assert.strictEqual(D.hexToRgba('#fff', 0), 'rgba(255, 255, 255, 0)');
  assert.strictEqual(D.normalizeSettings({}).bgTransparency, 0);
  assert.strictEqual(D.normalizeSettings({ bgTransparency: 2 }).bgTransparency, 1);
  assert.strictEqual(D.normalizeSettings({ bgTransparency: -1 }).bgTransparency, 0);
  assert.strictEqual(D.normalizeSettings({ bgTransparency: 0.65 }).bgTransparency, 0.65);
  // 旧版本 bgOpacity=1（不透明）→ 新 bgTransparency=0；bgOpacity=0.3 → bgTransparency=0.7
  assert.strictEqual(D.normalizeSettings({ bgOpacity: 1 }).bgTransparency, 0);
  assert.strictEqual(D.normalizeSettings({ bgOpacity: 0.3 }).bgTransparency, 0.7);
  assert.strictEqual('bgOpacity' in D.normalizeSettings({ bgOpacity: 0.3 }), false);
});
test('段间距 paragraphSpacing 与退出阅读快捷键 exitKeys 规范化', () => {
  const s0 = D.normalizeSettings({});
  assert.strictEqual(s0.paragraphSpacing, 8, '段间距默认 8px');
  assert.deepStrictEqual(s0.exitKeys, ['Escape']);
  assert.strictEqual(D.normalizeSettings({ paragraphSpacing: 999 }).paragraphSpacing, 60);
  assert.strictEqual(D.normalizeSettings({ paragraphSpacing: -5 }).paragraphSpacing, 0);
  assert.strictEqual(D.normalizeSettings({ paragraphSpacing: 18.6 }).paragraphSpacing, 19);
  assert.deepStrictEqual(D.normalizeSettings({ exitKeys: ['x'] }).exitKeys, ['x']);
  assert.deepStrictEqual(D.normalizeSettings({ exitKeys: [] }).exitKeys, []);
});
test('小图标 iconSize / customIcon 规范化', () => {
  const s0 = D.normalizeSettings({});
  assert.strictEqual(s0.iconSize, 56, '默认图标尺寸 56px');
  assert.strictEqual(s0.customIcon, '');
  assert.strictEqual(D.normalizeSettings({ iconSize: 10 }).iconSize, 32, '最小 32');
  assert.strictEqual(D.normalizeSettings({ iconSize: 999 }).iconSize, 128, '最大 128');
  assert.strictEqual(D.normalizeSettings({ iconSize: 81 }).iconSize, 80, '按 4px 取整');
  assert.strictEqual(D.normalizeSettings({ customIcon: 'http://evil/x.png' }).customIcon, '', '非 dataURL 自定义图标被丢弃');
  assert.strictEqual(D.normalizeSettings({ customIcon: 'data:image/png;base64,AAAA' }).customIcon, 'data:image/png;base64,AAAA');
});
test('书架视图偏好 shelfView 规范化', () => {
  assert.strictEqual(D.normalizeSettings({}).shelfView, 'grid');
  assert.strictEqual(D.normalizeSettings({ shelfView: 'list' }).shelfView, 'list');
  assert.strictEqual(D.normalizeSettings({ shelfView: 'xxx' }).shelfView, 'grid');
});

Promise.all(pending).then(() => {
  console.log('\n共通过 ' + passed + ' 项测试' + (process.exitCode ? '（存在失败项）' : ''));
});
