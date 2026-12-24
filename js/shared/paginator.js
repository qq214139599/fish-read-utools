/**
 * 按页分页引擎（浏览器端）
 * 思路：
 *  1. 把每章切成 <=2400 字的“块”（避免整本大书一次性测量）
 *  2. 每块按需分页：用隐藏的测量元素做二分查找，找出当前窗口/字号下能放下的最大字符数
 *  3. 每页对应 [start, end) 字符区间，因此章节跳转、搜索跳转、进度保存都能精确到字符
 * 依赖：一个与正文排版一致的隐藏测量元素 measureEl（width/height 由 layout 提供）
 */
(function (root) {
  'use strict';

  var BLOCK_SIZE = 2400;

  function Paginator(text, chapters, measureEl, measureRenderer) {
    this.text = text || '';
    this.chapters = chapters && chapters.length ? chapters : [{ title: '全文', start: 0, end: this.text.length }];
    this.measureEl = measureEl;
    // 可选的测量渲染器：fill(el, text)。页面按段落块渲染（支持段间距）时，测量元素必须用同样的结构
    this.measureRenderer = typeof measureRenderer === 'function' ? measureRenderer : null;
    this.layout = { width: 300, height: 300, charsPerPage: 0 };
    this.blocks = [];
    this.chapterBlocks = [];
    this.cache = new Map();
    this._buildBlocks();
  }

  Paginator.prototype._buildBlocks = function () {
    var text = this.text;
    for (var ci = 0; ci < this.chapters.length; ci++) {
      var ch = this.chapters[ci];
      var start = Math.max(0, Math.min(text.length, ch.start));
      var end = Math.max(start, Math.min(text.length, ch.end));
      var first = this.blocks.length;
      while (start < end) {
        var cut = Math.min(start + BLOCK_SIZE, end);
        if (cut < end) {
          var nl = text.lastIndexOf('\n', cut);
          if (nl > start + Math.floor(BLOCK_SIZE * 0.5)) cut = nl + 1;
        }
        this.blocks.push({ chapterIndex: ci, start: start, end: cut, text: text.slice(start, cut) });
        start = cut;
      }
      this.chapterBlocks.push({ blockStart: first, blockEnd: Math.max(first, this.blocks.length - 1) });
    }
    if (!this.blocks.length) {
      this.blocks.push({ chapterIndex: 0, start: 0, end: 0, text: '' });
      this.chapterBlocks.push({ blockStart: 0, blockEnd: 0 });
    }
  };

  /** 更新排版参数（窗口尺寸/字号等变化后需 clearCache 并重新定位） */
  Paginator.prototype.setLayout = function (layout) {
    this.layout = Object.assign({}, this.layout, layout || {});
    var m = this.measureEl;
    if (m) {
      m.style.width = this.layout.width + 'px';
    }
  };

  Paginator.prototype.clearCache = function () {
    this.cache.clear();
  };

  Paginator.prototype._fits = function (str) {
    var m = this.measureEl;
    if (!m) return true;
    if (this.measureRenderer) this.measureRenderer(m, str);
    else m.textContent = str;
    // 用 scrollHeight 判断是否超出可视高度
    return m.scrollHeight <= this.layout.height + 1;
  };

  /** 对某一块做分页，返回 [{start,end}]（相对块起点） */
  Paginator.prototype._paginateBlock = function (bi) {
    if (this.cache.has(bi)) return this.cache.get(bi);
    var block = this.blocks[bi];
    var text = block.text;
    var pages = [];
    if (text && this.layout.height > 0 && this.layout.width > 0) {
      var len = text.length;
      var pos = 0;
      var cap = this.layout.charsPerPage > 0 ? this.layout.charsPerPage : len;
      var guard = 0;
      while (pos < len && guard++ < 200000) {
        var maxEnd = Math.min(len, pos + cap);
        var end;
        if (this._fits(text.slice(pos, maxEnd))) {
          end = maxEnd;
        } else {
          var lo = pos + 1;
          var hi = maxEnd;
          // 二分：lo 能放下，hi 放不下
          while (lo < hi) {
            var mid = Math.ceil((lo + hi) / 2);
            if (this._fits(text.slice(pos, mid))) lo = mid;
            else hi = mid - 1;
          }
          end = lo;
        }
        pages.push({ start: pos, end: end });
        // 下一页跳过开头的换行，避免页首出现空行
        var next = end;
        while (next < len && text[next] === '\n') next++;
        if (next === pos) next = end; // 防御：避免死循环
        pos = next;
      }
    }
    this.cache.set(bi, pages);
    return pages;
  };

  Paginator.prototype.pageCount = function (bi) {
    return this._paginateBlock(bi).length;
  };

  /** 找到某块的第一页 / 最后一页 */
  Paginator.prototype._firstNonEmptyFrom = function (bi, forward) {
    var i = bi;
    while (i >= 0 && i < this.blocks.length) {
      if (this._paginateBlock(i).length > 0) return i;
      i += forward ? 1 : -1;
    }
    return -1;
  };

  /**
   * 按全局字符偏移定位到页
   * @returns {{blockIndex:number,pageIndex:number}|null}
   */
  Paginator.prototype.locate = function (offset) {
    var off = Math.max(0, Math.min(this.text.length, Number(offset) || 0));
    var lo = 0, hi = this.blocks.length - 1, bi = 0;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (this.blocks[mid].start <= off) { bi = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    // 如果该块为空，向后找有内容的块
    if (this._paginateBlock(bi).length === 0) {
      var nb = this._firstNonEmptyFrom(bi + 1, true);
      if (nb === -1) nb = this._firstNonEmptyFrom(bi - 1, false);
      if (nb === -1) return null;
      return { blockIndex: nb, pageIndex: 0 };
    }
    var block = this.blocks[bi];
    var pages = this._paginateBlock(bi);
    var local = off - block.start;
    for (var p = 0; p < pages.length; p++) {
      if (local < pages[p].end || p === pages.length - 1) {
        return { blockIndex: bi, pageIndex: p };
      }
    }
    return { blockIndex: bi, pageIndex: pages.length - 1 };
  };

  Paginator.prototype.next = function (blockIndex, pageIndex) {
    var pages = this._paginateBlock(blockIndex);
    if (pageIndex + 1 < pages.length) return { blockIndex: blockIndex, pageIndex: pageIndex + 1 };
    var nb = this._firstNonEmptyFrom(blockIndex + 1, true);
    return nb === -1 ? null : { blockIndex: nb, pageIndex: 0 };
  };

  Paginator.prototype.prev = function (blockIndex, pageIndex) {
    if (pageIndex > 0) return { blockIndex: blockIndex, pageIndex: pageIndex - 1 };
    var pb = this._firstNonEmptyFrom(blockIndex - 1, false);
    if (pb === -1) return null;
    return { blockIndex: pb, pageIndex: this._paginateBlock(pb).length - 1 };
  };

  /** 某章的第一页位置 */
  Paginator.prototype.firstPageOfChapter = function (chapterIndex) {
    if (chapterIndex < 0 || chapterIndex >= this.chapterBlocks.length) return null;
    var cb = this.chapterBlocks[chapterIndex];
    for (var bi = cb.blockStart; bi <= cb.blockEnd; bi++) {
      if (this._paginateBlock(bi).length > 0) return { blockIndex: bi, pageIndex: 0 };
    }
    // 该章为空：尝试后续章节
    var nb = this._firstNonEmptyFrom(cb.blockEnd + 1, true);
    return nb === -1 ? null : { blockIndex: nb, pageIndex: 0 };
  };

  /** 当前页信息 */
  Paginator.prototype.pageInfo = function (blockIndex, pageIndex) {
    var block = this.blocks[blockIndex];
    var pages = this._paginateBlock(blockIndex);
    var page = pages[pageIndex] || pages[pages.length - 1] || { start: 0, end: 0 };
    var ch = this.chapters[block.chapterIndex] || { title: '', start: 0, end: this.text.length };
    var globalStart = block.start + page.start;
    var globalEnd = block.start + page.end;
    var total = Math.max(1, this.text.length);
    return {
      text: block.text.slice(page.start, page.end),
      globalStart: globalStart,
      globalEnd: globalEnd,
      chapterIndex: block.chapterIndex,
      chapterTitle: ch.title || '',
      chapterStart: ch.start,
      chapterEnd: ch.end,
      percent: Math.max(0, Math.min(1, globalStart / total)),
      chapterPercent: ch.end > ch.start ? Math.max(0, Math.min(1, (globalStart - ch.start) / (ch.end - ch.start))) : 0
    };
  };

  root.MoyuPaginator = Paginator;
})(typeof self !== 'undefined' ? self : this);
