'use strict';
/** TXT 解析：编码探测（BOM / UTF-8 / GB18030 / UTF-16） */

function tryDecode(encoding, buf, fatal) {
  try {
    return new TextDecoder(encoding, { fatal: !!fatal }).decode(buf);
  } catch (e) {
    return null;
  }
}

/**
 * @param {Buffer} buf
 * @returns {{encoding:string, text:string}}
 */
function decodeBuffer(buf) {
  if (!buf || !buf.length) return { encoding: 'utf-8', text: '' };

  // 1) BOM
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { encoding: 'utf-8', text: buf.slice(3).toString('utf8') };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { encoding: 'utf-16le', text: tryDecode('utf-16le', buf.slice(2)) || '' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { encoding: 'utf-16be', text: tryDecode('utf-16be', buf.slice(2)) || '' };
  }

  // 2) 严格 UTF-8 校验
  const utf8 = tryDecode('utf-8', buf, true);
  if (utf8 !== null) return { encoding: 'utf-8', text: utf8 };

  // 3) 无 BOM 的 UTF-16（大量 0x00 字节）
  let zeros = 0;
  const sample = Math.min(buf.length, 4096);
  for (let i = 0; i < sample; i++) if (buf[i] === 0) zeros++;
  if (zeros / sample > 0.2) {
    const evenZeros = buf[0] === 0;
    const enc = evenZeros ? 'utf-16be' : 'utf-16le';
    const t = tryDecode(enc, buf);
    if (t && t.indexOf('\uFFFD') === -1) return { encoding: enc, text: t };
  }

  // 4) 简体中文常见编码 GBK / GB18030
  for (const enc of ['gb18030', 'gbk', 'big5']) {
    const t = tryDecode(enc, buf, true);
    if (t !== null) return { encoding: enc, text: t };
  }

  // 5) 兜底：宽松 UTF-8
  return { encoding: 'utf-8', text: buf.toString('utf8') };
}

/**
 * @param {Buffer} buf
 * @param {string} [fileName]
 */
function parseTxt(buf, fileName) {
  const { encoding, text } = decodeBuffer(buf);
  let title = (fileName || '').replace(/\.[^.]+$/, '').trim();
  // 书名常见格式：《书名》作者：xxx / 书名 作者：xxx
  let author = '';
  const m = title.match(/^《(.+?)》\s*(?:作者[:：]\s*(.+))?$/);
  if (m) {
    title = m[1].trim();
    author = (m[2] || '').trim();
  } else {
    const am = title.match(/^(.+?)\s*[（(【\[]?作者[:：]\s*(.+?)[)）】\]]?$/);
    if (am) {
      title = am[1].trim();
      author = am[2].trim();
    }
  }
  return { format: 'txt', title, author, text, encoding, cover: null };
}

module.exports = { decodeBuffer, parseTxt };
