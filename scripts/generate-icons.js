'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Generate a clean 64x64 RGBA PNG (dark rounded badge with cyan/green radar ring)
function createPngBuffer(size = 64) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      const dx = x - cx + 0.5;
      const dy = y - cy + 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const idx = rowStart + 1 + x * 4;

      if (dist > size * 0.47) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
      } else if (dist > size * 0.37) {
        // Outer cyan ring (#38bdf8)
        raw[idx] = 56;
        raw[idx + 1] = 189;
        raw[idx + 2] = 248;
        raw[idx + 3] = 255;
      } else if (dist < size * 0.16) {
        // Inner green dot (#22c55e)
        raw[idx] = 34;
        raw[idx + 1] = 197;
        raw[idx + 2] = 94;
        raw[idx + 3] = 255;
      } else {
        // Dark background (#12161f)
        raw[idx] = 18;
        raw[idx + 1] = 22;
        raw[idx + 2] = 31;
        raw[idx + 3] = 255;
      }
    }
  }

  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) {
        c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// Wrap a 256x256 PNG inside a valid single-entry Windows .ICO container
function createIcoFromPng(pngBuf, size = 256) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(1, 4); // 1 image

  const entry = Buffer.alloc(16);
  entry[0] = size === 256 ? 0 : size;
  entry[1] = size === 256 ? 0 : size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12); // offset

  return Buffer.concat([header, entry, pngBuf]);
}

const assetsDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });
const png64 = createPngBuffer(64);
const png256 = createPngBuffer(256);
fs.writeFileSync(path.join(assetsDir, 'icon.png'), png64);
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), createIcoFromPng(png256, 256));
console.log('Generated assets/icon.png and assets/icon.ico');
