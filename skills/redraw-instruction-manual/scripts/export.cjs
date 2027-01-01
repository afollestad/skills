const fs = require('node:fs');
const path = require('node:path');

function launch() {
  const modulePath = require.resolve('playwright', { paths: [process.cwd(), __dirname] });
  const { chromium } = require(modulePath);
  return chromium.launch({ headless: true });
}

// Parse in an inert document before rendering the same bytes, even for custom designs.
function checkPolicy({ html, template }) {
  const parse = source => new DOMParser().parseFromString(source, 'text/html');
  const sample = parse(template);
  const doc = parse(html);
  const policies = doc.querySelectorAll('meta[http-equiv]');
  const expected = sample.querySelector('meta[http-equiv]');
  if (policies.length !== 1 || !expected.isEqualNode(policies[0]) ||
      doc.head.children[1] !== policies[0] || !doc.head.firstElementChild.matches('meta[charset="utf-8" i]')) {
    throw new Error('Restore the original charset and Content Security Policy at the start of the head');
  }
  const tools = doc.querySelector('#tools');
  if (!tools?.querySelector('nav')?.getAttribute('aria-label')?.trim() ||
      ['cover', 'page', 'zoom'].some(key => !tools.dataset[key]?.trim())) {
    throw new Error('Restore the toolbar labels from assets/guide.html');
  }
  const scripts = doc.querySelectorAll('script');
  if (scripts.length !== 1 || !sample.querySelector('script').isEqualNode(scripts[0])) {
    throw new Error('Use only the original guide script');
  }
  const active = 'base, link, iframe, frame, object, embed, form, foreignObject, animate, animateMotion, animateTransform, set';
  if (doc.querySelector(active)) {
    throw new Error('Remove active or external content from the guide');
  }
  for (const element of doc.querySelectorAll('*')) {
    for (const attr of element.attributes) {
      const name = attr.localName.toLowerCase();
      if (name.startsWith('on') || ['srcset', 'ping', 'srcdoc'].includes(name)) {
        throw new Error('Remove active attribute ' + name);
      }
      if (name !== 'href' && name !== 'src') continue;
      if (name === 'href' && attr.value.startsWith('#')) continue;
      if (element.matches('img, image') && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(attr.value)) continue;
      throw new Error('Use only fragment links and embedded raster images');
    }
  }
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
  for (const cover of sections.filter(s => s.classList.contains('cover'))) {
    const entries = [...cover.querySelectorAll('.index a')];
    if (cover !== sections[0] || !cover.querySelector('.art') || !cover.querySelector('.variant')?.textContent.trim() ||
        !entries.length || entries.some(a => !sections.slice(1).some(s => '#' + s.id === a.getAttribute('href')))) {
      issues.push('Check cover location, illustration, variant and topic index');
    }
  }
  return issues;
}

function checkStyle(template) {
  const issues = [];
  const sample = new DOMParser().parseFromString(template, 'text/html');
  const styles = document.querySelectorAll('style, link[rel~="stylesheet"]');
  const expected = sample.querySelector('style').textContent.trim();
  if (styles.length !== 1 || styles[0].textContent.trim() !== expected || styles[0].media) {
    issues.push('Restore the single original stylesheet from assets/guide.html');
  }
  for (const element of document.querySelectorAll('[style]')) {
    if (element.closest('svg')) continue;
    // The toolbar measures its own height on resize.
    if (element === document.documentElement && [...element.style].every(key => key === '--bar')) continue;
    issues.push('Remove inline styling from ' + element.tagName.toLowerCase());
  }
  if (!document.querySelector('#tools nav #topic') || !document.querySelector('dialog #view')) {
    issues.push('Restore the template toolbar and illustration dialog');
  }
  function firstContent(element) {
    return [...element.childNodes].find(node =>
      node.nodeType === Node.ELEMENT_NODE || (node.nodeType === Node.TEXT_NODE && node.textContent.trim())
    );
  }
  for (const warning of document.querySelectorAll('main aside')) {
    const first = firstContent(warning);
    const label = first?.nodeName === 'P' ? firstContent(first) : first;
    if (label?.nodeName !== 'STRONG' || !label.textContent.trim()) {
      issues.push('Start each warning with a strong label');
    }
  }
  document.querySelectorAll('main > section').forEach((section, index) => {
    const heading = index === 0 ? 'h1' : 'h2:not(.task)';
    if (!section.querySelector(':scope > .running:first-child + p.label + ' + heading) ||
        !section.querySelector(':scope > footer:last-child')) {
      issues.push('Restore the running header, label, ' + heading + ' and footer in ' + section.id);
    }
  });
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

async function exportGuide(browser, source, output, customStyle) {
  const template = fs.readFileSync(path.join(__dirname, '../assets/guide.html'), 'utf8');
  const html = fs.readFileSync(source === '-' ? 0 : source, 'utf8');
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  const issues = [];
  page.on('pageerror', error => issues.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') issues.push('Browser error during guide validation: ' + message.text());
  });
  await page.route('**/*', route => {
    issues.push('Remove external resource from guide');
    return route.abort();
  });
  await page.evaluate(checkPolicy, { html, template });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  issues.push(...await page.evaluate(checkContent));
  if (!customStyle) {
    issues.push(...await page.evaluate(checkStyle, template));
  }
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
      issues.push('Horizontal overflow at ' + width + 'px');
    }
  }
  await page.emulateMedia({ media: 'print' });
  issues.push(...await page.evaluate(checkPrint));
  if (issues.length) throw new Error([...new Set(issues)].join('\n'));
  if (output === '--check-html') {
    console.log('Checked guide HTML');
    return;
  }
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
  const topics = await page.locator('main > section').evaluateAll(sections => sections.map(section => {
    const heading = section.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]');
    const hasTitle = heading?.matches('h1, h2:not(.task), [aria-level="1"], [aria-level="2"]') &&
      !heading.closest('[aria-hidden="true"]') && heading.checkVisibility({ visibilityProperty: true }) &&
      !!heading.textContent.trim();
    const coverLabel = section.classList.contains('cover') ? document.querySelector('#tools').dataset.cover : null;
    return { label: section.dataset.label.trim(), coverLabel, hasTitle };
  }));
  const withContents = require('./outline.cjs');
  fs.writeFileSync(output, await withContents(pdf, topics));
  console.log('Exported ' + topics.length + ' topics to ' + output);
}

async function main() {
  const [source, output, ...options] = process.argv.slice(2);
  if ((source !== '-' && !/\.html?$/i.test(source)) || (output !== '--check-html' && !/\.pdf$/i.test(output)) ||
      options.length > 1 || (options.length && options[0] !== '--custom-style')) {
    throw new Error('Usage: node export.cjs <Guide.html|-> <Guide.pdf|--check-html> [--custom-style]');
  }
  const browser = await launch();
  try {
    await exportGuide(browser, source, output, options.includes('--custom-style'));
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
