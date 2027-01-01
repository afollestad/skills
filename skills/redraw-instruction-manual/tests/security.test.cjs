const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd(), __dirname] }));

const root = path.resolve(__dirname, '..');
const guide = fs.readFileSync(path.join(root, 'assets/guide.html'), 'utf8');
const exporter = path.join(root, 'scripts/export.cjs');

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-security-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('HTML checks and both PDF input modes enforce the policy even with custom layouts', t => {
  const dir = scratch(t);
  const file = path.join(dir, 'guide.html');
  const output = path.join(dir, 'prior.pdf');
  fs.writeFileSync(output, 'prior edition');
  function check(html, expected, destination = output, source = '-') {
    if (source === file) fs.writeFileSync(file, html);
    const run = spawnSync(process.execPath, [exporter, source, destination, '--custom-style'], {
      input: source === '-' ? html : undefined, encoding: 'utf8'
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, expected);
    assert.equal(fs.readFileSync(output, 'utf8'), 'prior edition');
  }
  check(guide.replace('Content-Security-Policy', 'unrecognized'), /Content Security Policy/, output, file);
  check(guide.replace('<script>', '<script>/* edited */'), /original guide script/);
  check(guide.replace('href="#tilt"', 'href="https://example.invalid/"'), /fragment links/, '--check-html');
  check(guide.replace('<head>', '<head><title>Late policy</title>'), /Content Security Policy/);
  check(guide.replace(' data-page="p."', ''), /toolbar labels/, '--check-html', file);
  check(guide.replace('<svg ', '<svg onload="" '), /active attribute/);
});

test('offline HTML uses the pinned navigation script and localized labels', async t => {
  const file = path.join(scratch(t), 'guide.html');
  fs.writeFileSync(file, guide.replace('lang="en"', 'lang="es"').replace('data-cover="Cover"', 'data-cover="Portada"'));
  const result = spawnSync(process.execPath, [exporter, file, '--check-html'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.locator('.cover footer span:last-child').textContent(), 'Portada');
  await page.selectOption('#topic', 'parts');
  assert.equal(new URL(page.url()).hash, '#parts');
  await page.locator('#parts .art').first().click();
  await page.click('#more');
  await page.locator('#view img').evaluate(img => img.decode());
  assert.equal(await page.locator('#view img').evaluate(img => img.style.width), '200%');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog').isVisible(), false);
  assert.deepEqual(errors, []);
});
