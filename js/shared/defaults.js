/**
 * 默认设置与选项常量（浏览器 / Node 通用，UMD）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MoyuDefaults = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_SETTINGS = {
    // 阅读器外观
    bgColor: '#f7f1e3',
    bgTransparency: 0, // 背景透明度 0 ~ 1：0 = 完全不透明，1 = 背景完全透明（只影响背景，文字始终不透明）
    fgColor: '#3d3a33',
    fontSize: 17,
    lineHeight: 1.9,
    paragraphSpacing: 8, // 段间距（px）：原文空行只作段落分隔（不再单独占一行），段间距控制段落之间的留白；0 为段落紧贴
    charsPerPage: 0, // 0 = 自动（按窗口尺寸）
    fontFamily: 'system',
    readerWidth: 520,
    readerHeight: 380,
    readerBounds: null, // {x,y,width,height} 上次窗口位置
    showPercent: true,
    showChapter: true,
    // 阅读器功能
    prevKeys: ['ArrowLeft'],
    nextKeys: ['ArrowRight'],
    prevChapterKeys: ['Shift+ArrowLeft'],
    nextChapterKeys: ['Shift+ArrowRight'],
    exitKeys: ['Escape'], // 退出阅读：在阅读器窗口按该键立即关闭阅读窗口（ESC 始终可用）
    windowMove: false,
    quickHide: 'off',
    hideDelay: 300,
    iconSize: 56, // 缩小为小图标时的窗口尺寸（px，32–128）
    customIcon: '', // 自定义小图标（data:image/...;base64 的 dataURL，空 = 使用默认小鱼图标）
    mousePage: 'lr',
    wheelPage: 'natural',
    wheelDelay: 600,
    autoPageSeconds: 0,
    // 其他
    alwaysOnTop: true,
    saveProgress: true,
    shelfView: 'grid' // 书架视图偏好：grid 网格 / list 列表（会被记住）
  };

  var QUICK_HIDE_OPTIONS = [
    { value: 'off', label: '关闭快速隐藏' },
    { value: 'hide', label: '鼠标移出完全隐藏窗口，移回重新显示' },
    { value: 'percent', label: '鼠标移出保留右下角百分比，移回重新显示' },
    { value: 'icon', label: '鼠标移出缩小为小图标，移回重新显示' },
    { value: 'icon-dblclick', label: '鼠标移出缩小为小图标，双击小图标重新显示' },
    { value: 'hide-dblclick', label: '鼠标移出完全隐藏，双击窗口区域重新显示' }
  ];

  var MOUSE_PAGE_OPTIONS = [
    { value: 'off', label: '关闭鼠标翻页' },
    { value: 'lr', label: '左键下一页，右键上一页' },
    { value: 'rl', label: '左键上一页，右键下一页' }
  ];

  var WHEEL_PAGE_OPTIONS = [
    { value: 'off', label: '关闭滚轮翻页' },
    { value: 'natural', label: '向前（上滚）上一页，向后（下滚）下一页' },
    { value: 'reverse', label: '向前（上滚）下一页，向后（下滚）上一页' }
  ];

  var FONT_OPTIONS = [
    { value: 'system', label: '系统默认' },
    { value: 'song', label: '宋体' },
    { value: 'hei', label: '黑体' },
    { value: 'kai', label: '楷体' },
    { value: 'mono', label: '等宽' }
  ];

  var FONT_STACKS = {
    system: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
    song: '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif',
    hei: '"Heiti SC", "STHeiti", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
    kai: '"Kaiti SC", "STKaiti", "KaiTi", "Noto Serif CJK SC", serif',
    mono: '"SF Mono", Menlo, Consolas, "PingFang SC", monospace'
  };

  var THEMES = [
    { name: '羊皮纸', bg: '#f7f1e3', fg: '#3d3a33' },
    { name: '纯白', bg: '#ffffff', fg: '#242424' },
    { name: '护眼绿', bg: '#cce8cf', fg: '#233b2a' },
    { name: '灰蓝', bg: '#e8edf2', fg: '#2f3b47' },
    { name: '便签黄', bg: '#fffbe6', fg: '#5c5a52' },
    { name: '夜间', bg: '#1f2023', fg: '#c8c8c8' }
  ];

  /** 把用户设置合并到默认值上，并做基础类型校正 */
  function normalizeSettings(input) {
    var out = {};
    var src = input && typeof input === 'object' ? input : {};
    // 兼容旧版本字段：bgOpacity（不透明度）→ bgTransparency（透明度）
    if (src.bgTransparency === undefined && typeof src.bgOpacity === 'number') {
      src = Object.assign({}, src, { bgTransparency: 1 - src.bgOpacity });
    }
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
      var dv = DEFAULT_SETTINGS[k];
      var v = src[k];
      if (v === undefined || v === null) {
        out[k] = Array.isArray(dv) ? dv.slice() : dv;
      } else if (Array.isArray(dv)) {
        out[k] = Array.isArray(v) ? v.filter(Boolean) : dv.slice();
      } else if (typeof dv === 'number') {
        var n = Number(v);
        out[k] = isFinite(n) ? n : dv;
      } else if (typeof dv === 'boolean') {
        out[k] = !!v;
      } else if (typeof dv === 'string') {
        out[k] = String(v);
      } else {
        out[k] = v;
      }
    });
    // 数值范围保护
    out.fontSize = Math.min(42, Math.max(11, out.fontSize));
    out.lineHeight = Math.min(3.2, Math.max(1.2, out.lineHeight));
    out.paragraphSpacing = Math.max(0, Math.min(60, Math.round(Number(out.paragraphSpacing) || 0)));
    out.charsPerPage = Math.max(0, Math.min(5000, Math.round(out.charsPerPage)));
    out.readerWidth = Math.max(260, Math.min(2400, Math.round(out.readerWidth)));
    out.readerHeight = Math.max(180, Math.min(1600, Math.round(out.readerHeight)));
    out.hideDelay = Math.max(0, Math.min(5000, Math.round(out.hideDelay)));
    out.iconSize = Math.min(128, Math.max(32, Math.round((Number(out.iconSize) || 56) / 4) * 4));
    if (typeof out.customIcon !== 'string' || out.customIcon.indexOf('data:image/') !== 0) out.customIcon = '';
    out.wheelDelay = Math.max(80, Math.min(3000, Math.round(out.wheelDelay)));
    out.autoPageSeconds = Math.max(0, Math.min(600, Number(out.autoPageSeconds) || 0));
    if (!/^#[0-9a-fA-F]{6}$/.test(out.bgColor)) out.bgColor = DEFAULT_SETTINGS.bgColor;
    if (!/^#[0-9a-fA-F]{6}$/.test(out.fgColor)) out.fgColor = DEFAULT_SETTINGS.fgColor;
    out.bgTransparency = Math.min(1, Math.max(0, Math.round((Number(out.bgTransparency) || 0) * 100) / 100));
    if (!FONT_STACKS[out.fontFamily]) out.fontFamily = 'system';
    if (out.shelfView !== 'list') out.shelfView = 'grid';
    return out;
  }

  /** #rrggbb + alpha -> rgba(r, g, b, a) */
  function hexToRgba(hex, alpha) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) h = 'f7f1e3';
    var a = Number(alpha);
    if (!isFinite(a)) a = 1;
    a = Math.min(1, Math.max(0, a));
    var r = parseInt(h.slice(0, 2), 16);
    var g = parseInt(h.slice(2, 4), 16);
    var b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + (Math.round(a * 1000) / 1000) + ')';
  }

  return {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    hexToRgba: hexToRgba,
    QUICK_HIDE_OPTIONS: QUICK_HIDE_OPTIONS,
    MOUSE_PAGE_OPTIONS: MOUSE_PAGE_OPTIONS,
    WHEEL_PAGE_OPTIONS: WHEEL_PAGE_OPTIONS,
    FONT_OPTIONS: FONT_OPTIONS,
    FONT_STACKS: FONT_STACKS,
    THEMES: THEMES,
    normalizeSettings: normalizeSettings
  };
});
