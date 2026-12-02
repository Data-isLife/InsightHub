import { describe, expect, it } from "vitest";
import {
  assessDatasetQuality,
  type DatasetQualityAssessment,
} from "./dataset-quality-assessor";
import type {
  ColumnProfile,
  DatasetProfile,
} from "./dataset-profiler";
import type { DuplicateDetectionResult } from "./dataset-duplicate-detector";

function makeColumn(
  name: string,
  overrides: Partial<ColumnProfile> = {},
): ColumnProfile {
  return {
    name,
    dataType: "text",
    totalCount: 3,
    nonMissingCount: 3,
    missingCount: 0,
    missingPercentage: 0,
    uniqueCount: 3,
    uniqueCountMethod: "exact",
    numeric: null,
    topValues: [],
    frequenciesMethod: "exact",
    ...overrides,
  };
}

function makeProfile(
  columns: ColumnProfile[],
  rowCount = 3,
): DatasetProfile {
  return {
    rowCount,
    columnCount: columns.length,
    columns,
  };
}

function makeDuplicateResult(
  overrides: Partial<DuplicateDetectionResult> = {},
): DuplicateDetectionResult {
  return {
    rowCount: 3,
    duplicateRows: 0,
    duplicateGroups: 0,
    trackedFingerprints: 3,
    untrackedRows: 0,
    detectionComplete: true,
    ...overrides,
  };
}

function recommendationCodes(
  assessment: DatasetQualityAssessment,
): string[] {
  return assessment.recommendations.map(
    (recommendation) => recommendation.code,
  );
}

