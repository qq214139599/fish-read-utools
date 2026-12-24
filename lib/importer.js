'use strict';
/** 书籍导入：文件/缓冲区/URL -> 解析 -> 规范化 -> 落盘 -> 写入书架 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { normalizeText, splitChapters } = require('../js/shared/chapters.js');
const { parseTxt } = require('./parsers/txt.js');
const { parseEpub } = require('./parsers/epub.js');
const { parseMobi } = require('./parsers/mobi.js');

const SUPPORTED = ['txt', 'epub', 'mobi'];
const MAX_SIZE = 80 * 1024 * 1024;

function parseByExt(buf, ext, fileName) {
  if (ext === 'txt') return parseTxt(buf, fileName);
  if (ext === 'epub') return parseEpub(buf);
  if (ext === 'mobi') return parseMobi(buf, fileName);
  throw new Error('仅支持 txt、epub、mobi 格式');
}

function validChapters(chapters, text) {
  if (!Array.isArray(chapters) || !chapters.length) return null;
  const ok = chapters[0].start === 0 &&
    chapters[chapters.length - 1].end === text.length &&
    chapters.every((c, i) => c.end >= c.start && (i === 0 || c.start === chapters[i - 1].end));
  return ok ? chapters : null;
}

function saveCover(store, id, cover) {
  if (!cover || !cover.data || !cover.data.length) return null;
  let ext = String(cover.ext || '.jpg').toLowerCase();
  if (!/^\.(jpg|jpeg|png|gif|webp)$/.test(ext)) ext = '.jpg';
  if (ext === '.jpeg') ext = '.jpg';
  const rel = 'covers/' + id + ext;
  fs.writeFileSync(path.join(store.dataDir, rel), cover.data);
  return rel;
}

/**
 * 把已解析的内容写入磁盘并生成书籍记录
 */
function buildBook(store, parsed, { sourcePath, fileName, size, id }) {
  const text = parsed.format === 'txt' ? normalizeText(parsed.text) : parsed.text;
  if (!text || !text.trim()) throw new Error('未解析到正文内容');
  const chapters = validChapters(parsed.chapters, text) || splitChapters(text);
  const bookId = id || store.newId();
  const textRel = 'books/' + bookId + '.txt';
  const chaptersRel = 'books/' + bookId + '.json';
  fs.writeFileSync(path.join(store.dataDir, textRel), text, 'utf8');
  fs.writeFileSync(path.join(store.dataDir, chaptersRel), JSON.stringify(chapters), 'utf8');
  const coverRel = saveCover(store, bookId, parsed.cover);
  const fallbackTitle = (fileName || '未命名书籍').replace(/\.[^.]+$/, '').trim() || '未命名书籍';
  return {
    id: bookId,
    title: (parsed.title && parsed.title !== '未命名书籍' ? parsed.title : fallbackTitle).slice(0, 80),
    author: (parsed.author || '').slice(0, 40),
    format: parsed.format,
    sourcePath: sourcePath || '',
    fileName: fileName || '',
    size: size || text.length,
    encoding: parsed.encoding || '',
    textFile: textRel,
    chaptersFile: chaptersRel,
    coverFile: coverRel,
    charCount: text.length,
    chapterCount: chapters.length,
    category: '',
    addedAt: Date.now(),
    lastReadAt: 0,
    progress: { charOffset: 0, percent: 0, chapterIndex: 0, updatedAt: 0 }
  };
}

function importBuffer(store, buf, { ext, fileName, sourcePath, size }) {
  const parsed = parseByExt(buf, ext, fileName);
  const book = buildBook(store, parsed, { sourcePath, fileName, size: size || buf.length });
  store.addBook(book);
  return book;
}

/**
 * @returns {{duplicate?:boolean, book?:object}}
 */
function importFile(store, filePath, opts = {}) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  if (!SUPPORTED.includes(ext)) throw new Error('仅支持 txt、epub、mobi 格式');
  let stat;
  try { stat = fs.statSync(filePath); } catch (e) { throw new Error('文件不存在或无法读取：' + filePath); }
  if (!stat.isFile()) throw new Error('不是有效的文件：' + filePath);
  if (stat.size > MAX_SIZE) throw new Error('文件过大（超过 80MB）');
  if (!opts.force) {
    const exist = store.listBooks().find((b) => b.sourcePath === filePath);
    if (exist) return { duplicate: true, book: exist };
  }
  const buf = fs.readFileSync(filePath);
  const book = importBuffer(store, buf, { ext, fileName: path.basename(filePath), sourcePath: filePath, size: stat.size });
  return { book };
}

