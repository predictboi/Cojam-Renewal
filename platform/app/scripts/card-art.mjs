import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Keep the packed originals in source control. At build time each card gets its
// own immutable URL, so showing a single question never decodes a whole sheet.
export function cardArt(source) {
  const pages = readdirSync(source).filter(file => /^(v1|p2)-\d+\.webp$/.test(file)).sort();
  const hash = createHash('sha256').update('webp-v1-q80-m3');
  for (const page of pages) hash.update(page).update(readFileSync(join(source, page)));
  const rev = hash.digest('hex').slice(0, 12);
  return {
    name: 'cojam-card-art',
    apply: 'build',
    config: () => ({ define: { 'import.meta.env.CARD_ART_REV': JSON.stringify(rev) } }),
    async generateBundle() {
      const { decode, encode } = await import('@jsquash/webp');
      for (const file of pages) {
        const page = file.slice(0, -5);
        const [cols, rows] = page.startsWith('v1-') ? [2, 3] : [3, 4];
        const sheet = await decode(readFileSync(join(source, file)));
        const width = sheet.width / cols;
        if (!Number.isInteger(width)) throw Error('Invalid art sheet ' + page);
        // The first 66 new topics occupy five full sheets and one half sheet.
        const cells = page === 'p2-5' ? 6 : cols * rows;
        for (let i = 0; i < cells; ++i) {
          const row = Math.floor(i / cols), x = (i % cols) * width;
          const y = Math.round(row * sheet.height / rows);
          const height = Math.round((row + 1) * sheet.height / rows) - y;
          const data = new Uint8ClampedArray(width * height * 4);
          for (let line = 0; line < height; ++line) {
            const start = ((y + line) * sheet.width + x) * 4;
            data.set(sheet.data.subarray(start, start + width * 4), line * width * 4);
          }
          const bytes = await encode({ width, height, data }, { quality: 80, method: 3 });
          this.emitFile({ type: 'asset', fileName: 'assets/cards/' + rev + '-' + page + '-' + i + '.webp',
            source: new Uint8Array(bytes) });
        }
      }
    }
  };
}
