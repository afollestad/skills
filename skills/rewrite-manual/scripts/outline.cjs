const { Duplex, PDFDocument, PDFHexString, PDFName, PDFNumber, PrintScaling } = require(
  require.resolve('pdf-lib', { paths: [process.cwd(), __dirname] })
);

const checkText = require('./check-text.cjs');
const key = PDFName.of;

function newBranch(pdf) {
  const dict = pdf.context.obj({});
  return { dict, ref: pdf.context.register(dict), children: [] };
}

function readHeadings(pdf, root, sections) {
  const pageIndex = new Map(pdf.getPages().map((page, i) => [page.ref, i]));
  // A custom page may start with a subheading. Keep it as a jump target.
  const topics = sections.map(section => section.hasTitle ? null : newBranch(pdf));
  function visit(parent) {
    for (let ref = parent.dict.get(key('First')); ref;) {
      const dict = pdf.context.lookup(ref);
      const page = pageIndex.get(dict.lookup(key('Dest'))?.get(0));
      if (page === undefined) throw new Error('Unresolved PDF heading destination');
      const item = { ref, dict, page, children: [] };
      // Chromium nests later page titles below the first page's h1.
      if (!topics[page]) topics[page] = item;
      else (parent.page === page ? parent : topics[page]).children.push(item);
      visit(item);
      ref = dict.get(key('Next'));
    }
  }
  visit({ dict: root });
  return topics;
}

function linkChildren(parent, children, expanded = false) {
  const { dict, ref } = parent;
  for (const name of ['First', 'Last', 'Count']) dict.delete(key(name));
  if (!children.length) return;
  dict.set(key('First'), children[0].ref);
  dict.set(key('Last'), children.at(-1).ref);
  // With all child branches closed, only immediate children count as visible.
  dict.set(key('Count'), PDFNumber.of(expanded ? children.length : -children.length));
  children.forEach((child, i) => {
    child.dict.set(key('Parent'), ref);
    child.dict.delete(key('Prev'));
    child.dict.delete(key('Next'));
    if (i) child.dict.set(key('Prev'), children[i - 1].ref);
    if (i + 1 < children.length) child.dict.set(key('Next'), children[i + 1].ref);
    linkChildren(child, child.children);
  });
}

async function withContents(bytes, sections, { cutSheets = false } = {}) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  if (pdf.getPageCount() !== sections.length) throw new Error('Expected one PDF page per topic');
  const ref = pdf.catalog.get(key('Outlines'));
  const root = ref ? { ref, dict: pdf.context.lookup(ref) } : newBranch(pdf);
  const topics = readHeadings(pdf, root.dict, sections);
  const coverLabel = sections[0]?.coverLabel;
  const offset = coverLabel ? 1 : 0;
  if (offset) {
    pdf.catalog.set(key('PageLabels'), pdf.context.obj({
      Nums: [0, { P: PDFHexString.fromText(coverLabel) }, 1, { S: 'D' }]
    }));
  }
  sections.forEach(({ label }, i) => {
    const topic = topics[i];
    if (!topic) throw new Error('Missing PDF heading for ' + label);
    const title = i < offset ? label : String(i + 1 - offset).padStart(2, '0') + '   ' + label;
    topic.dict.set(key('Title'), PDFHexString.fromText(title));
    const page = pdf.getPage(i);
    topic.dict.set(key('Dest'), pdf.context.obj([page.ref, 'XYZ', 0, page.getHeight(), 0]));
  });
  linkChildren(root, topics, true);
  pdf.catalog.set(key('Outlines'), root.ref);
  pdf.catalog.set(key('PageMode'), key('UseNone'));
  if (cutSheets) {
    const preferences = pdf.catalog.getOrCreateViewerPreferences();
    preferences.setPrintScaling(PrintScaling.None);
    preferences.setDuplex(Duplex.Simplex);
  }
  const result = await pdf.save();
  await checkText(result, { cutSheets });
  return result;
}

module.exports = withContents;
