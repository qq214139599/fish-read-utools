'use strict';
/** HTML → 纯文本 的轻量转换（用于 EPUB / MOBI） */

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ',
  thinsp: ' ', shy: '', hellip: '…', mdash: '—', ndash: '–', middot: '·', bull: '•',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  copy: '©', reg: '®', trade: '™', deg: '°', plusmn: '±', times: '×', divide: '÷',
  sect: '§', para: '¶', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³'
};

function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]{1,15});/g, (m, ent) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      if (!isFinite(code) || code <= 0 || code > 0x10ffff) return '';
      try { return String.fromCodePoint(code); } catch (e) { return ''; }
    }
    const v = NAMED[ent.toLowerCase()];
    return v !== undefined ? v : m;
  });
}

/**
 * 将 HTML/XHTML 转为纯文本
 * @param {string} html
 * @returns {string}
 */
function htmlToText(html) {
  if (!html) return '';
  let s = String(html);
  // 去掉 head / script / style / 注释 / SVG
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(head|script|style|svg|noscript)[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  // 段落类标签换行
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote|pre|table|ul|ol|dd|dt|figcaption)\s*>/gi, '\n');
  s = s.replace(/<(p|div|section|article|li|h[1-6]|tr|blockquote|pre|table|ul|ol|hr)\b[^>]*>/gi, '\n');
  // 去掉剩余标签
  s = s.replace(/<[^>]+>/g, '');
  // 解码实体（&nbsp; 先转普通空格）
  s = decodeEntities(s).replace(/\u00a0/g, ' ');
  // 行内空白整理
  s = s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s;
}

/** 从 HTML 中取第一个 h1/h2/h3 或 <title> 作为标题 */
function extractHtmlTitle(html) {
  if (!html) return '';
  let m = String(html).match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]\s*>/i);
  if (m) {
    const t = decodeEntities(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (t) return t.slice(0, 60);
  }
  m = String(html).match(/<title[^>]*>([\s\S]*?)<\/title\s*>/i);
  if (m) {
    const t = decodeEntities(m[1]).replace(/\s+/g, ' ').trim();
    if (t) return t.slice(0, 60);
  }
  return '';
}

module.exports = { decodeEntities, htmlToText, extractHtmlTitle };
