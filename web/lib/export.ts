import writeXlsxFile from 'write-excel-file/browser';

export type Col<T> = { header: string; value: (row: T) => string | number | null | undefined };
export type Sheet<T = any> = { name: string; columns: Col<T>[]; rows: T[] }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Downloads an .xlsx workbook. Headers are English so the file is readable in any Excel setup. */
export async function exportXlsx(fileName: string, sheets: Sheet[]) {
  const book = sheets.map(sh => ({
    sheet: sh.name.slice(0, 31),
    data: [
      sh.columns.map(c => ({ value: c.header, fontWeight: 'bold' as const })),
      ...sh.rows.map(r => sh.columns.map(c => {
        const v = c.value(r);
        if (v === null || v === undefined || v === '') return null;
        return typeof v === 'number' ? { value: v, type: Number } : { value: String(v), type: String };
      })),
    ],
  }));
  await writeXlsxFile(book).toFile(fileName.endsWith('.xlsx') ? fileName : fileName + '.xlsx');
}
