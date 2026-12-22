import { afterEach, describe, expect, test, vi } from 'vitest';
import { parseConfig } from '../config';
import { pdfExtractorDefinition } from './pdf.extractor';

// A one-page PDF with some text in Helvetica and some in a broken Type3 font, which pdf.js warns about
function createPdfWithBrokenType3Font() {
  const content = 'BT /F1 12 Tf 20 150 Td (Hello) Tj /F2 12 Tf 0 -50 Td (a) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    // The procedure of the glyph "a" refers to an object that does not exist
    '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /a 99 0 R >> /Encoding << /Type /Encoding /Differences [97 /a] >> /FirstChar 97 /LastChar 97 /Widths [500] >>',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new TextEncoder().encode(pdf).buffer;
}

describe('pdf extractor', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('pdf.js warnings are not written to the console', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );

    const { content } = await pdfExtractorDefinition.extract({
      arrayBuffer: createPdfWithBrokenType3Font(),
      config: parseConfig().config,
    });

    expect(content).to.eql('Hello');
    expect(consoleSpies.flatMap((spy) => spy.mock.calls)).to.eql([]);
  });
});
