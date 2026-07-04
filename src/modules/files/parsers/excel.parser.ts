import ExcelJS from "exceljs";
import { BadRequestError } from "../../../common/errors/app-error.js";
import type { ParsedTablePreview } from "../files.types.js";

export async function parseExcel(
  buffer: Buffer,
  maxRows: number,
): Promise<ParsedTablePreview> {
  const workbook = new ExcelJS.Workbook();

  try {
    // exceljs ships a stale global `Buffer` ambient declaration (merged
    // with `ArrayBuffer`) that conflicts with modern Node `Buffer` types.
    // The runtime value is a plain Buffer; `any` sidesteps the broken
    // structural check caused by that third-party type declaration.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await workbook.xlsx.load(buffer as any);
  } catch (error) {
    throw new BadRequestError(
      `Unable to parse Excel file: ${(error as Error).message}`,
    );
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new BadRequestError("Excel file does not contain any worksheets");
  }

  const headerRow = worksheet.getRow(1);
  const columns = (headerRow.values as unknown[])
    .slice(1)
    .map((value, index) => (value ? String(value) : `column_${index + 1}`));

  const rows: Array<Record<string, unknown>> = [];
  const totalDataRows = Math.max(worksheet.rowCount - 1, 0);

  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber++) {
    if (rows.length >= maxRows) break;

    const row = worksheet.getRow(rowNumber);
    if (row.cellCount === 0) continue;

    const values = row.values as unknown[];
    const record: Record<string, unknown> = {};
    columns.forEach((column, index) => {
      record[column] = values[index + 1] ?? null;
    });
    rows.push(record);
  }

  return {
    columns,
    rows,
    totalRowCount: totalDataRows,
    truncated: totalDataRows > maxRows,
  };
}
