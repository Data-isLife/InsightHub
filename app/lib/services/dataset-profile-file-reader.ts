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
} from "@/app/lib/services/dataset-file-processor";

import {
  createDatasetProfiler,
  type DatasetProfile,
  type ProfileOptions,
} from "@/app/lib/services/dataset-profiler";

import {
  createDatasetDuplicateDetector,
  type DatasetDuplicateDetector,
  type DuplicateDetectionOptions,
  type DuplicateDetectionResult,
} from "@/app/lib/services/dataset-duplicate-detector";

export type ProfiledDatasetFile = {
  fileName: string;
  fileType: "CSV" | "XLSX";
  profile: DatasetProfile;
  worksheetName?: string;
};

export type QualityAssessedDatasetFile = ProfiledDatasetFile & {
  duplicateDetection: DuplicateDetectionResult;
};

type ProcessedDatasetFile = ProfiledDatasetFile & {
  duplicateDetection?: DuplicateDetectionResult;
};

export async function profileDatasetFile(
  file: File,
  options: ProfileOptions = {},
): Promise<ProfiledDatasetFile> {
  const result = await processDatasetFile(file, options);

  return {
    fileName: result.fileName,
    fileType: result.fileType,
    profile: result.profile,
    ...(result.worksheetName
      ? { worksheetName: result.worksheetName }
      : {}),
  };
}

export async function profileDatasetFileWithDuplicates(
  file: File,
  profileOptions: ProfileOptions = {},
  duplicateOptions: DuplicateDetectionOptions = {},
): Promise<QualityAssessedDatasetFile> {
  const result = await processDatasetFile(
    file,
    profileOptions,
    duplicateOptions,
  );

  if (!result.duplicateDetection) {
    throw new Error("Duplicate detection was not initialized.");
  }

  return {
    fileName: result.fileName,
    fileType: result.fileType,
    profile: result.profile,
    duplicateDetection: result.duplicateDetection,
    ...(result.worksheetName
      ? { worksheetName: result.worksheetName }
      : {}),
  };
}

async function processDatasetFile(
  file: File,
  options: ProfileOptions,
  duplicateOptions?: DuplicateDetectionOptions,
): Promise<ProcessedDatasetFile> {
  const fileType = validateFileBasics(file);

  if (fileType === "CSV") {
    return profileCsv(file, options, duplicateOptions);
  }

  return profileXlsx(file, options, duplicateOptions);
}

async function profileCsv(
  file: File,
  options: ProfileOptions,
  duplicateOptions?: DuplicateDetectionOptions,
): Promise<ProcessedDatasetFile> {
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

  let headers: string[] | null = null;
  let profiler: ReturnType<typeof createDatasetProfiler> | null = null;
  let duplicateDetector: DatasetDuplicateDetector | null = null;
  let rowCount = 0;

  try {
    for await (const rawRecord of parser) {
      const record = rawRecord as unknown[];

      if (isEmptyRecord(record)) continue;

      if (!headers) {
        if (record.length > DATASET_LIMITS.maxColumns) {
          throw new DatasetFileError(
            "TOO_MANY_COLUMNS",
            "The CSV file contains too many columns.",
          );
        }

        headers = makeUniqueHeaders(record);
        profiler = createDatasetProfiler(headers, options);

        if (duplicateOptions !== undefined) {
          duplicateDetector = createDatasetDuplicateDetector(
            headers.length,
            duplicateOptions,
          );
        }

        continue;
      }

      if (record.length !== headers.length) {
        throw new DatasetFileError(
          "INCONSISTENT_COLUMNS",
          `A CSV row has ${record.length} fields, but ${headers.length} were expected.`,
        );
      }

      rowCount++;

      if (rowCount > DATASET_LIMITS.maxRows) {
        throw new DatasetFileError(
          "TOO_MANY_ROWS",
          "The dataset exceeds the maximum allowed number of rows.",
        );
      }

      const normalizedRow = record.map(toCellValue);

      profiler!.addRow(normalizedRow);
      duplicateDetector?.addRow(normalizedRow);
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

  if (!headers || headers.length === 0 || !profiler) {
    throw new DatasetFileError(
      "EMPTY_DATASET",
      "No column headers were found in the CSV file.",
    );
  }

  if (rowCount === 0) {
    throw new DatasetFileError(
      "EMPTY_DATASET",
      "The CSV file contains headers but no data rows.",
    );
  }

  return {
    fileName: file.name,
    fileType: "CSV",
    profile: profiler.finish(),
    ...(duplicateDetector
      ? { duplicateDetection: duplicateDetector.finish() }
      : {}),
  };
}

async function profileXlsx(
  file: File,
  options: ProfileOptions,
  duplicateOptions?: DuplicateDetectionOptions,
): Promise<ProcessedDatasetFile> {
  await validateXlsxSignature(file);

  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());

    for (const worksheet of workbook.worksheets) {
      let headers: string[] | null = null;
      let profiler: ReturnType<typeof createDatasetProfiler> | null = null;
      let duplicateDetector: DatasetDuplicateDetector | null = null;
      let rowCount = 0;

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
          profiler = createDatasetProfiler(headers, options);

          if (duplicateOptions !== undefined) {
            duplicateDetector = createDatasetDuplicateDetector(
              headers.length,
              duplicateOptions,
            );
          }

          continue;
        }

        if (values.length > headers.length) {
          throw new DatasetFileError(
            "INCONSISTENT_COLUMNS",
            "An Excel row contains more columns than the header row.",
          );
        }

        rowCount++;

        if (rowCount > DATASET_LIMITS.maxRows) {
          throw new DatasetFileError(
            "TOO_MANY_ROWS",
            "The worksheet exceeds the maximum allowed number of rows.",
          );
        }

        const normalizedRow = values.map(toCellValue);

        profiler!.addRow(normalizedRow);
        duplicateDetector?.addRow(normalizedRow);
      }

      if (headers && profiler && rowCount > 0) {
        return {
          fileName: file.name,
          fileType: "XLSX",
          profile: profiler.finish(),
          duplicateDetection: duplicateDetector?.finish(),
          worksheetName: worksheet.name,
        };
      }
    }
  } catch (error) {
    if (error instanceof DatasetFileError) throw error;

    throw new DatasetFileError(
      "MALFORMED_FILE",
      "The Excel workbook could not be read. It may be corrupted or invalid.",
    );
  }

  throw new DatasetFileError(
    "EMPTY_DATASET",
    "No worksheet containing both headers and data was found.",
  );
}