'use strict';
/**
 * 打包脚本（零依赖）：
 *  1. 生成 dist/moyu-reader-replica-<version>.upx —— gzip 压缩的 Electron asar（uTools 旧版离线插件包格式）
 *  2. 生成 dist/moyu-reader-replica-<version>.zip —— 源码/浏览器预览包（可直接解压后用本地服务器打开 index.html）
 *
 * 说明：uTools 8 推荐的离线安装包是 .upxs（由 uTools 开发者工具加密并签名生成），
 * 本脚本无法生成带签名的 .upxs；.upx 为兼容格式，若你的 uTools 版本拒绝安装，请用开发者工具加载 plugin.json。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
const VERSION = pkg.version || '1.0.0';

// 打进 .upx 的运行时文件/目录（按顺序）
const RUNTIME_ENTRIES = [
  'plugin.json', 'preload.js', 'reader-preload.js',
  'index.html', 'reader.html',
  'css', 'js', 'lib', 'assets', 'samples'
];

function walk(abs, rel, out) {
  const stat = fs.statSync(abs);
  if (stat.isDirectory()) {
    fs.readdirSync(abs).sort().forEach((name) => {
      if (name === '.DS_Store' || name === 'screenshots') return;
      walk(path.join(abs, name), rel ? rel + '/' + name : name, out);
    });
  } else if (stat.isFile()) {
    out.push({ name: rel, data: fs.readFileSync(abs) });
  }
}

function collect(entries) {
  const files = [];
  entries.forEach((entry) => {
    const abs = path.join(ROOT, entry);
    if (!fs.existsSync(abs)) return;
    walk(abs, entry, files);
  });
  return files;
}

/** 生成 asar 归档（与 @electron/asar 布局一致：pickle 头 + JSON 清单 + 文件内容） */
function buildAsar(files) {
  const root = { files: {} };
  let offset = 0;
  files.forEach((f) => {
    const parts = f.name.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node.files[parts[i]]) node.files[parts[i]] = { files: {} };
      node = node.files[parts[i]];
    }
    node.files[parts[parts.length - 1]] = { size: f.data.length, offset: String(offset) };
    offset += f.data.length;
  });
  const jsonBuf = Buffer.from(JSON.stringify(root), 'utf8');
  const pad = (4 - ((16 + jsonBuf.length) % 4)) % 4;
  const headerSize = 8 + jsonBuf.length + pad; // base = 8 + headerSize = 16 + jsonLen + pad
  const head = Buffer.alloc(16 + jsonBuf.length + pad);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(headerSize, 4);
  head.writeUInt32LE(headerSize - 4, 8);
  head.writeUInt32LE(jsonBuf.length, 12);
  jsonBuf.copy(head, 16);
  return Buffer.concat([head].concat(files.map((f) => f.data)));
}

/* ------------------------------ ZIP（deflate） ------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  files.forEach((f) => {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const comp = zlib.deflateRawSync(f.data, { level: 9 });
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0x21, 12); // date (1980-01-01, 固定保证可复现)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, comp);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + comp.length;
  });
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat(localParts.concat([centralBuf, eocd]));
}

/* ------------------------------ 执行 ------------------------------ */

fs.mkdirSync(DIST, { recursive: true });

const runtimeFiles = collect(RUNTIME_ENTRIES);
const asar = buildAsar(runtimeFiles);
const upx = zlib.gzipSync(asar, { level: 9 });
const upxPath = path.join(DIST, 'moyu-reader-replica-' + VERSION + '.upx');
fs.writeFileSync(upxPath, upx);

// 源码包：运行时文件 + 测试 + 脚本 + README + package.json
const zipEntries = RUNTIME_ENTRIES.concat(['README.md', 'package.json', 'scripts', 'test']);
const zipFiles = collect(zipEntries);
const zip = buildZip(zipFiles);
const zipPath = path.join(DIST, 'moyu-reader-replica-' + VERSION + '.zip');
fs.writeFileSync(zipPath, zip);

// 回读校验 asar 结构
const check = zlib.gunzipSync(fs.readFileSync(upxPath));
const hs = check.readUInt32LE(4);
const js = check.readUInt32LE(12);
const header = JSON.parse(check.slice(16, 16 + js).toString('utf8'));
const base = 8 + hs;
const names = [];
(function walkTree(node, prefix) {
  Object.keys(node.files).forEach((k) => {
    const c = node.files[k];
    const p = prefix ? prefix + '/' + k : k;
    if (c.files) walkTree(c, p);
    else names.push(p);
  });
})(header, '');

console.log('运行时文件数：' + runtimeFiles.length + '，asar ' + (asar.length / 1024).toFixed(1) + ' KB');
console.log('✓ ' + path.relative(ROOT, upxPath) + '  (' + (upx.length / 1024).toFixed(1) + ' KB, ' + names.length + ' files, pluginName=' + pkg.pluginName + ' v' + VERSION + ')');
console.log('✓ ' + path.relative(ROOT, zipPath) + '  (' + (zip.length / 1024).toFixed(1) + ' KB, ' + zipFiles.length + ' files)');
if (base + names.reduce((sum, n) => sum, 0) > check.length) {
  console.error('asar 校验异常：文件偏移超出范围');
  process.exit(1);
}
