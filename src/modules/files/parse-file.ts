import { UnsupportedMediaTypeError } from "../../common/errors/app-error.js";
import type { ParsedTablePreview } from "./files.types.js";
import { parseCsv } from "./parsers/csv.parser.js";
import { parseExcel } from "./parsers/excel.parser.js";

function getExtension(filename: string): string {
  const match = /\.[^.]+$/.exec(filename);
  return match ? match[0].toLowerCase() : "";
}

export async function parseTabularFile(
  originalName: string,
  buffer: Buffer,
  maxRows: number,
): Promise<ParsedTablePreview> {
  const extension = getExtension(originalName);

  switch (extension) {
    case ".csv":
      return parseCsv(buffer, maxRows);
    case ".xlsx":
      return parseExcel(buffer, maxRows);
    default:
      throw new UnsupportedMediaTypeError(
        `Unsupported file extension "${extension}". Only .csv and .xlsx are supported`,
      );
  }
}
