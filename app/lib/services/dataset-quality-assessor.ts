import type { DatasetProfile } from "./dataset-profiler";
import type { DuplicateDetectionResult } from "./dataset-duplicate-detector";

export type DatasetQualityRecommendation = {
  code: string;
  severity: "info" | "warning";
  title: string;
  description: string;
  affectedColumns?: string[];
};

export type DatasetQualityAssessment = {
  completeness: {
    totalCells: number;
    nonMissingCells: number;
    missingCells: number;
    completenessPercentage: number;
    missingPercentage: number;
    columnsWithMissingValues: number;
    columns: Array<{
      name: string;
      missingCount: number;
      missingPercentage: number;
    }>;
  };
  duplicates: DuplicateDetectionResult;
  structure: {
    mixedTypeColumns: string[];
    emptyColumns: string[];
    constantColumns: string[];
    mixedTypeCount: number;
    emptyColumnCount: number;
    constantColumnCount: number;
  };
  recommendations: DatasetQualityRecommendation[];
};

function assertNonNegativeSafeInteger(
  value: number,
  field: string,
): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid quality assessment input: " + field + ".");
  }
}

function validateProfile(profile: DatasetProfile): void {
  if (
    !Number.isSafeInteger(profile.rowCount) ||
    profile.rowCount < 1 ||
    !Number.isSafeInteger(profile.columnCount) ||
    profile.columnCount < 1 ||
    profile.columns.length !== profile.columnCount
  ) {
    throw new Error("Invalid dataset profile dimensions.");
  }

  const totalCells = profile.rowCount * profile.columnCount;

  if (!Number.isSafeInteger(totalCells)) {
    throw new Error("Dataset cell count exceeds the safe integer limit.");
  }

  for (const column of profile.columns) {
    assertNonNegativeSafeInteger(column.totalCount, "totalCount");
    assertNonNegativeSafeInteger(column.nonMissingCount, "nonMissingCount");
    assertNonNegativeSafeInteger(column.missingCount, "missingCount");
    assertNonNegativeSafeInteger(column.uniqueCount, "uniqueCount");

    if (
      column.totalCount !== profile.rowCount ||
      column.nonMissingCount + column.missingCount !== profile.rowCount ||
      column.uniqueCount > column.nonMissingCount
    ) {
      throw new Error(
        "Inconsistent profile statistics for column: " + column.name + ".",
      );
    }

    if (
      column.uniqueCountMethod !== "exact" &&
      column.uniqueCountMethod !== "approximate"
    ) {
      throw new Error(
        "Invalid unique count method for column: " + column.name + ".",
      );
    }

    if (
      column.dataType !== "number" &&
      column.dataType !== "text" &&
      column.dataType !== "boolean" &&
      column.dataType !== "date" &&
      column.dataType !== "mixed" &&
      column.dataType !== "unknown"
    ) {
      throw new Error(
        "Invalid data type for column: " + column.name + ".",
      );
    }
  }
}

function validateDuplicateDetection(
  result: DuplicateDetectionResult,
  expectedRowCount: number,
): void {
  assertNonNegativeSafeInteger(result.rowCount, "duplicate rowCount");
  assertNonNegativeSafeInteger(result.duplicateRows, "duplicateRows");
  assertNonNegativeSafeInteger(result.duplicateGroups, "duplicateGroups");
  assertNonNegativeSafeInteger(
    result.trackedFingerprints,
    "trackedFingerprints",
  );
  assertNonNegativeSafeInteger(result.untrackedRows, "untrackedRows");

  if (
    result.rowCount !== expectedRowCount ||
    result.duplicateGroups > result.duplicateRows ||
    result.trackedFingerprints > result.rowCount ||
    result.duplicateRows > result.rowCount ||
    result.untrackedRows > result.rowCount ||
    result.trackedFingerprints +
      result.duplicateRows +
      result.untrackedRows !== result.rowCount ||
    (result.detectionComplete && result.untrackedRows !== 0) ||
    (!result.detectionComplete && result.untrackedRows === 0)
  ) {
    throw new Error("Inconsistent duplicate detection results.");
  }
}

