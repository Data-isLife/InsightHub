import { createHash } from "node:crypto";

export type DuplicateDetectionOptions = {
  maxFingerprints?: number;
};

export type DuplicateDetectionResult = {
  rowCount: number;
  duplicateRows: number;
  duplicateGroups: number;
  trackedFingerprints: number;
  untrackedRows: number;
  detectionComplete: boolean;
};

export type DatasetDuplicateDetector = {
  addRow(row: readonly unknown[]): void;
  finish(): DuplicateDetectionResult;
};

const DEFAULT_MAX_FINGERPRINTS = 50_000;

function canonicalizeCell(value: unknown): unknown {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return { type: "null" };
  }

  if (typeof value === "string") {
    return { type: "string", value };
  }

  if (typeof value === "number") {
    return Number.isFinite(value)
      ? { type: "number", value }
      : { type: "null" };
  }

  if (typeof value === "boolean") {
    return { type: "boolean", value };
  }

  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) {
      return { type: "null" };
    }

    return { type: "date", value: value.toISOString() };
  }

  throw new Error("Unsupported cell value for duplicate detection.");
}

function fingerprintRow(
  row: readonly unknown[],
  columnCount: number,
): string {
  if (row.length > columnCount) {
    throw new Error(
      "A data row contains more values than the column headers.",
    );
  }

  const canonicalRow = Array.from(
    { length: columnCount },
    (_, index) => canonicalizeCell(row[index]),
  );

  return createHash("sha256")
    .update(JSON.stringify(canonicalRow), "utf8")
    .digest("hex");
}

export function createDatasetDuplicateDetector(
  columnCount: number,
  options: DuplicateDetectionOptions = {},
): DatasetDuplicateDetector {
  if (!Number.isSafeInteger(columnCount) || columnCount < 1) {
    throw new Error("At least one column is required for duplicate detection.");
  }

  const maxFingerprints =
    options.maxFingerprints ?? DEFAULT_MAX_FINGERPRINTS;

  if (!Number.isSafeInteger(maxFingerprints) || maxFingerprints < 1) {
    throw new Error("Invalid duplicate detection option: maxFingerprints.");
  }

  const fingerprints = new Map<string, number>();

  let rowCount = 0;
  let duplicateRows = 0;
  let duplicateGroups = 0;
  let untrackedRows = 0;
  let detectionComplete = true;
  let finished = false;

  function addRow(row: readonly unknown[]): void {
    if (finished) {
      throw new Error(
        "Cannot add rows after duplicate detection has finished.",
      );
    }

    const fingerprint = fingerprintRow(row, columnCount);
    rowCount++;

    const existingCount = fingerprints.get(fingerprint);

    if (existingCount !== undefined) {
      if (existingCount === 1) {
        duplicateGroups++;
      }

      fingerprints.set(fingerprint, existingCount + 1);
      duplicateRows++;
      return;
    }

    if (fingerprints.size < maxFingerprints) {
      fingerprints.set(fingerprint, 1);
      return;
    }

    detectionComplete = false;
    untrackedRows++;
  }

  function finish(): DuplicateDetectionResult {
    if (finished) {
      throw new Error(
        "Duplicate detection has already been finalized.",
      );
    }

    finished = true;

    return {
      rowCount,
      duplicateRows,
      duplicateGroups,
      trackedFingerprints: fingerprints.size,
      untrackedRows,
      detectionComplete,
    };
  }

  return { addRow, finish };
}