'use strict';
/**
 * 极简文件日志：把 preload 各阶段写入 <插件数据目录>/moyu-debug.log，便于排查真机问题
 * （页面控制台看不到 preload 错误时，可直接查看这个文件）
 */
const fs = require('fs');
const path = require('path');

function makeLogger(dir, tag) {
  let file = null;
  try {
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, 'moyu-debug.log');
  } catch (e) { /* ignore */ }

  return function log() {
    if (!file) return;
    try {
      const parts = Array.prototype.slice.call(arguments).map((a) => {
        if (a instanceof Error) return a.stack || a.message || String(a);
        if (typeof a === 'object' && a !== null) {
          try { return JSON.stringify(a); } catch (e) { return String(a); }
        }
        return String(a);
      });
      const line = '[' + new Date().toISOString() + '] [' + tag + '] ' + parts.join(' ') + '\n';
      try {
        const st = fs.statSync(file);
        if (st.size > 300 * 1024) fs.renameSync(file, file + '.old');
      } catch (e) { /* file may not exist */ }
      fs.appendFileSync(file, line);
    } catch (e) { /* ignore */ }
  };
}

module.exports = { makeLogger };
