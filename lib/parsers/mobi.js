'use strict';
/**
 * MOBI 解析（无 DRM 的基础版本）
 * 支持 PalmDOC 压缩（compression=1/2），不支持 HUFF/CDIC(17480) 与 DRM。
 * 说明：为稳妥起见，仅当 extra data flags 最低位为 0 时才裁剪记录尾部的 trailing 字节。
 */
const { htmlToText } = require('./html');

function palmdocDecompress(input) {
  const out = [];
  let i = 0;
  const n = input.length;
  while (i < n) {
    const c = input[i++];
    if (c >= 1 && c <= 8) {
      // 后续 c 个字节原样输出
      for (let k = 0; k < c && i < n; k++) out.push(input[i++]);
    } else if (c < 128) {
      out.push(c);
    } else if (c >= 192) {
      out.push(32, c ^ 128);
    } else {
      // 0x80..0xBF：两字节组合，指回前面已输出的内容
      if (i >= n) break;
      const pair = (c << 8) | input[i++];
      const dist = (pair >> 3) & 0x07ff;
      const len = (pair & 0x07) + 3;
      if (dist === 0 || dist > out.length) continue;
      for (let k = 0; k < len; k++) out.push(out[out.length - dist]);
    }
  }
  return Buffer.from(out);
}

function trailingEntryCount(flags) {
  let count = 0;
  let f = flags >> 1;
  while (f) {
    if (f & 1) count++;
    f >>= 1;
  }
  return count;
}

function decodeWith(buf, encoding) {
  try {
    return new TextDecoder(encoding, { fatal: false }).decode(buf);
  } catch (e) {
    return buf.toString('utf8');
  }
}

function parseExthAuthor(rec0, start) {
  try {
    if (start + 12 > rec0.length) return '';
    if (rec0.toString('latin1', start, start + 4) !== 'EXTH') return '';
    const count = rec0.readUInt32BE(start + 8);
    let p = start + 12;
    for (let i = 0; i < count && p + 8 <= rec0.length; i++) {
      const type = rec0.readUInt32BE(p);
      const len = rec0.readUInt32BE(p + 4);
      if (len < 8) break;
      if (type === 100) {
        const raw = rec0.slice(p + 8, p + len);
        const utf8 = raw.toString('utf8').replace(/\0+$/, '').trim();
        return utf8 || raw.toString('latin1').replace(/\0+$/, '').trim();
      }
      p += len;
    }
  } catch (e) { /* ignore */ }
  return '';
}

/**
 * @param {Buffer} buf
 * @param {string} [fileName]
 */
function parseMobi(buf, fileName) {
  if (buf.length < 86) throw new Error('不是有效的 MOBI 文件');
  const numRecords = buf.readUInt16BE(76);
  if (!numRecords || 78 + numRecords * 8 > buf.length) throw new Error('不是有效的 MOBI（PalmDB）文件');

  const offsets = [];
  for (let i = 0; i < numRecords; i++) {
    offsets.push(buf.readUInt32BE(78 + i * 8));
  }
  const getRecord = (i) => {
    if (i < 0 || i >= numRecords) return Buffer.alloc(0);
    const start = offsets[i];
    const end = i + 1 < numRecords ? offsets[i + 1] : buf.length;
    return buf.slice(start, Math.min(end, buf.length));
  };

  const rec0 = getRecord(0);
  if (rec0.length < 16) throw new Error('MOBI 文件头损坏');
  const compression = rec0.readUInt16BE(0);
  const textLength = rec0.readUInt32BE(4);
  const textRecordCount = rec0.readUInt16BE(8);
  const encryptionType = rec0.readUInt16BE(12);
  if (encryptionType !== 0) {
    throw new Error('该 MOBI 受 DRM 保护，无法导入');
  }
  if (compression === 17480) {
    throw new Error('该 MOBI 使用 HUFF/CDIC 压缩，复刻版暂不支持');
  }
  if (compression !== 1 && compression !== 2) {
    throw new Error('不支持的 MOBI 压缩方式：' + compression);
  }

  let encoding = 'utf-8';
  let title = (fileName || '').replace(/\.[^.]+$/, '') || '未命名书籍';
  let author = '';
  let extraFlags = 0;
  let exthStart = -1;

  if (rec0.length >= 24 && rec0.toString('latin1', 16, 20) === 'MOBI') {
    const mobiLen = rec0.readUInt32BE(20);
    if (mobiLen >= 0xe4 && rec0.length >= 16 + 0xe4) {
      const textEncoding = rec0.readUInt32BE(28);
      encoding = textEncoding === 65001 ? 'utf-8' : 'windows-1252';
      extraFlags = rec0.readUInt16BE(16 + 0xe2);
    }
    if (rec0.length >= 92) {
      const nameOffset = rec0.readUInt32BE(84);
      const nameLength = rec0.readUInt32BE(88);
      if (nameLength > 0 && nameOffset + nameLength <= rec0.length) {
        const t = decodeWith(rec0.slice(nameOffset, nameOffset + nameLength), encoding).replace(/\0+$/, '').trim();
        if (t) title = t;
      }
    }
    exthStart = 16 + mobiLen;
    author = parseExthAuthor(rec0, exthStart);
  }

  // 拼接文本记录（记录 1..textRecordCount）
  const chunks = [];
  const trim = (extraFlags & 1) === 0 ? trailingEntryCount(extraFlags) : 0;
  for (let i = 0; i < textRecordCount && i + 1 < numRecords; i++) {
    let rec = getRecord(i + 1);
    if (trim > 0 && rec.length > trim) rec = rec.slice(0, rec.length - trim);
    if (compression === 2) {
      try { rec = palmdocDecompress(rec); } catch (e) { /* 保留原始数据 */ }
    }
    chunks.push(rec);
  }
  let all = Buffer.concat(chunks);
  if (textLength > 0 && textLength < all.length) all = all.slice(0, textLength);

  let raw = decodeWith(all, encoding);
  // 清理控制字符
  raw = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  const text = htmlToText(raw);

  return {
    format: 'mobi',
    title: title || '未命名书籍',
    author,
    text,
    encoding,
    cover: null
  };
}

module.exports = { parseMobi, palmdocDecompress };
