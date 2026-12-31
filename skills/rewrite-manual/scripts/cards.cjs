const fs = require('node:fs');
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd(), __dirname] }));
const withContents = require('./outline.cjs');

const layout = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
@page { size: 11in 8.5in; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; color: #182736; font: 9.5pt/1.24 "Helvetica Neue", Helvetica, Arial, sans-serif }
section:not(.inset) { padding: 0; grid-template: repeat(2, 4.25in) / repeat(2, 5.5in) }
section:not(.inset)::before, section:not(.inset)::after {
  content: ""; position: absolute; z-index: 1; pointer-events: none;
}
section:not(.inset)::before { left: 50%; top: 0; bottom: 0; border-left: .8pt dashed #728294 }
section:not(.inset)::after { top: 50%; left: 0; right: 0; border-top: .8pt dashed #728294 }
section:not(.inset) article { padding: .28in; font-size: 10pt; gap: 8pt }
section:not(.inset) article:not(.cover) h2 { font-size: 18pt; line-height: 1.12 }
section:not(.inset) .cover li { padding: 5pt 0 }
small > span:first-child, header > span:first-child { text-transform: none }
section { position: relative; width: 11in; height: 8.5in; break-inside: avoid; padding: 1.25in .5in;
  display: grid; grid-template: repeat(2, 3in) / repeat(2, 5in) }
section + section { break-before: page }
header, footer, small { font: bold 8pt/1.2 "Courier New", monospace; letter-spacing: .06em;
  display: flex; justify-content: space-between; color: #45586a; text-transform: uppercase }
header, footer { position: absolute; left: .5in; right: .5in; align-items: center }
header { top: .53in } footer { bottom: .54in }
footer b { width: 1in; border: solid #45586a; height: 6pt; border-width: 0 .75pt;
  display: flex; align-items: center }
footer b::after { content: ""; width: 100%; border-top: .75pt solid #45586a }
footer span { display: flex; gap: 8pt; align-items: center }
article { position: relative; padding: .19in .21in; display: flex; flex-direction: column; gap: 6pt }
.inset article::after { content: ""; position: absolute; inset: 0; border: .8pt dashed #728294 }
article:nth-of-type(even)::after { border-left: none }
article:nth-of-type(n+3)::after { border-top: none }
small { color: #165f9e; gap: 10pt; white-space: nowrap }
h2 { margin: 0; font-size: 17pt; line-height: 1.06; letter-spacing: -.035em; white-space: nowrap }
aside { font-weight: 600; border-left: 2pt solid #165f9e; padding: 4pt 6pt; background: #edf5fc }
div { flex: 1; min-height: 0; display: grid; grid-template-columns: 44% 1fr; gap: 10pt; align-items: center }
.wide { grid-template: 1fr auto / 1fr; gap: 6pt }
img { width: 100%; height: 100%; min-height: 0; object-fit: contain }
ol { margin: 0; padding-left: 14pt }
li + li { margin-top: 4pt }
li::marker { color: #165f9e; font-weight: bold }
.cover h2 { margin: 0; font-size: 20pt; line-height: 1.2 }
.cover div { grid-template-columns: 47% 1fr }
.cover.wide-art div { grid-template-columns: 1fr; grid-template-rows: 1fr auto }
.cover ul { padding: 0; margin: 0; list-style: none; font-weight: 600 }
.cover.wide-art ul { display: grid; grid-template-columns: 1fr 1fr; column-gap: 10pt }
.cover li { border-top: .6pt solid #cbd6e0; padding: 3pt 0; margin: 0; display: flex; gap: 7pt }
.cover b { color: #165f9e; font-variant-numeric: tabular-nums }
</style></head><body></body></html>`;

function validate(deck) {
  const label = value => typeof value === 'string' && value.trim();
  if (!label(deck?.title) || !Array.isArray(deck.cards) || !deck.cards.length) {
    throw new Error('Supply a deck title and at least one card');
  }
  if ('inset' in deck && typeof deck.inset !== 'boolean') throw new Error('Expected boolean inset');
  if ('cover' in deck) {
    const cover = deck.cover;
    if (![cover?.title, cover?.variant, cover?.svg, cover?.alt].every(label) ||
        ('wide' in cover && typeof cover.wide !== 'boolean') ||
        !Array.isArray(cover.index) || !cover.index.length ||
        cover.index.some((row, i) => !label(row?.label) || !Number.isInteger(row.card) ||
          row.card < 1 || row.card > deck.cards.length || (i && row.card <= cover.index[i - 1].card))) {
      throw new Error('Check cover identity, artwork and ascending card index');
    }
  }
  deck.cards.forEach((card, index) => {
    if (!label(card?.title) || !label(card.alt) || !label(card.svg) ||
        !Array.isArray(card.steps) || !card.steps.length || card.steps.length > 4 ||
        !card.steps.every(label) || ('warning' in card && !label(card.warning)) ||
        ('wide' in card && typeof card.wide !== 'boolean')) {
      throw new Error('Check title, alt, svg, steps, warning and wide on card ' + (index + 1));
    }
  });
}

async function compose({ title, cards, cover, inset, lang = 'en' }) {
  document.title = title;
  document.documentElement.lang = lang;
  function add(parent, tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    parent.append(node);
    return node;
  }
  const number = n => String(n).padStart(2, '0');
  const topics = [];
  const problems = [];
  let sheet;
  const items = cover ? [cover, ...cards] : cards;
  const offset = cover ? 1 : 0;
  for (const [i, card] of items.entries()) {
    const front = i === 0 && !!cover;
    const location = front ? 'cover' : 'card ' + (i + 1 - offset);
    if (i % 4 === 0) {
      sheet = add(document.body, 'section');
      const first = Math.max(1, i + 1 - offset);
      const last = Math.min(i + 4 - offset, cards.length);
      const range = (front ? 'Cover + ' : '') + (last === first
        ? 'Card ' + number(last) : 'Cards ' + number(first) + ' – ' + number(last));
      topics.push({ label: range, hasTitle: false });
      if (inset) {
        sheet.className = 'inset';
        const head = add(sheet, 'header');
        add(head, 'span', title);
        add(head, 'span', range);
        const foot = add(sheet, 'footer');
        add(foot, 'span', 'Print at 100%   /   Single-sided   /   Cut on dashed lines');
        add(add(foot, 'span', '1 inch'), 'b');
      }
    }
    const item = add(sheet, 'article');
    const label = add(item, 'small');
    if (front) item.className = card.wide ? 'cover wide-art' : 'cover';
    add(label, 'span', front ? card.variant : title);
    add(label, 'span', front ? 'Card index' : number(i + 1 - offset) + ' / ' + number(cards.length));
    add(item, 'h2', card.title);
    if (!front && card.warning) add(item, 'aside', card.warning);
    const body = add(item, 'div');
    if (!front && card.wide) body.className = 'wide';
    const svg = new DOMParser().parseFromString(card.svg, 'image/svg+xml').documentElement;
    const box = svg.viewBox?.baseVal;
    if (svg.namespaceURI !== 'http://www.w3.org/2000/svg' || svg.localName !== 'svg' || !(box?.width > 0 && box.height > 0)) {
      throw new Error('Invalid SVG or viewBox on ' + location);
    }
    // Image mode isolates repeated SVG IDs. Nested images must travel with the card.
    for (const image of svg.querySelectorAll('image')) {
      const url = image.href.baseVal;
      if (!/^data:image\/(png|jpeg|webp|gif);base64,/i.test(url)) throw new Error('Embed a raster image on ' + location);
      const probe = new Image();
      probe.src = url;
      await probe.decode();
    }
    const image = add(body, 'img');
    image.alt = card.alt;
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(card.svg);
    await image.decode();
    if (front) {
      const list = add(body, 'ul');
      for (const row of card.index) {
        const entry = add(list, 'li');
        add(entry, 'b', number(row.card));
        add(entry, 'span', row.label);
      }
    } else {
      const list = add(body, 'ol');
      for (const step of card.steps) add(list, 'li', step);
    }
  }
  await document.fonts.ready;
  document.querySelectorAll('article').forEach((item, i) => {
    const area = item.querySelector('div');
    const picture = area.querySelector('img');
    const { width, height } = picture.getBoundingClientRect();
    const scale = Math.min(width / picture.naturalWidth, height / picture.naturalHeight);
    const overflow = [item, ...item.querySelectorAll('*')].some(node =>
      node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1);
    const tooSmall = Math.min(picture.naturalWidth * scale, picture.naturalHeight * scale) < 64;
    if (overflow || tooSmall) problems.push((cover && !i ? 'Cover' : 'Card ' + (i + 1 - offset)) + ' (' + items[i].title +
      '): ' + (overflow ? 'content overflows' : 'illustration too small') + '. Split or simplify.');
  });
  if (problems.length) throw new Error(problems.join('\n'));
  return topics;
}

async function main() {
  const [source, output] = process.argv.slice(2);
  if (process.argv.length !== 4 || (source !== '-' && !/\.json$/i.test(source)) || !/\.pdf$/i.test(output)) {
    throw new Error('Usage: node cards.cjs <Cards.json|-> "Guide - Note Cards.pdf"');
  }
  const deck = JSON.parse(fs.readFileSync(source === '-' ? 0 : source, 'utf8'));
  validate(deck);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ offline: true });
    await page.emulateMedia({ media: 'print' });
    await page.setContent(layout);
    const topics = await page.evaluate(compose, deck);
    const bytes = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
    fs.writeFileSync(output, await withContents(bytes, topics, { cutSheets: true }));
    console.log('Exported ' + deck.cards.length + ' cards on ' + topics.length + ' sheets to ' + output);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
