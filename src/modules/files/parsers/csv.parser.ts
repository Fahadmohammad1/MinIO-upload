import { parse } from "csv-parse/sync";
import { BadRequestError } from "../../../common/errors/app-error.js";
import type { ParsedTablePreview } from "../files.types.js";

export function parseCsv(buffer: Buffer, maxRows: number): ParsedTablePreview {
  let records: Array<Record<string, string>>;

  try {
    records = parse(buffer, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
    }) as Array<Record<string, string>>;
  } catch (error) {
    throw new BadRequestError(
      `Unable to parse CSV file: ${(error as Error).message}`,
    );
  }

  const columns = records.length > 0 ? Object.keys(records[0]!) : [];

  return {
    columns,
    rows: records.slice(0, maxRows),
    totalRowCount: records.length,
    truncated: records.length > maxRows,
  };
}
