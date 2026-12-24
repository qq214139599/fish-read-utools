/**
 * 快捷键组合的捕获与格式化（浏览器 / Node 通用，UMD）
 * 组合格式示例：Command+ArrowLeft、Shift+ArrowLeft、q、Option+;
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MoyuKeys = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CODE_MAP = {
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
    BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`',
    Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete',
    Escape: 'Escape', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown'
  };

  function keyName(e) {
    var code = e.code || '';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad[0-9]$/.test(code)) return 'Numpad' + code.slice(6);
    if (CODE_MAP[code]) return CODE_MAP[code];
    if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    if (e.key === ' ') return 'Space';
    if (e.key === 'Esc') return 'Escape';
    if (e.key && e.key.length === 1) return e.key.toLowerCase();
    return e.key || '';
  }

  function comboFromEvent(e) {
    var key = keyName(e);
    if (!key || key === 'Meta' || key === 'Control' || key === 'Alt' || key === 'Shift') return '';
    var mods = [];
    if (e.metaKey) mods.push('Command');
    if (e.ctrlKey) mods.push('Control');
    if (e.altKey) mods.push('Option');
    if (e.shiftKey) mods.push('Shift');
    return mods.concat([key]).join('+');
  }

  /** 用于界面展示的符号化文本 */
  function comboLabel(combo) {
    if (!combo) return '';
    return String(combo)
      .replace(/\bCommand\b/g, '⌘')
      .replace(/\bControl\b/g, '⌃')
      .replace(/\bOption\b/g, '⌥')
      .replace(/\bShift\b/g, '⇧')
      .replace(/ArrowLeft/g, '←')
      .replace(/ArrowRight/g, '→')
      .replace(/ArrowUp/g, '↑')
      .replace(/ArrowDown/g, '↓')
      .replace(/\+/g, ' ');
  }

  return { keyName: keyName, comboFromEvent: comboFromEvent, comboLabel: comboLabel };
});
