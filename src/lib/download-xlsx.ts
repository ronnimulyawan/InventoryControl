import * as XLSX from 'xlsx';
import { saveBlob } from './download';

/** Unduh workbook XLSX memakai Blob + anchor yang konsisten. */
export function downloadWorkbook(wb: XLSX.WorkBook, filename: string): void {
  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const safeName = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  saveBlob(blob, safeName);
}
