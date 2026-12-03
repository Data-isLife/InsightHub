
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

export type DatasetExplorerOptions = {
  page?: number;
  pageSize?: number;
  search?: string;
  filterColumn?: string;
  filterValue?: string;
  sortBy?: string;
  sortDirection?: "asc" | "desc";
};

export type DatasetExplorerRow = {
  rowNumber: number;
  values: Record<string, DatasetCellValue>;
};

export type DatasetExplorerResult = {
  fileName: string;
  fileType: "CSV" | "XLSX";
  worksheetName?: string;
  columns: string[];
  rows: DatasetExplorerRow[];
  page: number;
  pageSize: number;
  totalRows: number;
  totalPages: number;
  search: string;
  filterColumn: string | null;
  filterValue: string;
  sortBy: string | null;
  sortDirection: "asc" | "desc";
};

export class DatasetExplorerError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400,
  ) {
    super(message);
    this.name = "DatasetExplorerError";
  }
}

const ALLOWED_PAGE_SIZES = [25, 50, 100] as const;
const MAX_PAGE = 1_000;

type DatasetRowEvent =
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

type SortCandidate = {
  rowNumber: number;
  value: DatasetCellValue;
};

type NormalizedOptions = {
  page: number;
  pageSize: number;
  search: string;
  filterColumn: string | null;
  filterValue: string;
  sortBy: string | null;
  sortDirection: "asc" | "desc";
};

function normalizeOptions(
  options: DatasetExplorerOptions,
): NormalizedOptions {
  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? 25;
  const search = options.search?.trim() ?? "";
  const filterColumn = options.filterColumn?.trim() || null;
  const filterValue = options.filterValue?.trim() ?? "";
  const sortBy = options.sortBy?.trim() || null;
  const sortDirection = options.sortDirection ?? "asc";

  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    throw new DatasetExplorerError(
      `Page must be between 1 and ${MAX_PAGE}.`,
    );
  }

  if (
    !ALLOWED_PAGE_SIZES.includes(
      pageSize as (typeof ALLOWED_PAGE_SIZES)[number],
    )
  ) {
    throw new DatasetExplorerError(
      "Page size must be 25, 50 or 100.",
    );
  }

  if (search.length > 200 || filterValue.length > 200) {
    throw new DatasetExplorerError(
      "Search and filter values cannot exceed 200 characters.",
    );
  }

  if (
    filterColumn &&
    filterColumn.length > 256
  ) {
    throw new DatasetExplorerError(
      "The filter column name is invalid.",
    );
  }

  if (sortBy && sortBy.length > 256) {
    throw new DatasetExplorerError(
      "The sort column name is invalid.",
    );
  }

  if (
    sortDirection !== "asc" &&
    sortDirection !== "desc"
  ) {
    throw new DatasetExplorerError(
      "Sort direction must be asc or desc.",
    );
  }

  return {
    page,
    pageSize,
    search,
    filterColumn,
    filterValue,
    sortBy,
    sortDirection,
  };
}

function createRowObject(
  columns: string[],
  values: DatasetCellValue[],
): Record<string, DatasetCellValue> {
  return Object.fromEntries(
    columns.map((column, index) => [
      column,
      values[index] ?? null,
    ]),
  );
}

function matchesFilters(
  values: DatasetCellValue[],
  columns: string[],
  options: NormalizedOptions,
  filterColumnIndex: number,
): boolean {
  if (options.search) {
    const query = options.search.toLocaleLowerCase();

    const matchesSearch = values.some((value) =>
      String(value ?? "")
        .toLocaleLowerCase()
        .includes(query),
    );

    if (!matchesSearch) return false;
  }

  if (options.filterColumn && options.filterValue) {
    const value = values[filterColumnIndex];

    if (
      !String(value ?? "")
        .toLocaleLowerCase()
        .includes(options.filterValue.toLocaleLowerCase())
    ) {
      return false;
    }
  }

  return columns.length > 0;
}

function compareValues(
  left: DatasetCellValue,
  right: DatasetCellValue,
  direction: "asc" | "desc",
): number {
  // Keep missing values at the bottom in both directions.
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;

  let comparison: number;

  if (
    typeof left === "number" &&
    typeof right === "number"
  ) {
    comparison = left - right;
  } else {
    comparison = String(left).localeCompare(
      String(right),
      undefined,
      {
        numeric: true,
        sensitivity: "base",
      },
    );
  }

  return direction === "asc"
    ? comparison
    : -comparison;
}

function compareCandidates(
  left: SortCandidate,
  right: SortCandidate,
  direction: "asc" | "desc",
): number {
  const comparison = compareValues(
    left.value,
    right.value,
    direction,
  );

  // Stable sorting: preserve original dataset order for ties.
  return comparison || left.rowNumber - right.rowNumber;
}

/**
 * A max-heap keeps the worst candidate at its root.
 * This lets us retain only the best page-sized prefix of a
 * globally sorted dataset, rather than storing entire records.
 */
class CandidateHeap {
  private readonly items: SortCandidate[] = [];

  constructor(
    private readonly capacity: number,
    private readonly direction: "asc" | "desc",
  ) {}

  get size(): number {
    return this.items.length;
  }

  add(candidate: SortCandidate): void {
    if (this.capacity <= 0) return;

    if (this.items.length < this.capacity) {
      this.items.push(candidate);
      this.bubbleUp(this.items.length - 1);
      return;
    }

    if (
      compareCandidates(
        candidate,
        this.items[0],
        this.direction,
      ) < 0
    ) {
      this.items[0] = candidate;
      this.sinkDown(0);
    }
  }

