// Writes the PDF fixtures: a 9 page document with a form and links, a 300 page one and a locked one.
import { mkdirSync, writeFileSync } from 'node:fs';
import { degrees, PDFDocument, PDFName, PDFString, rgb, StandardFonts } from '@cantoo/pdf-lib';

const out = 'fixtures/pdf/';
mkdirSync(out, { recursive: true });
const words = 'After the static route was added on each router the hosts could reach the remote network and the ping replies came back without loss. The table on the next page lists every interface with its address and mask.';

async function build(count, { form = false } = {}) {
  const doc = await PDFDocument.create();
  const body = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let n = 1; n <= count; n++) {
    const wide = n === 4 && count < 20;
    const page = doc.addPage(wide ? [792, 612] : [612, 792]);
    const { width, height } = page.getSize();
    page.drawText(n === 1 ? 'Lab 05: Static Routing' : `Section ${n}`, { x: 64, y: height - 90, size: 24, font: bold, color: rgb(0.1, 0.06, 0.2) });
    for (let p = 0; p < 4; p++) {
      page.drawText(words, { x: 64, y: height - 130 - p * 90, size: 11, lineHeight: 17, font: body, maxWidth: width - 128 });
    }
    page.drawText(`${n}`, { x: width / 2, y: 40, size: 10, font: body });
    if (n === 5 && count < 20) page.setRotation(degrees(90));
  }
  if (form) {
    const page = doc.getPage(1);
    const f = doc.getForm();
    page.drawText('Name', { x: 64, y: 300, size: 11, font: body });
    f.createTextField('name').addToPage(page, { x: 130, y: 292, width: 220, height: 22 });
    page.drawText('Submitted', { x: 64, y: 262, size: 11, font: body });
    f.createCheckBox('submitted').addToPage(page, { x: 130, y: 258, width: 16, height: 16 });
    page.drawText('Section', { x: 64, y: 226, size: 11, font: body });
    const list = f.createDropdown('section');
    list.addOptions(['A', 'B', 'C']);
    list.addToPage(page, { x: 130, y: 218, width: 90, height: 22 });
    const first = doc.getPage(0);
    first.drawText('Course page', { x: 64, y: 300, size: 11, font: body, color: rgb(0.2, 0.2, 0.8) });
    first.node.addAnnot(doc.context.register(doc.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [64, 296, 130, 312], Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com/') },
    })));
    first.drawText('Go to section 7', { x: 64, y: 270, size: 11, font: body, color: rgb(0.2, 0.2, 0.8) });
    first.node.addAnnot(doc.context.register(doc.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [64, 266, 150, 282], Border: [0, 0, 0], Dest: [doc.getPage(6).ref, PDFName.of('Fit')],
    })));
  }
  return doc;
}

writeFileSync(`${out}Lab 05 report.pdf`, await (await build(9, { form: true })).save());
writeFileSync(`${out}appendix.pdf`, await (await build(2)).save());
writeFileSync(`${out}long.pdf`, await (await build(300)).save());
const locked = await build(2);
await locked.encrypt({ userPassword: 'open', ownerPassword: 'owner' });
writeFileSync(`${out}locked.pdf`, await locked.save({ useObjectStreams: false }));
