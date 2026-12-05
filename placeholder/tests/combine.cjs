// Combining several files into one PDF (converters.js combineToPDF / combineKind).
// Runs the real engine in a vm with a recording stand-in for jsPDF and fake images, so page
// order, page sizes and image placement can be checked exactly.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

class FakePDF {
  constructor({ format, orientation }) { this.pages = []; this.addPage(format, orientation); }
  addPage(format, orientation) { this.pages.push({ w: format[0], h: format[1], orientation, images: [], text: [] }); }
  get page() { return this.pages[this.pages.length - 1]; }
  addImage(data, type, x, y, w, h) { this.page.images.push({ data, type, x, y, w, h }); }
  text(line, x, y) { this.page.text.push({ line, x, y }); }
  setFont() {}
  setFontSize() {}
  splitTextToSize(text) { return String(text).split('\n'); }
  output() { FakePDF.last = this; return new Blob(['%PDF-fake']); }
}

const urls = new Map();
let nextUrl = 0;
class FakeImage {
  set src(url) { const f = urls.get(url); this.naturalWidth = f.dims[0]; this.naturalHeight = f.dims[1]; }
  decode() { return Promise.resolve(); }
}
const canvases = [];
const document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    const c = { width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage() {}, fillStyle: '' }), toDataURL: (type, q) => `data:${type};q=${q}` };
    canvases.push(c);
    return c;
  },
};
const URLStub = { createObjectURL(blob) { const u = 'blob:' + (++nextUrl); urls.set(u, blob); return u; }, revokeObjectURL(u) { urls.delete(u); } };
class FakeDOMParser { parseFromString(s) { return { body: { textContent: s.replace(/<[^>]+>/g, '') } }; } }

const context = vm.createContext({
  window: { jspdf: { jsPDF: FakePDF } }, Blob, File, TextDecoder, Uint8Array, ArrayBuffer, DataView, btoa, console,
  Image: FakeImage, document, URL: URLStub, DOMParser: FakeDOMParser, XMLSerializer: class {},
});
vm.runInContext(read('js/converters.js'), context);
const E = context.window.PlaceholderEngine;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function png(name, w, h) { const f = new File([new Uint8Array(PNG)], name); f.dims = [w, h]; return f; }
async function entry(file) { return { file, det: await E.detectFile(file) }; }
const close = (a, b) => Math.abs(a - b) < 0.01;

let checks = 0;
async function check(name, fn) { await fn(); checks++; console.log('PASS ' + name); }

