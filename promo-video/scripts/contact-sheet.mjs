import sharp from 'sharp';

const labels = [
  ['01 forest', 60],
  ['02 tunnel', 420],
  ['03 workbench', 630],
  ['04 cottage', 990],
  ['05 model', 1380],
  ['06 montage', 1620],
  ['07 dragon birth', 1890],
  ['08 dragon attack', 2070],
  ['09 breach', 2190],
  ['10 forge', 2700],
  ['11 build', 2970],
  ['12 night', 3150],
  ['13 clash', 3255],
  ['14 end card', 3450],
  ['15 post', 3570],
];

const tileW = 480;
const tileH = 270;
const gap = 8;
const cols = 4;
const rows = Math.ceil(labels.length / cols);

const composites = [];
for (let i = 0; i < labels.length; i += 1) {
  const [name, frame] = labels[i];
  const x = gap + (i % cols) * (tileW + gap);
  const y = gap + Math.floor(i / cols) * (tileH + gap);
  const img = await sharp(`out/final-check-${String(i + 1).padStart(2, '0')}.png`)
    .resize(tileW, tileH)
    .toBuffer();
  composites.push({ input: img, left: x, top: y });
  const labelSvg = Buffer.from(
    `<svg width="${tileW}" height="34" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="rgba(0,0,0,0.55)"/>
      <text x="12" y="22" font-family="Consolas, monospace" font-size="14" fill="#cfe6ff">${name} · ${(frame / 30).toFixed(1)}s</text>
    </svg>`
  );
  composites.push({ input: labelSvg, left: x, top: y + tileH - 34 });
}

await sharp({
  create: {
    width: cols * tileW + (cols + 1) * gap,
    height: rows * tileH + (rows + 1) * gap,
    channels: 3,
    background: '#05080f',
  },
})
  .composite(composites)
  .jpeg({ quality: 90 })
  .toFile('out/contact-sheet.jpg');

console.log('wrote out/contact-sheet.jpg');
