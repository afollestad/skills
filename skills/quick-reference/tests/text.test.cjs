const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

for (const [script, asset] of [['export.cjs', 'guide.html'], ['cards.cjs', 'cards.json']]) {
  test(script + ' checks the final print output before overwriting a PDF', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reference-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const output = path.join(dir, 'test.pdf');
    const template = fs.readFileSync(path.join(root, 'assets', asset), 'utf8');
    const run = input => spawnSync(process.execPath, [path.join(root, 'scripts', script), '-', output], {
      input, encoding: 'utf8'
    });
    const twin = "<text x='12' y='27' fill='black' stroke='none'>10</text>";
    const good = run(template.replace('</svg>', twin + twin.replace("x='12'", "x='90'") + '</svg>'));
    assert.equal(good.status, 0, good.stderr);
    const before = fs.readFileSync(output);
    if (script === 'cards.cjs') {
      const reduced = run(template.replace('</svg>', "<g transform='scale(.3)'>" + twin + '</g></svg>'));
      assert.equal(reduced.status, 1);
      assert.match(reduced.stderr, /Page 1 .*"10" prints at .*at least 8 pt/);
      assert.deepEqual(fs.readFileSync(output), before);
    }
    const label = script === 'cards.cjs' ? "<g stroke='white'><text x='12' y='27' fill='black'>10</text></g>"
      : twin.replace("stroke='none'", "stroke='white'");
    const bad = run(template.replace('</svg>', label + '</svg>'));
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /Page 1 .*duplicate PDF text "10"/);
    assert.deepEqual(fs.readFileSync(output), before);
  });
}

test('checks duplicate labels that need a predefined Japanese character map', async () => {
  const { PDFDocument, PDFName, PDFString } = require(require.resolve('pdf-lib', { paths: [process.cwd(), __dirname] }));
  const checkText = require('../scripts/check-text.cjs');
  const pdf = await PDFDocument.create();
  const page = pdf.addPage();
  const base = 'HeiseiMin-W3';
  const font = pdf.context.obj({
    Type: 'Font', Subtype: 'Type0', BaseFont: base, Encoding: 'UniJIS-UCS2-H',
    DescendantFonts: [{
      Type: 'Font', Subtype: 'CIDFontType0', BaseFont: base,
      FontDescriptor: { Type: 'FontDescriptor', FontName: base, Flags: 6, Ascent: 723, Descent: -241 },
      CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Japan1'), Supplement: 2 }
    }]
  });
  page.node.setFontDictionary(PDFName.of('F1'), pdf.context.register(font));
  const label = 'BT /F1 16 Tf 60 60 Td <96FB6E90> Tj ET\n';
  page.node.addContentStream(pdf.context.register(pdf.context.stream(label.repeat(2))));
  await assert.rejects(checkText(await pdf.save()), /duplicate PDF text "電源"/);
});
