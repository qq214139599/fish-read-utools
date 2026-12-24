'use strict';
/**
 * 极简 ZIP 读取器（仅用于解析 EPUB，无第三方依赖）
 * 支持 stored(0) / deflate(8)，不支持加密与 ZIP64。
 */
const zlib = require('zlib');

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

function findEOCD(buf) {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  return -1;
}

/**
 * @param {Buffer} buf zip 文件内容
 * @returns {Map<string, Buffer>} 条目名 -> 解压后的内容
 */
function readZip(buf) {
  const eocd = findEOCD(buf);
  if (eocd < 0) throw new Error('不是有效的 ZIP/EPUB 文件');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CD_SIG) break;
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const nameBuf = buf.slice(p + 46, p + 46 + nameLen);
    const name = nameBuf.toString(flags & 0x800 ? 'utf8' : 'latin1').replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;

    if (!name || name.endsWith('/')) continue;
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOCAL_SIG) continue;
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const data = buf.slice(dataStart, dataStart + compSize);
    try {
      if (method === 0) entries.set(name, data);
      else if (method === 8) entries.set(name, zlib.inflateRawSync(data));
      // 其它压缩方式（如 bzip2）忽略
    } catch (e) {
      // 单个条目损坏不影响整体解析
    }
  }
  return entries;
}

/** 按大小写无关/规范化路径查找条目 */
function getEntry(entries, path) {
  if (entries.has(path)) return entries.get(path);
  const lower = path.toLowerCase();
  for (const [k, v] of entries) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

module.exports = { readZip, getEntry };
