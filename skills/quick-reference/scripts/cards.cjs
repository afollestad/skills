const fs = require('node:fs');
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd(), __dirname] }));
const withContents = require('./outline.cjs');

const layout = `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: 11in 8.5in; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; color: #182736; font: 9.5pt/1.24 "Helvetica Neue", Helvetica, Arial, sans-serif }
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
article::after { content: ""; position: absolute; inset: 0; border: .8pt dashed #728294 }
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
</style></head><body></body></html>`;

function validate(deck) {
  const label = value => typeof value === 'string' && value.trim();
  if (!label(deck?.title) || !Array.isArray(deck.cards) || !deck.cards.length) {
    throw new Error('Supply a deck title and at least one card');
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

async function compose({ title, cards, lang = 'en' }) {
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
  for (const [i, card] of cards.entries()) {
    if (i % 4 === 0) {
      sheet = add(document.body, 'section');
      const last = Math.min(i + 4, cards.length);
      const range = last === i + 1 ? number(last) : number(i + 1) + ' – ' + number(last);
      topics.push({ label: 'Cards ' + range, hasTitle: false });
      const head = add(sheet, 'header');
      add(head, 'span', title);
      add(head, 'span', 'Note cards   /   ' + range);
      const foot = add(sheet, 'footer');
      add(foot, 'span', 'Print at 100%   /   Single-sided   /   Cut on dashed lines');
      add(add(foot, 'span', '1 inch'), 'b');
    }
    const item = add(sheet, 'article');
    const label = add(item, 'small');
    add(label, 'span', title);
    add(label, 'span', number(i + 1) + ' / ' + number(cards.length));
    add(item, 'h2', card.title);
    if (card.warning) add(item, 'aside', card.warning);
    const body = add(item, 'div');
    if (card.wide) body.className = 'wide';
    const svg = new DOMParser().parseFromString(card.svg, 'image/svg+xml').documentElement;
    const box = svg.viewBox?.baseVal;
    if (svg.namespaceURI !== 'http://www.w3.org/2000/svg' || svg.localName !== 'svg' || !(box?.width > 0 && box.height > 0)) {
      throw new Error('Invalid SVG or viewBox on card ' + (i + 1));
    }
    // Image mode isolates repeated SVG IDs. Nested images must travel with the card.
    for (const image of svg.querySelectorAll('image')) {
      const url = image.href.baseVal;
      if (!url.startsWith('data:image/')) throw new Error('Embed images on card ' + (i + 1));
      const probe = new Image();
      probe.src = url;
      await probe.decode();
    }
    const image = add(body, 'img');
    image.alt = card.alt;
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(card.svg);
    await image.decode();
    const list = add(body, 'ol');
    for (const step of card.steps) add(list, 'li', step);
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
    if (overflow || tooSmall) problems.push('Card ' + (i + 1) + ' (' + cards[i].title +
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
