const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function checkPage(items, number, issues, cutSheets) {
  const seen = new Set();
  for (const { str, transform } of items) {
    const text = str.trim();
    if (!text) continue;
    // Chromium quantizes 8 pt template text to about 7.992 pt. Measure after nested SVG scaling.
    if (cutSheets) {
      const points = Math.hypot(transform[2], transform[3]);
      if (points < 7.99) {
        issues.push(`Page ${number} — ${JSON.stringify(text)} prints at ${points.toFixed(2)} pt. Enlarge card text to at least 8 pt.`);
      }
    }
    const key = JSON.stringify([text, transform]);
    if (seen.has(key)) {
      issues.push(`Page ${number} — duplicate PDF text ${JSON.stringify(text)} at ${transform.slice(4).join(', ')}`);
    }
    seen.add(key);
  }
}

async function checkText(bytes, { cutSheets = false } = {}) {
  const root = path.dirname(require.resolve('pdfjs-dist/package.json', { paths: [process.cwd(), __dirname] }));
  const modulePath = path.join(root, 'legacy/build/pdf.mjs');
  const { getDocument } = await import(pathToFileURL(modulePath));
  // PDF.js may transfer its input buffer. Keep the bytes destined for disk intact.
  const task = getDocument({
    data: new Uint8Array(bytes),
    stopAtErrors: true,
    useSystemFonts: false,
    // PDF.js requires a trailing slash even on Windows filesystem paths.
    cMapUrl: path.join(root, 'cmaps') + '/',
    standardFontDataUrl: path.join(root, 'standard_fonts') + '/'
  });
  try {
    const pdf = await task.promise;
    const issues = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      if (!items.some(item => item.str.trim())) throw new Error('Page ' + n + ' has no extractable text');
      checkPage(items, n, issues, cutSheets);
      page.cleanup();
    }
    if (issues.length) {
      if (issues.some(issue => issue.includes('— duplicate PDF text'))) {
        issues.push('Remove overlapping copies and set stroke="none" on SVG text, including inherited strokes.');
      }
      throw new Error(issues.join('\n'));
    }
  } finally {
    await task.destroy();
  }
}

module.exports = checkText;

async function audit(paths) {
  const cutSheets = paths[0] === '--cards';
  if (cutSheets) paths.shift();
  if (!paths.length) {
    console.error('Usage: node check-text.cjs [--cards] <file.pdf> [...]');
    process.exitCode = 1;
  }
  for (const file of paths) {
    try {
      await checkText(fs.readFileSync(file), { cutSheets });
      console.log('No identical text runs at the same coordinates in ' + file);
    } catch (error) {
      console.error(file + '\n' + error.message);
      process.exitCode = 1;
    }
  }
}

if (require.main === module) audit(process.argv.slice(2));
