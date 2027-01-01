const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { PDFDocument, PDFName, PDFHexString } = require(require.resolve('pdf-lib', { paths: [process.cwd(), __dirname] }));

const root = path.resolve(__dirname, '..');
const asset = name => fs.readFileSync(path.join(root, 'assets', name), 'utf8');

function render(t, script, source) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'index-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const output = path.join(dir, 'test.pdf');
  const run = spawnSync(process.execPath, [path.join(root, 'scripts', script), '-', output], {
    input: source, encoding: 'utf8'
  });
  assert.equal(run.status, 0, run.stderr);
  return PDFDocument.load(fs.readFileSync(output));
}

function titles(pdf) {
  const key = PDFName.of;
  const root = pdf.catalog.lookup(key('Outlines'));
  const titles = [];
  for (let row = root.lookup(key('First')); row; row = row.lookup(key('Next'))) {
    titles.push(row.lookup(key('Title'), PDFHexString).decodeText());
  }
  return titles;
}

test('cover adds a sheet without changing the last card number', async t => {
  const deck = JSON.parse(asset('cards.json'));
  deck.cards = Array(4).fill(deck.cards[0]);
  const pdf = await render(t, 'cards.cjs', JSON.stringify(deck));
  assert.equal(pdf.getPageCount(), 2);
  assert.deepEqual(titles(pdf), ['01   Cover + Cards 01 – 03', '02   Card 04']);
  delete deck.cover;
  assert.equal((await render(t, 'cards.cjs', JSON.stringify(deck))).getPageCount(), 1);
});

test('the guide index leaves the first topic numbered 01', async t => {
  const guide = asset('guide.html').replace('data-cover="Cover"', 'data-cover="Portada"');
  const pdf = await render(t, 'export.cjs', guide);
  assert.deepEqual(titles(pdf), ['Index', '01   Parts', '02   Adjust the angle']);
  const labels = pdf.catalog.lookup(PDFName.of('PageLabels')).lookup(PDFName.of('Nums'));
  assert.equal(labels.lookup(1).lookup(PDFName.of('P')).decodeText(), 'Portada');
});

test('cover cannot reference an absent procedure', () => {
  const deck = JSON.parse(asset('cards.json'));
  deck.cover.index[0].card = 2;
  const run = spawnSync(process.execPath, [path.join(root, 'scripts/cards.cjs'), '-', 'invalid.pdf'], {
    input: JSON.stringify(deck), encoding: 'utf8'
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /ascending card index/);
});

test('full sheets reclaim the margins and keep case-sensitive variants', async t => {
  const deck = JSON.parse(asset('cards.json'));
  deck.cover.variant = '12 mW';
  for (const inset of [false, true]) {
    const pdf = await render(t, 'cards.cjs', JSON.stringify({ ...deck, inset }));
    const task = await extract(pdf);
    try {
      const page = await (await task.promise).getPage(1);
      assert.deepEqual(page.view, [0, 0, 792, 612]);
      const { items } = await page.getTextContent();
      const text = items.map(item => item.str).join('');
      assert.match(text, /12 mW/);
      const variant = items.find(item => item.str.startsWith('12'));
      assert.ok(variant);
      assert.equal(variant.transform[4] < 36, !inset);
      assert.equal(variant.transform[5] > 522, !inset);
      assert.equal(text.includes('100%'), inset);
    } finally {
      await task.destroy();
    }
  }
});

async function extract(pdf) {
  const { pathToFileURL } = require('node:url');
  const pkg = require.resolve('pdfjs-dist/package.json', { paths: [process.cwd(), __dirname] });
  const { getDocument } = await import(pathToFileURL(path.join(path.dirname(pkg), 'legacy/build/pdf.mjs')));
  return getDocument({ data: await pdf.save() });
}

test('running headers, topic labels and product names preserve unit case', async t => {
  const guide = asset('guide.html').replace('data-label="Parts"', 'data-label="Parts 12 mW"')
    .replace('Identification</p>', 'Model 5 mV</p>').replace('lamp</title>', 'lamp 14 mm</title>');
  const task = await extract(await render(t, 'export.cjs', guide));
  try {
    const page = await (await task.promise).getPage(2);
    const { items } = await page.getTextContent();
    const text = items.map(item => item.str).join('').replace(/\s+/g, '');
    for (const value of ['Parts12mW', 'Model5mV', 'lamp14mm']) assert.ok(text.includes(value), text);
  } finally {
    await task.destroy();
  }
});
