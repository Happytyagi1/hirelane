/** Counts page objects in a PDF made by Chromium, which writes them uncompressed. */
export function countPdfPages(pdf: Buffer): number {
  const pages = pdf.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0
  if (!pages) throw new Error('Could not read the PDF that was produced.')
  return pages
}
