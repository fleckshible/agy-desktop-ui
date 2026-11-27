import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = process.cwd();
const svgPath = path.join(root, 'public', 'favicon.svg');
const buildDir = path.join(root, 'build');
fs.mkdirSync(buildDir, { recursive: true });

// Brighten the neutral rim slightly for Windows taskbar legibility
const svgSource = fs
  .readFileSync(svgPath, 'utf8')
  .replace('rgba(255, 255, 255, 0.22)', 'rgba(255, 255, 255, 0.45)');
const svgBuffer = Buffer.from(svgSource, 'utf8');

// 1. High-resolution 512x512 PNG
const png512 = await sharp(svgBuffer, { density: 512 })
  .resize(512, 512)
  .png()
  .toBuffer();
fs.writeFileSync(path.join(buildDir, 'icon.png'), png512);

// 2. Multi-size Windows ICO (256, 128, 64, 48, 32, 16)
const sizes = [256, 128, 64, 48, 32, 16];
const entries = [];
for (const size of sizes) {
  const buf = await sharp(svgBuffer, { density: 512 })
    .resize(size, size)
    .png()
    .toBuffer();
  entries.push({ size, buf });
}

function buildIco(items) {
  const headerSize = 6;
  const dirEntrySize = 16;
  let offset = headerSize + dirEntrySize * items.length;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type: 1 = ICO
  header.writeUInt16LE(items.length, 4);

  const dirBuffers = [];
  for (const { size, buf } of items) {
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(size >= 256 ? 0 : size, 0);
    dir.writeUInt8(size >= 256 ? 0 : size, 1);
    dir.writeUInt8(0, 2);
    dir.writeUInt8(0, 3);
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(buf.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirBuffers.push(dir);
    offset += buf.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...items.map((e) => e.buf)]);
}

fs.writeFileSync(path.join(buildDir, 'icon.ico'), buildIco(entries));
console.log('Generated build/icon.png (512x512) and build/icon.ico (256, 128, 64, 48, 32, 16)');
