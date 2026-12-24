'use strict';
/** EPUB 解析：container.xml -> OPF(manifest/spine) -> 各章节 XHTML 转纯文本 */
const path = require('path');
const { readZip, getEntry } = require('../zip');
const { htmlToText, extractHtmlTitle, decodeEntities } = require('./html');

function parseAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(tag))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[3] !== undefined ? m[3] : m[4]);
  }
  return attrs;
}

function pickTitle(html, fallback) {
  const t = extractHtmlTitle(html);
  return t || fallback;
}

/**
 * @param {Buffer} buf
 * @returns {{format:'epub',title:string,author:string,text:string,chapters:{title:string,start:number,end:number}[],cover:{data:Buffer,ext:string}|null}}
 */
function parseEpub(buf) {
  const entries = readZip(buf);
  const containerBuf = getEntry(entries, 'META-INF/container.xml');
  if (!containerBuf) throw new Error('EPUB 缺少 META-INF/container.xml');
  const containerXml = containerBuf.toString('utf8');
  const rf = containerXml.match(/<rootfile\b[^>]*>/i);
  let opfPath = rf ? parseAttrs(rf[0])['full-path'] : '';
  if (!opfPath) {
    // 兜底：找任意 .opf
    for (const k of entries.keys()) if (/\.opf$/i.test(k)) { opfPath = k; break; }
  }
  if (!opfPath) throw new Error('EPUB 中未找到 OPF 文件');
  const opfBuf = getEntry(entries, opfPath);
  if (!opfBuf) throw new Error('EPUB 中未找到 OPF 文件：' + opfPath);
  const opf = opfBuf.toString('utf8').replace(/^\uFEFF/, '');

  // 元数据
  let title = '';
  let author = '';
  const tm = opf.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
  if (tm) title = decodeEntities(tm[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  const cm = opf.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
  if (cm) author = decodeEntities(cm[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

  // manifest
  const manifest = new Map();
  const itemRe = /<item\b[^>]*\/?>/gi;
  let im;
  while ((im = itemRe.exec(opf))) {
    const a = parseAttrs(im[0]);
    if (a.id && a.href) manifest.set(a.id, a);
  }
  // spine
  const spineIds = [];
  const refRe = /<itemref\b[^>]*\/?>/gi;
  let rm;
  while ((rm = refRe.exec(opf))) {
    const a = parseAttrs(rm[0]);
    if (a.idref) spineIds.push(a.idref);
  }

  const opfDir = path.posix.dirname(opfPath.replace(/\\/g, '/'));
  const resolve = (href) => {
    let h = String(href || '').split('#')[0];
    try { h = decodeURIComponent(h); } catch (e) { /* keep */ }
    return path.posix.normalize(path.posix.join(opfDir === '.' ? '' : opfDir, h)).replace(/^\.\//, '');
  };

  const sections = [];
  const pushItem = (item, idx) => {
    if (!item || !item.href) return;
    const full = resolve(item.href);
    const raw = getEntry(entries, full);
    if (!raw) return;
    const html = raw.toString('utf8').replace(/^\uFEFF/, '');
    const text = htmlToText(html);
    if (!text) return;
    sections.push({ title: pickTitle(html, '第 ' + (idx + 1) + ' 节'), text });
  };

  spineIds.forEach((id, i) => pushItem(manifest.get(id), i));
  if (!sections.length) {
    // 兜底：按文件名顺序读取所有 xhtml/html
    let i = 0;
    for (const [name, data] of entries) {
      if (/\.(x?html?|htm)$/i.test(name)) {
        const html = data.toString('utf8');
        const text = htmlToText(html);
        if (text) sections.push({ title: pickTitle(html, '第 ' + (++i) + ' 节'), text });
      }
    }
  }
  if (!sections.length) throw new Error('EPUB 中没有可读的正文内容');

  // 拼接为全文，同时记录章节偏移
  let text = '';
  const chapters = [];
  sections.forEach((sec, i) => {
    if (i > 0) text += '\n\n';
    const start = text.length;
    let body = sec.text;
    if (!body.startsWith(sec.title)) body = sec.title + '\n\n' + body;
    text += body;
    chapters.push({ title: sec.title.slice(0, 60), start, end: 0 });
  });
  for (let i = 0; i < chapters.length; i++) {
    chapters[i].end = i + 1 < chapters.length ? chapters[i + 1].start : text.length;
  }

  // 封面
  let cover = null;
  let coverItem = null;
  for (const item of manifest.values()) {
    if (/\bcover-image\b/i.test(item.properties || '')) { coverItem = item; break; }
  }
  if (!coverItem) {
    const mm = opf.match(/<meta\b[^>]*name\s*=\s*["']cover["'][^>]*>/i);
    if (mm) {
      const cid = parseAttrs(mm[0]).content;
      if (cid && manifest.has(cid)) coverItem = manifest.get(cid);
    }
  }
  if (coverItem) {
    const data = getEntry(entries, resolve(coverItem.href));
    if (data && data.length) {
      let ext = (path.posix.extname(coverItem.href || '') || '.jpg').toLowerCase();
      const mt = (coverItem['media-type'] || '').toLowerCase();
      if (mt.includes('png')) ext = '.png';
      else if (mt.includes('gif')) ext = '.gif';
      else if (mt.includes('webp')) ext = '.webp';
      else if (mt.includes('jpeg') || mt.includes('jpg')) ext = '.jpg';
      cover = { data, ext };
    }
  }

  return {
    format: 'epub',
    title: title || '未命名书籍',
    author,
    text,
    chapters,
    cover
  };
}

module.exports = { parseEpub };