  toSortedArray(): SortCandidate[] {
    return [...this.items].sort((left, right) =>
      compareCandidates(left, right, this.direction),
    );
  }

  private bubbleUp(index: number): void {
    let current = index;

    while (current > 0) {
      const parent = Math.floor((current - 1) / 2);

      if (
        compareCandidates(
          this.items[current],
          this.items[parent],
          this.direction,
        ) <= 0
      ) {
        break;
      }

      [this.items[current], this.items[parent]] = [
        this.items[parent],
        this.items[current],
      ];

      current = parent;
    }
  }

  private sinkDown(index: number): void {
    let current = index;

    while (true) {
      const left = current * 2 + 1;
      const right = current * 2 + 2;
      let largest = current;

      if (
        left < this.items.length &&
        compareCandidates(
          this.items[left],
          this.items[largest],
          this.direction,
        ) > 0
      ) {
        largest = left;
      }

      if (
        right < this.items.length &&
        compareCandidates(
          this.items[right],
          this.items[largest],
          this.direction,
        ) > 0
      ) {
        largest = right;
      }

      if (largest === current) break;

      [this.items[current], this.items[largest]] = [
        this.items[largest],
        this.items[current],
      ];

      current = largest;
    }
  }
}

async function* iterateDatasetRows(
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

export async function exploreDatasetFile(
  file: File,
  inputOptions: DatasetExplorerOptions = {},
): Promise<DatasetExplorerResult> {
  const options = normalizeOptions(inputOptions);
  const fileType = validateFileBasics(file);

  let columns: string[] = [];
  let worksheetName: string | undefined;
  let totalRows = 0;
  let filterColumnIndex = -1;
  let sortColumnIndex = -1;

  const pageStart = (options.page - 1) * options.pageSize;
  const pageEnd = pageStart + options.pageSize;

  // First pass: determine matching rows and, when sorting,
  // retain only the best candidates needed for this page.
  const heap = options.sortBy
    ? new CandidateHeap(pageEnd, options.sortDirection)
    : null;

  const unsortedRows: DatasetExplorerRow[] = [];

  for await (const event of iterateDatasetRows(file)) {
    if (event.type === "header") {
      columns = event.columns;
      worksheetName = event.worksheetName;

      if (options.filterColumn) {
        filterColumnIndex = columns.indexOf(
          options.filterColumn,
        );

        if (filterColumnIndex === -1) {
          throw new DatasetExplorerError(
            "The selected filter column does not exist.",
          );
        }
      }

      if (options.sortBy) {
        sortColumnIndex = columns.indexOf(options.sortBy);

        if (sortColumnIndex === -1) {
          throw new DatasetExplorerError(
            "The selected sort column does not exist.",
          );
        }
      }

      continue;
    }

    if (
      !matchesFilters(
        event.values,
        columns,
        options,
        filterColumnIndex,
      )
    ) {
      continue;
    }

    totalRows++;

    if (heap) {
      heap.add({
        rowNumber: event.rowNumber,
        value: event.values[sortColumnIndex],
      });
    } else if (
      totalRows > pageStart &&
      totalRows <= pageEnd
    ) {
      unsortedRows.push({
        rowNumber: event.rowNumber,
        values: createRowObject(columns, event.values),
      });
    }
  }

  if (columns.length === 0 || totalRows === 0) {
    return {
      fileName: file.name,
      fileType,
      ...(worksheetName ? { worksheetName } : {}),
      columns,
      rows: [],
      page: options.page,
      pageSize: options.pageSize,
      totalRows,
      totalPages: 0,
      search: options.search,
      filterColumn: options.filterColumn,
      filterValue: options.filterValue,
      sortBy: options.sortBy,
      sortDirection: options.sortDirection,
    };
  }

  let rows = unsortedRows;

  if (heap) {
    const sortedCandidates = heap.toSortedArray();
    const pageCandidates = sortedCandidates.slice(
      pageStart,
      pageEnd,
    );

    const requestedRowNumbers = new Set(
      pageCandidates.map((candidate) => candidate.rowNumber),
    );

    const selectedRows = new Map<
      number,
      DatasetExplorerRow
    >();

    // Second pass: retrieve only the records for the requested page.
    if (requestedRowNumbers.size > 0) {
      for await (const event of iterateDatasetRows(file)) {
        if (event.type !== "row") continue;

        if (!requestedRowNumbers.has(event.rowNumber)) {
          continue;
        }

        selectedRows.set(event.rowNumber, {
          rowNumber: event.rowNumber,
          values: createRowObject(columns, event.values),
        });

        if (selectedRows.size === requestedRowNumbers.size) {
          break;
        }
      }
    }

    rows = pageCandidates
      .map((candidate) => selectedRows.get(candidate.rowNumber))
      .filter(
        (row): row is DatasetExplorerRow => row !== undefined,
      );
  }

  return {
    fileName: file.name,
    fileType,
    ...(worksheetName ? { worksheetName } : {}),
    columns,
    rows,
    page: options.page,
    pageSize: options.pageSize,
    totalRows,
    totalPages: Math.ceil(totalRows / options.pageSize),
    search: options.search,
    filterColumn: options.filterColumn,
    filterValue: options.filterValue,
    sortBy: options.sortBy,
    sortDirection: options.sortDirection,
  };
}
