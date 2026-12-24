'use strict';
/**
 * 本地数据仓库：书架 library.json、书籍正文/章节缓存、阅读设置
 * 仅依赖 Node.js 原生模块；uTools preload 中通过 utools.getPluginLocalDataPath() 传入 baseDir
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { normalizeSettings } = require('../js/shared/defaults.js');

function atomicWrite(file, data) {
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return fallback;
  }
}

function createStore(baseDir) {
  const dataDir = baseDir;
  const booksDir = path.join(dataDir, 'books');
  const coversDir = path.join(dataDir, 'covers');
  const libFile = path.join(dataDir, 'library.json');
  const settingsFile = path.join(dataDir, 'settings.json');
  fs.mkdirSync(booksDir, { recursive: true });
  fs.mkdirSync(coversDir, { recursive: true });

  function loadLibrary() {
    const lib = readJson(libFile, null);
    if (!lib || !Array.isArray(lib.books)) return { version: 1, books: [] };
    return lib;
  }

  function saveLibrary(lib) {
    atomicWrite(libFile, JSON.stringify(lib, null, 2));
  }

  function listBooks() {
    return loadLibrary().books;
  }

  function getBook(id) {
    return listBooks().find((b) => b.id === id) || null;
  }

  function addBook(book) {
    const lib = loadLibrary();
    lib.books.push(book);
    saveLibrary(lib);
    return book;
  }

  function updateBook(id, patch) {
    const lib = loadLibrary();
    const idx = lib.books.findIndex((b) => b.id === id);
    if (idx < 0) return null;
    lib.books[idx] = Object.assign({}, lib.books[idx], patch);
    saveLibrary(lib);
    return lib.books[idx];
  }

  function removeBook(id) {
    const lib = loadLibrary();
    const book = lib.books.find((b) => b.id === id);
    if (!book) return false;
    lib.books = lib.books.filter((b) => b.id !== id);
    saveLibrary(lib);
    // 只清理插件自己缓存的正文/封面副本，绝不动用户原始文件
    [book.textFile, book.chaptersFile, book.coverFile].filter(Boolean).forEach((rel) => {
      try { fs.unlinkSync(path.join(dataDir, rel)); } catch (e) { /* ignore */ }
    });
    return true;
  }

  function getSettings() {
    return normalizeSettings(readJson(settingsFile, {}));
  }

  function saveSettings(patch) {
    const next = normalizeSettings(Object.assign({}, getSettings(), patch || {}));
    atomicWrite(settingsFile, JSON.stringify(next, null, 2));
    return next;
  }

  function readText(id) {
    const book = getBook(id);
    if (!book || !book.textFile) throw new Error('书籍不存在');
    return fs.readFileSync(path.join(dataDir, book.textFile), 'utf8');
  }

  function readChapters(id) {
    const book = getBook(id);
    if (!book) throw new Error('书籍不存在');
    if (book.chaptersFile) {
      const data = readJson(path.join(dataDir, book.chaptersFile), null);
      if (Array.isArray(data)) return data;
    }
    // 兼容：无章节缓存时临时切分
    const { splitChapters } = require('../js/shared/chapters.js');
    return splitChapters(readText(id));
  }

  function updateProgress(id, progress) {
    const lib = loadLibrary();
    const idx = lib.books.findIndex((b) => b.id === id);
    if (idx < 0) return null;
    const b = lib.books[idx];
    const total = Math.max(1, b.charCount || 1);
    const offset = Math.max(0, Math.min(total, Math.round(Number(progress && progress.charOffset) || 0)));
    b.progress = {
      charOffset: offset,
      percent: Math.round((offset / total) * 10000) / 10000,
      chapterIndex: Math.max(0, Math.round(Number(progress && progress.chapterIndex) || 0)),
      updatedAt: Date.now()
    };
    b.lastReadAt = Date.now();
    saveLibrary(lib);
    return b;
  }

  function newId() {
    return crypto.randomBytes(8).toString('hex');
  }

  function getReaderPayload(id) {
    const book = getBook(id);
    if (!book) throw new Error('书籍不存在');
    return { book, text: readText(id), chapters: readChapters(id) };
  }

  return {
    dataDir,
    booksDir,
    coversDir,
    loadLibrary,
    saveLibrary,
    listBooks,
    getBook,
    addBook,
    updateBook,
    removeBook,
    getSettings,
    saveSettings,
    readText,
    readChapters,
    updateProgress,
    getReaderPayload,
    newId
  };
}

module.exports = { createStore };