export function assessDatasetQuality(
  profile: DatasetProfile,
  duplicateDetection: DuplicateDetectionResult,
): DatasetQualityAssessment {
  validateProfile(profile);
  validateDuplicateDetection(duplicateDetection, profile.rowCount);

  const totalCells = profile.rowCount * profile.columnCount;

  const missingCells = profile.columns.reduce(
    (total, column) => total + column.missingCount,
    0,
  );

  const nonMissingCells = totalCells - missingCells;

  const completenessPercentage =
    (nonMissingCells / totalCells) * 100;

  const missingPercentage = (missingCells / totalCells) * 100;

  const columnsWithMissingValues = profile.columns
    .filter((column) => column.missingCount > 0)
    .map((column) => ({
      name: column.name,
      missingCount: column.missingCount,
      missingPercentage:
        (column.missingCount / column.totalCount) * 100,
    }));

  const mixedTypeColumns = profile.columns
    .filter((column) => column.dataType === "mixed")
    .map((column) => column.name);

  const emptyColumns = profile.columns
    .filter((column) => column.nonMissingCount === 0)
    .map((column) => column.name);

  const constantColumns = profile.columns
    .filter(
      (column) =>
        column.uniqueCountMethod === "exact" &&
        column.uniqueCount === 1 &&
        column.nonMissingCount >= 2,
    )
    .map((column) => column.name);

  const recommendations: DatasetQualityRecommendation[] = [];

  if (missingCells > 0) {
    recommendations.push({
      code: "review_missing_values",
      severity: "warning",
      title: "Review missing values",
      description:
        "Some dataset cells are missing. Investigate the missingness before choosing an appropriate treatment.",
      affectedColumns: columnsWithMissingValues.map(
        (column) => column.name,
      ),
    });
  }

  if (duplicateDetection.duplicateRows > 0) {
    recommendations.push({
      code: "review_duplicate_rows",
      severity: "warning",
      title: "Review duplicate rows",
      description:
        "Repeated rows were detected. Determine whether they represent legitimate repeated observations or unintended duplicates.",
    });
  }

  if (!duplicateDetection.detectionComplete) {
    recommendations.push({
      code: "duplicate_detection_incomplete",
      severity: "warning",
      title: "Duplicate detection was incomplete",
      description:
        "The fingerprint tracking limit was reached. Reported duplicates are confirmed findings among tracked rows; additional duplicates may exist in untracked rows.",
    });
  }

  if (emptyColumns.length > 0) {
    recommendations.push({
      code: "review_empty_columns",
      severity: "warning",
      title: "Review empty columns",
      description:
        "These columns contain no non-missing values. Consider removing them if they are not required.",
      affectedColumns: emptyColumns,
    });
  }

  if (mixedTypeColumns.length > 0) {
    recommendations.push({
      code: "standardize_mixed_types",
      severity: "warning",
      title: "Standardize mixed data types",
      description:
        "These columns contain values classified as different data types. Review their representations and standardize them where appropriate.",
      affectedColumns: mixedTypeColumns,
    });
  }

  if (constantColumns.length > 0) {
    recommendations.push({
      code: "review_constant_columns",
      severity: "info",
      title: "Review constant columns",
      description:
        "These columns contain the same non-missing value throughout the assessed rows. Consider whether they contribute useful analytical information.",
      affectedColumns: constantColumns,
    });
  }

  return {
    completeness: {
      totalCells,
      nonMissingCells,
      missingCells,
      completenessPercentage,
      missingPercentage,
      columnsWithMissingValues: columnsWithMissingValues.length,
      columns: columnsWithMissingValues,
    },
    duplicates: { ...duplicateDetection },
    structure: {
      mixedTypeColumns,
      emptyColumns,
      constantColumns,
      mixedTypeCount: mixedTypeColumns.length,
      emptyColumnCount: emptyColumns.length,
      constantColumnCount: constantColumns.length,
    },
    recommendations,
  };
}