(async () => {
  await check('combineKind accepts images and text files, refuses audio, video, PDF, archives and unknown files', async () => {
    const kind = async (bytes, name) => E.combineKind(await E.detectFile(new File([bytes], name)));
    assert.equal(await kind(new Uint8Array(PNG), 'a.png'), 'image');
    assert.equal(await kind('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>', 'a.svg'), 'image');
    for (const [text, name] of [['hello', 'a.txt'], ['# hi', 'a.md'], ['<!DOCTYPE html><p>x</p>', 'a.html'], ['a,b\n1,2', 'a.csv'], ['{"a":1}', 'a.json'], ['<?xml version="1.0"?><a/>', 'a.xml'], ['a: 1', 'a.yaml']]) {
      assert.equal(await kind(text, name), 'text', name);
    }
    assert.equal(await kind('%PDF-1.7 rest', 'a.pdf'), null);
    assert.equal(await kind(new Uint8Array([0x49, 0x44, 0x33, 3, 0]), 'a.mp3'), null);
    assert.equal(await kind(new Uint8Array([0x50, 0x4b, 3, 4, 0]), 'a.zip'), null);
    assert.equal(await kind(new Uint8Array([0, 1, 2, 3]), 'a.bin'), null);
  });

  await check('fit mode: one page per image sized to it, text on A4 pages, in the chosen order', async () => {
    const files = [await entry(png('wide.png', 800, 600)), await entry(new File(['line one\nline two'], 'notes.txt')), await entry(png('tall.png', 300, 900))];
    const blob = await E.combineToPDF(files, { pageSize: 'fit', quality: 0.8 });
    assert.ok(blob.size > 0);
    const p = FakePDF.last.pages;
    assert.equal(p.length, 3);
    assert.ok(close(p[0].w, 600) && close(p[0].h, 450) && p[0].orientation === 'landscape');
    assert.deepEqual(p[0].images.map(i => [i.x, i.y, i.w, i.h, i.type]), [[0, 0, 600, 450, 'JPEG']]);
    assert.equal(p[0].images[0].data, 'data:image/jpeg;q=0.8');
    assert.ok(close(p[1].w, 595.28) && close(p[1].h, 841.89));
    assert.deepEqual(p[1].text.map(t => t.line), ['notes.txt', 'line one', 'line two']);
    assert.ok(close(p[2].w, 225) && close(p[2].h, 675) && p[2].orientation === 'portrait');
  });

  await check('A4 and Letter modes: landscape images get a rotated page and fit inside the margins, centred', async () => {
    await E.combineToPDF([await entry(png('wide.png', 1000, 500))], { pageSize: 'a4' });
    let pg = FakePDF.last.pages[0];
    assert.ok(close(pg.w, 841.89) && close(pg.h, 595.28) && pg.orientation === 'landscape');
    let img = pg.images[0];
    assert.ok(close(img.w, 841.89 - 72) && close(img.x, 36));
    assert.ok(close(img.y, (595.28 - img.h) / 2));
    await E.combineToPDF([await entry(png('tall.png', 500, 1000)), await entry(new File(['x'], 'a.txt'))], { pageSize: 'letter' });
    const [p1, p2] = FakePDF.last.pages;
    assert.ok(close(p1.w, 612) && close(p1.h, 792));
    img = p1.images[0];
    assert.ok(close(img.h, 792 - 72) && close(img.y, 36) && close(img.x, (612 - img.w) / 2));
    assert.ok(close(p2.w, 612) && close(p2.h, 792), 'text pages follow the chosen paper size');
  });

  await check('big photos are scaled down to fit the pixel limits instead of failing; small ones keep their size', async () => {
    canvases.length = 0;
    await E.combineToPDF([await entry(png('big.png', 6000, 4000)), await entry(png('small.png', 120, 80))], { pageSize: 'fit' });
    assert.deepEqual([canvases[0].width, canvases[0].height], [0, 0], 'pixels are released after each page');
    const [big, small] = FakePDF.last.pages;
    assert.ok(close(big.w, 4000 * 0.75) && close(big.h, 2667 * 0.75));
    assert.ok(close(small.w, 90) && close(small.h, 60));
  });

  await check('long text continues onto more pages; HTML contributes its text, not its tags', async () => {
    const long = Array.from({ length: 120 }, (_, i) => 'row ' + i).join('\n');
    await E.combineToPDF([await entry(new File([long], 'long.txt')), await entry(new File(['<!DOCTYPE html><p>Hello <b>there</b></p>'], 'page.html'))], { pageSize: 'a4' });
    const pages = FakePDF.last.pages;
    assert.ok(pages.length >= 4, 'long text spans several pages, then the HTML starts a new page');
    const all = pages.flatMap(p => p.text.map(t => t.line));
    assert.ok(all.includes('row 119'));
    assert.ok(all.includes('Hello there'));
    assert.ok(!all.some(l => /<p>|<b>/.test(l)));
    for (const p of pages) for (const t of p.text) assert.ok(t.y <= 841.89 - 56 + 15.5, 'text stays inside the page');
  });

  await check('bad input is refused with a clear message naming the file', async () => {
    await assert.rejects(E.combineToPDF([], {}), /at least one/);
    await assert.rejects(E.combineToPDF([await entry(new File(['%PDF-1.7'], 'old.pdf'))], {}), /old\.pdf cannot be added/);
    const many = Array.from({ length: E.COMBINE_LIMITS.maxFiles + 1 }, () => ({ file: new File(['x'], 'a.txt'), det: { id: 'txt', isText: true, category: 'doc' } }));
    await assert.rejects(E.combineToPDF(many, {}), /at most 100/);
  });

  await check('the converter page lets people pick several files and has the combine controls', async () => {
    const html = read('convert.html');
    assert.match(html, /<input type="file" id="fileInput" multiple hidden>/);
    for (const id of ['multiView', 'multiList', 'pageSizeSelect', 'multiQuality', 'pdfName', 'addMoreBtn', 'clearMultiBtn', 'combineBtn', 'multiStatus']) {
      assert.ok(html.includes('id="' + id + '"'), id);
    }
    const page = read('js/convert-page.js');
    assert.match(page, /acceptFiles\(e\.dataTransfer\.files\)/);
    assert.match(page, /E\.combineToPDF\(/);
    assert.match(page, /function startDrag\(/, 'rows can be dragged to reorder');
    assert.match(page, /function moveItem\(/, 'and moved with the keyboard buttons');
  });

  console.log(`${checks} combine checks passed`);
})().catch(err => { console.error(err); process.exitCode = 1; });
