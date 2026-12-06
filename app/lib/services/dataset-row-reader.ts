import { parse } from "csv-parse";
import ExcelJS from "exceljs";

import {
  DATASET_LIMITS,
  DatasetFileError,
  createNodeStream,
  getExcelRowValues,
  isEmptyRecord,
  makeUniqueHeaders,
  toCellValue,
  validateFileBasics,
  validateXlsxSignature,
  type DatasetCellValue,
} from "@/app/lib/services/dataset-file-processor";
export type DatasetRowEvent =
  | {
      type: "header";
      columns: string[];
      worksheetName?: string;
    }
  | {
      type: "row";
      rowNumber: number;
      values: DatasetCellValue[];
    };

export async function* iterateDatasetRows(
  file: File,
): AsyncGenerator<DatasetRowEvent> {
  const fileType = validateFileBasics(file);

  if (fileType === "CSV") {
    const source = createNodeStream(file);

    const parser = parse({
      bom: true,
      encoding: "utf8",
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
      max_record_size: DATASET_LIMITS.maxCsvRecordSize,
    });

    source.on("error", (error) => {
      parser.destroy(error);
    });

    source.pipe(parser);

    let columns: string[] | null = null;
    let rowNumber = 0;

    try {
      for await (const rawRecord of parser) {
        const record = rawRecord as unknown[];

        if (isEmptyRecord(record)) continue;

        if (!columns) {
          if (record.length > DATASET_LIMITS.maxColumns) {
            throw new DatasetFileError(
              "TOO_MANY_COLUMNS",
              "The CSV file contains too many columns.",
            );
          }

          columns = makeUniqueHeaders(record);

          yield {
            type: "header",
            columns,
          };

          continue;
        }

        if (record.length !== columns.length) {
          throw new DatasetFileError(
            "INCONSISTENT_COLUMNS",
            `A CSV row has ${record.length} fields, but ${columns.length} were expected.`,
          );
        }

        rowNumber++;

        if (rowNumber > DATASET_LIMITS.maxRows) {
          throw new DatasetFileError(
            "TOO_MANY_ROWS",
            "The dataset exceeds the maximum allowed number of rows.",
          );
        }

        yield {
          type: "row",
          rowNumber,
          values: record.map(toCellValue),
        };
      }
    } catch (error) {
      if (error instanceof DatasetFileError) throw error;

      throw new DatasetFileError(
        "MALFORMED_FILE",
        "The CSV file could not be parsed. Check its encoding, quoting and structure.",
      );
    } finally {
      parser.destroy();
      source.destroy();
    }

    if (!columns || rowNumber === 0) {
      throw new DatasetFileError(
        "EMPTY_DATASET",
        "The CSV file must contain column headers and at least one data row.",
      );
    }

    return;
  }

  await validateXlsxSignature(file);

  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());

    let selectedWorksheet: ExcelJS.Worksheet | null = null;
    let selectedColumns: string[] | null = null;

    // Select the first worksheet containing both headers and data.
    for (const worksheet of workbook.worksheets) {
      let headers: string[] | null = null;
      let hasData = false;

      for (
        let rowNumber = 1;
        rowNumber <= worksheet.rowCount;
        rowNumber++
      ) {
        const values = getExcelRowValues(
          worksheet.getRow(rowNumber),
        );

        if (isEmptyRecord(values)) continue;

        if (!headers) {
          if (values.length > DATASET_LIMITS.maxColumns) {
            throw new DatasetFileError(
              "TOO_MANY_COLUMNS",
              "The Excel worksheet contains too many columns.",
            );
          }

          headers = makeUniqueHeaders(values);
          continue;
        }

        hasData = true;
        break;
      }

      if (headers && hasData) {
        selectedWorksheet = worksheet;
        selectedColumns = headers;
        break;
      }
    }

    if (!selectedWorksheet || !selectedColumns) {
      throw new DatasetFileError(
        "EMPTY_DATASET",
        "No worksheet containing both headers and data was found.",
      );
    }

    yield {
      type: "header",
      columns: selectedColumns,
      worksheetName: selectedWorksheet.name,
    };

    let foundHeaders = false;
    let rowNumber = 0;

    for (
      let index = 1;
      index <= selectedWorksheet.rowCount;
      index++
    ) {
      const values = getExcelRowValues(
        selectedWorksheet.getRow(index),
      );

      if (isEmptyRecord(values)) continue;

      if (!foundHeaders) {
        foundHeaders = true;
        continue;
      }

      if (values.length > selectedColumns.length) {
        throw new DatasetFileError(
          "INCONSISTENT_COLUMNS",
          "An Excel row contains more columns than the header row.",
        );
      }

      rowNumber++;

      if (rowNumber > DATASET_LIMITS.maxRows) {
        throw new DatasetFileError(
          "TOO_MANY_ROWS",
          "The worksheet exceeds the maximum allowed number of rows.",
        );
      }

      yield {
        type: "row",
        rowNumber,
        values: selectedColumns.map((_, columnIndex) =>
          toCellValue(values[columnIndex]),
        ),
      };
    }
  } catch (error) {
    if (error instanceof DatasetFileError) throw error;

    throw new DatasetFileError(
      "MALFORMED_FILE",
      "The Excel workbook could not be read. It may be corrupted or invalid.",
    );
  }
}