describe("assessDatasetQuality", () => {
  it("calculates dataset-wide completeness across all columns", () => {
    const profile = makeProfile([
      makeColumn("name", {
        nonMissingCount: 2,
        missingCount: 1,
        missingPercentage: 100 / 3,
        uniqueCount: 2,
      }),
      makeColumn("age"),
    ]);

    const result = assessDatasetQuality(
      profile,
      makeDuplicateResult(),
    );

    expect(result.completeness).toMatchObject({
      totalCells: 6,
      nonMissingCells: 5,
      missingCells: 1,
      columnsWithMissingValues: 1,
    });

    expect(result.completeness.completenessPercentage).toBeCloseTo(
      (5 / 6) * 100,
    );

    expect(result.completeness.missingPercentage).toBeCloseTo(
      (1 / 6) * 100,
    );

    expect(result.completeness.columns).toHaveLength(1);
    expect(result.completeness.columns[0].name).toBe("name");
    expect(result.completeness.columns[0].missingCount).toBe(1);
    expect(
      result.completeness.columns[0].missingPercentage,
    ).toBeCloseTo(100 / 3);
  });

  it("reports zero missing values for a complete dataset", () => {
    const result = assessDatasetQuality(
      makeProfile([
        makeColumn("first"),
        makeColumn("second"),
      ]),
      makeDuplicateResult(),
    );

    expect(result.completeness.missingCells).toBe(0);
    expect(result.completeness.nonMissingCells).toBe(6);
    expect(result.completeness.completenessPercentage).toBe(100);
    expect(result.completeness.missingPercentage).toBe(0);
    expect(result.completeness.columns).toEqual([]);
  });

  it("identifies empty columns correctly", () => {
    const profile = makeProfile([
      makeColumn("empty", {
        nonMissingCount: 0,
        missingCount: 3,
        missingPercentage: 100,
        uniqueCount: 0,
      }),
      makeColumn("populated"),
    ]);

    const result = assessDatasetQuality(
      profile,
      makeDuplicateResult(),
    );

    expect(result.structure.emptyColumns).toEqual(["empty"]);
    expect(result.structure.emptyColumnCount).toBe(1);
  });

  it("identifies mixed-type columns", () => {
    const result = assessDatasetQuality(
      makeProfile([
        makeColumn("mixed", { dataType: "mixed" }),
        makeColumn("text", { dataType: "text" }),
      ]),
      makeDuplicateResult(),
    );

    expect(result.structure.mixedTypeColumns).toEqual(["mixed"]);
    expect(result.structure.mixedTypeCount).toBe(1);
  });

  it("identifies constant columns only with exact cardinality and at least two observations", () => {
    const result = assessDatasetQuality(
      makeProfile([
        makeColumn("constant", {
          uniqueCount: 1,
          uniqueCountMethod: "exact",
        }),
        makeColumn("approximate", {
          uniqueCount: 1,
          uniqueCountMethod: "approximate",
        }),
        makeColumn("single_observation", {
          nonMissingCount: 1,
          missingCount: 2,
          missingPercentage: 200 / 3,
          uniqueCount: 1,
        }),
        makeColumn("variable", {
          uniqueCount: 3,
        }),
      ]),
      makeDuplicateResult(),
    );

    expect(result.structure.constantColumns).toEqual(["constant"]);
    expect(result.structure.constantColumnCount).toBe(1);
  });

  it("preserves confirmed duplicate statistics", () => {
    const duplicateResult = makeDuplicateResult({
      duplicateRows: 1,
      duplicateGroups: 1,
      trackedFingerprints: 2,
    });

    const result = assessDatasetQuality(
      makeProfile([makeColumn("name")]),
      duplicateResult,
    );

    expect(result.duplicates).toEqual(duplicateResult);
    expect(recommendationCodes(result)).toContain(
      "review_duplicate_rows",
    );
  });

  it("reports incomplete duplicate detection without overstating its findings", () => {
    const duplicateResult = makeDuplicateResult({
      rowCount: 3,
      duplicateRows: 0,
      duplicateGroups: 0,
      trackedFingerprints: 2,
      untrackedRows: 1,
      detectionComplete: false,
    });

    const result = assessDatasetQuality(
      makeProfile([makeColumn("name")]),
      duplicateResult,
    );

    expect(result.duplicates.detectionComplete).toBe(false);
    expect(result.duplicates.untrackedRows).toBe(1);

    expect(recommendationCodes(result)).toContain(
      "duplicate_detection_incomplete",
    );

    expect(recommendationCodes(result)).not.toContain(
      "review_duplicate_rows",
    );
  });

  it("generates recommendations only for confirmed findings", () => {
    const profile = makeProfile([
      makeColumn("empty", {
        nonMissingCount: 0,
        missingCount: 3,
        missingPercentage: 100,
        uniqueCount: 0,
      }),
      makeColumn("mixed", {
        dataType: "mixed",
        nonMissingCount: 2,
        missingCount: 1,
        missingPercentage: 100 / 3,
        uniqueCount: 2,
      }),
      makeColumn("constant", {
        uniqueCount: 1,
      }),
    ]);

    const result = assessDatasetQuality(
      profile,
      makeDuplicateResult({
        duplicateRows: 1,
        duplicateGroups: 1,
        trackedFingerprints: 2,
      }),
    );

    expect(recommendationCodes(result)).toEqual(
      expect.arrayContaining([
        "review_missing_values",
        "review_duplicate_rows",
        "review_empty_columns",
        "standardize_mixed_types",
        "review_constant_columns",
      ]),
    );
  });

  it("returns no recommendations when no assessed issues are found", () => {
    const result = assessDatasetQuality(
      makeProfile([
        makeColumn("first"),
        makeColumn("second"),
      ]),
      makeDuplicateResult(),
    );

    expect(result.recommendations).toEqual([]);
    expect(result.structure.mixedTypeCount).toBe(0);
    expect(result.structure.emptyColumnCount).toBe(0);
    expect(result.structure.constantColumnCount).toBe(0);
  });

  it("rejects invalid dataset dimensions", () => {
    const profile = makeProfile([makeColumn("name")]);

    expect(() =>
      assessDatasetQuality(
        { ...profile, rowCount: 0 },
        makeDuplicateResult(),
      ),
    ).toThrow("Invalid dataset profile dimensions.");
  });

  it("rejects mismatched profile column counts", () => {
    const profile = makeProfile([makeColumn("name")]);

    expect(() =>
      assessDatasetQuality(
        { ...profile, columnCount: 2 },
        makeDuplicateResult(),
      ),
    ).toThrow("Invalid dataset profile dimensions.");
  });

  it("rejects inconsistent per-column counts", () => {
    const profile = makeProfile([
      makeColumn("name", {
        nonMissingCount: 2,
        missingCount: 0,
      }),
    ]);

    expect(() =>
      assessDatasetQuality(profile, makeDuplicateResult()),
    ).toThrow("Inconsistent profile statistics for column: name.");
  });

  it("rejects duplicate detection results with a mismatched row count", () => {
    expect(() =>
      assessDatasetQuality(
        makeProfile([makeColumn("name")]),
        makeDuplicateResult({ rowCount: 2 }),
      ),
    ).toThrow("Inconsistent duplicate detection results.");
  });

  it("rejects duplicate detection results with inconsistent row accounting", () => {
    expect(() =>
      assessDatasetQuality(
        makeProfile([makeColumn("name")]),
        makeDuplicateResult({
          trackedFingerprints: 2,
          duplicateRows: 0,
          untrackedRows: 0,
        }),
      ),
    ).toThrow("Inconsistent duplicate detection results.");
  });

  it("rejects incomplete detection without untracked rows", () => {
    expect(() =>
      assessDatasetQuality(
        makeProfile([makeColumn("name")]),
        makeDuplicateResult({
          detectionComplete: false,
          untrackedRows: 0,
        }),
      ),
    ).toThrow("Inconsistent duplicate detection results.");
  });
});