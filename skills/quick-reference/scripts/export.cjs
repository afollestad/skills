const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

function launch() {
  const modulePath = require.resolve('playwright', { paths: [process.cwd(), __dirname] });
  const { chromium } = require(modulePath);
  return chromium.launch({ headless: true });
}

function checkContent() {
  const issues = [];
  const sections = [...document.querySelectorAll('main > section')];
  const ids = [...document.querySelectorAll('[id]')].map(item => item.id);
  const labels = sections.map(item => item.dataset.label?.trim());
  if (!sections.length || sections.some(s => !/^[a-z][a-z0-9-]*$/.test(s.id))) issues.push('Missing section or invalid slug');
  if (ids.length !== new Set(ids).size) issues.push('Duplicate element ID');
  if (labels.some(label => !label) || labels.length !== new Set(labels).size) issues.push('Missing or duplicate topic label');
  for (const link of document.querySelectorAll('main a[href^="#"]')) {
    if (!sections.some(s => s.id === link.hash.slice(1))) issues.push('Unknown topic ' + link.getAttribute('href'));
  }
  for (const img of document.querySelectorAll('main img')) {
    if (!img.src.startsWith('data:') || !img.naturalWidth || !img.alt.trim()) issues.push('Check embedded image and alt text');
  }
  for (const art of document.querySelectorAll('main .art')) {
    const svg = art.querySelector('svg');
    if (svg ? !svg.viewBox.baseVal.width || !svg.getAttribute('aria-label')?.trim() : !art.querySelector('img')) {
      issues.push('Check artwork in ' + art.closest('section').id);
    }
  }
  return issues;
}

function checkPrint() {
  const probe = document.createElement('div');
  probe.style.height = 'var(--page-height)';
  document.body.append(probe);
  const limit = probe.getBoundingClientRect().height;
  probe.remove();
  return [...document.querySelectorAll('main > section')].flatMap(section => {
    const excess = section.getBoundingClientRect().height - limit;
    return excess > 0.5 ? [section.id + ' exceeds the print height by ' + Math.ceil(excess) + 'px'] : [];
  });
}

async function exportGuide(browser, source, output) {
  const page = await browser.newPage({ offline: true });
  const issues = [];
  page.on('pageerror', error => issues.push(error.message));
  await page.goto(pathToFileURL(source).href);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  issues.push(...await page.evaluate(checkContent));
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
      issues.push('Horizontal overflow at ' + width + 'px');
    }
  }
  await page.emulateMedia({ media: 'print' });
  issues.push(...await page.evaluate(checkPrint));
  if (issues.length) throw new Error([...new Set(issues)].join('\n'));
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
  fs.writeFileSync(output, pdf);
  console.log('Exported ' + await page.locator('main > section').count() + ' topics to ' + output);
}

async function main() {
  const [source, output] = process.argv.slice(2);
  if (!/\.html?$/i.test(source) || !/\.pdf$/i.test(output)) {
    throw new Error('Usage: node export.cjs Guide.html Guide.pdf');
  }
  const browser = await launch();
  try {
    await exportGuide(browser, source, output);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
