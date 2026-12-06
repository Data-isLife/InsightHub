import { describe, expect, it } from "vitest";

import { generateDatasetVisualizations } from "./dataset-visualization-engine";

function createCsvFile(content: string): File {
  return new File([content], "visualization-test.csv", {
    type: "text/csv",
  });
}

describe("generateDatasetVisualizations", () => {
  it("creates a numeric histogram with the correct total count", async () => {
    const file = createCsvFile(
      "Age\n18\n22\n25\n30\n",
    );

    const result = await generateDatasetVisualizations(file);
    const chart = result.recommendations.find(
      (item) => item.chartType === "histogram",
    );

    expect(chart).toBeDefined();
    expect(chart?.column).toBe("Age");
    expect(chart?.aggregationMethod).toBe("exact");
    expect(chart?.points).toHaveLength(20);
    expect(chart?.points.reduce((sum, point) => sum + point.value, 0)).toBe(4);
  });

  it("creates exact category frequencies for text columns", async () => {
    const file = createCsvFile(
      "Department\nSales\nIT\nSales\nFinance\nIT\nSales\n",
    );

    const result = await generateDatasetVisualizations(file);
    const chart = result.recommendations.find(
      (item) => item.chartType === "category-distribution",
    );

    expect(chart).toBeDefined();
    expect(chart?.aggregationMethod).toBe("exact");
    expect(chart?.points).toEqual([
      { label: "Sales", value: 3 },
      { label: "IT", value: 2 },
      { label: "Finance", value: 1 },
    ]);
  });

  it("counts CSV boolean strings correctly", async () => {
    const file = createCsvFile(
      "Subscribed\ntrue\nfalse\ntrue\ntrue\nfalse\n",
    );

    const result = await generateDatasetVisualizations(file);
    const chart = result.recommendations.find(
      (item) => item.chartType === "boolean-distribution",
    );

    expect(chart).toBeDefined();
    expect(chart?.aggregationMethod).toBe("exact");
    expect(chart?.points).toEqual([
      { label: "True", value: 3 },
      { label: "False", value: 2 },
    ]);
  });

  it("bounds high-cardinality category results and marks them approximate", async () => {
    const rows = Array.from(
      { length: 15 },
      (_, index) => `Category ${index + 1}`,
    );

    const file = createCsvFile(
      ["Category", ...rows].join("\n"),
    );

    const result = await generateDatasetVisualizations(file);
    const chart = result.recommendations.find(
      (item) => item.chartType === "category-distribution",
    );

    expect(chart).toBeDefined();
    expect(chart?.aggregationMethod).toBe("approximate");
    expect(chart?.points.length).toBeLessThanOrEqual(10);
    expect(chart?.points.some((point) => (point.error ?? 0) > 0)).toBe(true);
    expect(chart?.description).toContain("approximate");
  });

  it("does not recommend charts for mixed or date columns", async () => {
    const file = createCsvFile(
      "Mixed,RecordedAt\n12,2026-01-01\nunknown,2026-01-02\n",
    );

    const result = await generateDatasetVisualizations(file);

    expect(result.profile.columns.map((column) => column.dataType)).toEqual([
      "mixed",
      "date",
    ]);
    expect(result.recommendations).toHaveLength(0);
  });

  it("returns dataset dimensions and profile information", async () => {
    const file = createCsvFile(
      "Name,Score\nJames,80\nMary,90\n",
    );

    const result = await generateDatasetVisualizations(file);

    expect(result.rowCount).toBe(2);
    expect(result.columnCount).toBe(2);
    expect(result.profile.rowCount).toBe(2);
    expect(result.profile.columnCount).toBe(2);
  });
});
