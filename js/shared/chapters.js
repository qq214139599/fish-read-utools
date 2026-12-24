/**
 * 文本分章与全文搜索（浏览器 / Node 通用，UMD）
 * 浏览器：window.MoyuChapters；Node：require('./js/shared/chapters.js')
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MoyuChapters = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 常见章节标题：第X章/回/卷/节/部/篇/集/话、Chapter N、序章/楔子/番外 等
  var CHAPTER_RE = /^(?:(?:正文|VIP|vip)\s*)?(?:第\s*[0-9零一二三四五六七八九十百千万两〇]{1,12}\s*[章回卷节部篇集话]|(?:Chapter|CHAPTER|Ch\.)\s*\d{1,4}|卷[0-9零一二三四五六七八九十百千]{1,6}(?=[\s:：、.\-—]|$)|序章|楔子|引子|前言|尾声|终章|后记|番外[^\n]{0,12})[\s:：、.．\-—]*[^\n]{0,40}$/;
  var SENTENCE_PUNCT = /[。！？；]/;

  function isChapterTitle(line) {
    if (!line) return false;
    if (line.length > 46) return false;
    if (SENTENCE_PUNCT.test(line)) return false;
    return CHAPTER_RE.test(line);
  }

  /** 统一换行、去掉 BOM 与不可见字符、压缩多余空行 */
  function normalizeText(text) {
    if (!text) return '';
    return String(text)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/[\u200b-\u200d\u2060]/g, '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\s+/, '')
      .replace(/\s+$/, '');
  }

  /**
   * 按行扫描章节标题
   * @returns {{title:string,start:number,end:number}[]} 始终覆盖全文
   */
  function splitChapters(text) {
    var chapters = [];
    if (!text) return [{ title: '全文', start: 0, end: 0 }];

    var pos = 0;
    var len = text.length;
    while (pos < len) {
      var nl = text.indexOf('\n', pos);
      if (nl === -1) nl = len;
      // 只检查可能成为标题的短行，长行直接跳过
      if (nl - pos <= 52) {
        var t = text.slice(pos, nl).trim();
        if (t && isChapterTitle(t)) {
          chapters.push({ title: t.slice(0, 60), start: pos });
        }
      }
      pos = nl + 1;
    }

    if (!chapters.length) {
      return [{ title: '全文', start: 0, end: len }];
    }
    // 第一章之前的内容：若只是书名/作者等短信息则并入第一章，否则单独作为“开篇”
    if (chapters[0].start > 0) {
      var head = text.slice(0, chapters[0].start).trim();
      if (head && head.length > 40) {
        chapters.unshift({ title: '开篇', start: 0 });
      } else {
        chapters[0].start = 0;
      }
    }
    for (var i = 0; i < chapters.length; i++) {
      chapters[i].end = i + 1 < chapters.length ? chapters[i + 1].start : len;
    }
    return chapters;
  }

  /** 二分查找 offset 所在章节 */
  function findChapterIndex(chapters, offset) {
    var lo = 0, hi = chapters.length - 1, ans = 0;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (chapters[mid].start <= offset) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }

  /**
   * 全文搜索（不区分大小写）
   * @returns {{offset:number,chapterIndex:number,chapterTitle:string,before:string,match:string,after:string,percent:number}[]}
   */
  function searchText(text, keyword, chapters, limit) {
    var out = [];
    var kw = String(keyword || '');
    if (!kw || !text) return out;
    limit = limit || 300;
    var lowerText = text.toLowerCase();
    var lowerKw = kw.toLowerCase();
    var klen = kw.length;
    var from = 0;
    while (out.length < limit) {
      var idx = lowerText.indexOf(lowerKw, from);
      if (idx === -1) break;
      var ci = findChapterIndex(chapters, idx);
      var chStart = chapters[ci].start;
      out.push({
        offset: idx,
        chapterIndex: ci,
        chapterTitle: chapters[ci].title,
        before: text.slice(Math.max(chStart, idx - 18), idx).replace(/\s+/g, ' '),
        match: text.slice(idx, idx + klen),
        after: text.slice(idx + klen, Math.min(chapters[ci].end, idx + klen + 26)).replace(/\s+/g, ' '),
        percent: text.length ? idx / text.length : 0
      });
      from = idx + Math.max(1, klen);
    }
    return out;
  }

  return {
    isChapterTitle: isChapterTitle,
    normalizeText: normalizeText,
    splitChapters: splitChapters,
    findChapterIndex: findChapterIndex,
    searchText: searchText
  };
});
