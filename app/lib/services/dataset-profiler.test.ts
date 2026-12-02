import { describe, expect, it } from "vitest";

import { profileRows } from "@/app/lib/services/dataset-profiler";

describe("profileRows", () => {
  it("calculates exact numeric summaries for a small dataset", () => {
    const result = profileRows(
      ["Age"],
      [[10], [20], [30], [40]],
    );

    const column = result.columns[0];

    expect(result.rowCount).toBe(4);
    expect(column.dataType).toBe("number");
    expect(column.numeric).not.toBeNull();

    expect(column.numeric).toMatchObject({
      count: 4,
      mean: 25,
      median: 25,
      medianMethod: "exact",
      min: 10,
      max: 40,
    });

    expect(
      column.numeric?.populationStandardDeviation,
    ).toBeCloseTo(Math.sqrt(125));
  });

  it("recognizes numeric strings as numbers", () => {
    const result = profileRows(
      ["Amount"],
      [["10.5"], ["20"], ["30.5"]],
    );

    expect(result.columns[0].dataType).toBe("number");
    expect(result.columns[0].numeric?.mean).toBeCloseTo(20.333333);
  });

  it("calculates missing-value counts and percentages", () => {
    const result = profileRows(
      ["Score"],
      [[10], [null], [""], ["   "], [40]],
    );

    const column = result.columns[0];

    expect(column.totalCount).toBe(5);
    expect(column.nonMissingCount).toBe(2);
    expect(column.missingCount).toBe(3);
    expect(column.missingPercentage).toBe(60);
    expect(column.numeric?.mean).toBe(25);
  });

  it("classifies mixed numeric and text columns as mixed", () => {
    const result = profileRows(
      ["Value"],
      [["12"], ["unknown"], ["15"]],
    );

    expect(result.columns[0].dataType).toBe("mixed");
    expect(result.columns[0].numeric).toBeNull();
  });

  it("recognizes boolean columns", () => {
    const result = profileRows(
      ["Active"],
      [["true"], ["false"], ["TRUE"]],
    );

    expect(result.columns[0].dataType).toBe("boolean");
    expect(result.columns[0].numeric).toBeNull();
  });

  it("recognizes ISO date columns", () => {
    const result = profileRows(
      ["Created"],
      [["2026-01-15"], ["2026-02-20"]],
    );

    expect(result.columns[0].dataType).toBe("date");
    expect(result.columns[0].numeric).toBeNull();
  });

  it("marks median approximate when the sample limit is reached", () => {
    const result = profileRows(
      ["Value"],
      [[1], [2], [3], [4], [5], [6]],
      { maxMedianSamples: 2 },
    );

    expect(result.columns[0].numeric?.medianMethod).toBe("approximate");
    expect(result.columns[0].numeric?.count).toBe(6);
  });

  it("marks unique counts approximate when the tracking cap is reached", () => {
    const result = profileRows(
      ["Category"],
      [["A"], ["B"], ["C"], ["D"]],
      { maxUniqueValues: 2 },
    );

    expect(result.columns[0].uniqueCount).toBe(2);
    expect(result.columns[0].uniqueCountMethod).toBe("approximate");
  });

  it("returns bounded top category frequencies", () => {
    const result = profileRows(
      ["Category"],
      [["A"], ["A"], ["B"], ["C"], ["C"], ["C"]],
      { topCategoryCount: 2 },
    );

    const column = result.columns[0];

    expect(column.topValues).toHaveLength(2);
    expect(column.topValues[0]).toMatchObject({
      value: "C",
      count: 4,
      error: 1,
    });
    expect(
      column.topValues[0].count - column.topValues[0].error,
    ).toBe(3);
    expect(column.frequenciesMethod).toBe("approximate");
  });

  it("returns unknown for columns containing only missing values", () => {
    const result = profileRows(
      ["Empty"],
      [[null], [""], ["   "]],
    );

    expect(result.columns[0].dataType).toBe("unknown");
    expect(result.columns[0].missingCount).toBe(3);
    expect(result.columns[0].numeric).toBeNull();
  });

  it("rejects datasets without column names", () => {
    expect(() => profileRows([], [])).toThrow(
      "At least one column is required for profiling.",
    );
  });

  it("rejects rows containing more values than the headers", () => {
    expect(() =>
      profileRows(["Name"], [["Alice", "Unexpected"]]),
    ).toThrow(
      "A data row contains more values than the column headers.",
    );
  });

  it("rejects invalid profiling limits", () => {
    expect(() =>
      profileRows(
        ["Value"],
        [[10]],
        { maxUniqueValues: 0 },
      ),
    ).toThrow("Invalid profiling option: maxUniqueValues.");
  });

  it("calculates a finite median for repeated maximum finite values", () => {
    const result = profileRows(
      ["Value"],
      [[Number.MAX_VALUE], [Number.MAX_VALUE]],
    );

    const numeric = result.columns[0].numeric!;

    expect(numeric.mean).toBe(Number.MAX_VALUE);
    expect(numeric.median).toBe(Number.MAX_VALUE);
    expect(numeric.populationStandardDeviation).toBe(0);
    expect(Number.isFinite(numeric.mean)).toBe(true);
    expect(Number.isFinite(numeric.median)).toBe(true);
    expect(Number.isFinite(numeric.populationStandardDeviation)).toBe(true);
  });

  it("calculates finite statistics for opposite maximum finite values", () => {
    const result = profileRows(
      ["Value"],
      [[Number.MAX_VALUE], [-Number.MAX_VALUE]],
    );

    const numeric = result.columns[0].numeric!;

    expect(numeric.mean).toBe(0);
    expect(numeric.median).toBe(0);
    expect(numeric.populationStandardDeviation).toBe(Number.MAX_VALUE);
    expect(Number.isFinite(numeric.mean)).toBe(true);
    expect(Number.isFinite(numeric.median)).toBe(true);
    expect(Number.isFinite(numeric.populationStandardDeviation)).toBe(true);
  });

  it("preserves the mean across values with very different magnitudes", () => {
    const result = profileRows(
      ["Value"],
      [[Number.MAX_VALUE], [1], [-Number.MAX_VALUE]],
    );

    const numeric = result.columns[0].numeric!;

    expect(numeric.mean).toBeCloseTo(1 / 3, 12);
    expect(Number.isFinite(numeric.mean)).toBe(true);
    expect(Number.isFinite(numeric.median)).toBe(true);
    expect(Number.isFinite(numeric.populationStandardDeviation)).toBe(true);
  });
});