/** 修改本地路径：重新解析并替换正文，保留书架条目（进度重置） */
function replaceSource(store, id, filePath) {
  const old = store.getBook(id);
  if (!old) throw new Error('书籍不存在');
  const ext = path.extname(filePath).slice(1).toLowerCase();
  if (!SUPPORTED.includes(ext)) throw new Error('仅支持 txt、epub、mobi 格式');
  const stat = fs.statSync(filePath);
  if (stat.size > MAX_SIZE) throw new Error('文件过大（超过 80MB）');
  const parsed = parseByExt(fs.readFileSync(filePath), ext, path.basename(filePath));
  const text = parsed.format === 'txt' ? normalizeText(parsed.text) : parsed.text;
  if (!text || !text.trim()) throw new Error('未解析到正文内容');
  const chapters = validChapters(parsed.chapters, text) || splitChapters(text);

  // 清理旧缓存文件
  [old.textFile, old.chaptersFile, old.coverFile].filter(Boolean).forEach((rel) => {
    try { fs.unlinkSync(path.join(store.dataDir, rel)); } catch (e) { /* ignore */ }
  });
  const textRel = 'books/' + id + '.txt';
  const chaptersRel = 'books/' + id + '.json';
  fs.writeFileSync(path.join(store.dataDir, textRel), text, 'utf8');
  fs.writeFileSync(path.join(store.dataDir, chaptersRel), JSON.stringify(chapters), 'utf8');
  const coverRel = saveCover(store, id, parsed.cover);
  const fallbackTitle = path.basename(filePath).replace(/\.[^.]+$/, '');
  return store.updateBook(id, {
    title: (parsed.title && parsed.title !== '未命名书籍' ? parsed.title : fallbackTitle).slice(0, 80) || old.title,
    author: (parsed.author || '').slice(0, 40),
    format: parsed.format,
    sourcePath: filePath,
    fileName: path.basename(filePath),
    size: stat.size,
    encoding: parsed.encoding || '',
    textFile: textRel,
    chaptersFile: chaptersRel,
    coverFile: coverRel,
    charCount: text.length,
    chapterCount: chapters.length,
    progress: { charOffset: 0, percent: 0, chapterIndex: 0, updatedAt: 0 }
  });
}

/** 下载在线 TXT（跟随重定向、限制大小与超时） */
function download(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('网址格式不正确')); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new Error('仅支持 http/https 链接'));
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(u, { headers: { 'User-Agent': 'Mozilla/5.0 MoyuReaderReplica/1.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume();
        return download(new URL(res.headers.location, u).toString(), redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('下载失败，HTTP ' + res.statusCode));
      }
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > MAX_SIZE) {
          req.destroy();
          reject(new Error('文件过大（超过 80MB）'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => resolve({ buf: Buffer.concat(chunks), headers: res.headers }));
      res.on('error', reject);
    });
    req.setTimeout(20000, () => req.destroy(new Error('下载超时（20 秒）')));
    req.on('error', reject);
  });
}

async function importFromUrl(store, url) {
  const { buf, headers } = await download(String(url || '').trim());
  if (!buf.length) throw new Error('下载内容为空');
  let fileName = '在线书籍.txt';
  const cd = headers['content-disposition'];
  if (cd) {
    const m = cd.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
    if (m) { try { fileName = decodeURIComponent(m[1].replace(/"$/, '')); } catch (e) { /* ignore */ } }
  } else {
    try {
      const p = new URL(url).pathname;
      const base = decodeURIComponent(p.split('/').pop() || '');
      if (base) fileName = base;
    } catch (e) { /* ignore */ }
  }
  let ext = path.extname(fileName).slice(1).toLowerCase();
  if (!SUPPORTED.includes(ext)) {
    const ct = String(headers['content-type'] || '').toLowerCase();
    if (ct.includes('epub')) ext = 'epub';
    else if (ct.includes('mobi') || ct.includes('x-mobipocket')) ext = 'mobi';
    else { ext = 'txt'; if (!/\.[a-z0-9]+$/i.test(fileName)) fileName += '.txt'; }
  }
  return importBuffer(store, buf, { ext, fileName, sourcePath: String(url), size: buf.length });
}

module.exports = { importFile, importBuffer, replaceSource, importFromUrl, SUPPORTED };
