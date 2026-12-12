import { describe, expect, it } from "vitest";

import {
  CustomVisualizationError,
  generateCustomDatasetVisualization,
} from "./dataset-custom-visualization-engine";

function createCsvFile(content: string): File {
  return new File([content], "custom-visualization-test.csv", {
    type: "text/csv",
  });
}

describe("generateCustomDatasetVisualization", () => {
  describe("grouped charts", () => {
    it.each(["bar", "line", "area", "pie", "doughnut"] as const)(
      "creates a %s chart using category counts",
      async (chartType) => {
        const file = createCsvFile(
          "Department,Score\nSales,80\nIT,90\nSales,70\nFinance,85\nIT,",
        );

        const result = await generateCustomDatasetVisualization(file, {
          chartType,
          categoryColumn: "Department",
        });

        expect(result.chartType).toBe(chartType);
        expect(result.aggregation).toBe("count");
        expect(result.rowCount).toBe(5);
        expect(result.points).toEqual([
          { label: "Sales", value: 2 },
          { label: "IT", value: 2 },
          { label: "Finance", value: 1 },
        ]);
      },
    );

    it("calculates sum, average, minimum and maximum from available numeric values", async () => {
      const file = createCsvFile(
        "Department,Score\nSales,80\nSales,100\nSales,\nIT,60\nIT,",
      );

      const aggregations = [
        { aggregation: "sum", expected: [{ label: "Sales", value: 180 }, { label: "IT", value: 60 }] },
        { aggregation: "average", expected: [{ label: "Sales", value: 90 }, { label: "IT", value: 60 }] },
        { aggregation: "min", expected: [{ label: "Sales", value: 80 }, { label: "IT", value: 60 }] },
        { aggregation: "max", expected: [{ label: "Sales", value: 100 }, { label: "IT", value: 60 }] },
      ] as const;

      for (const item of aggregations) {
        const result = await generateCustomDatasetVisualization(file, {
          chartType: "bar",
          categoryColumn: "Department",
          valueColumn: "Score",
          aggregation: item.aggregation,
        });

        expect(result.points).toEqual(item.expected);
      }
    });

    it("counts rows even when the selected numeric measure is missing", async () => {
      const file = createCsvFile(
        "Department,Score\nSales,80\nSales,\nSales,90\nIT,",
      );

      const result = await generateCustomDatasetVisualization(file, {
        chartType: "bar",
        categoryColumn: "Department",
        valueColumn: "Score",
        aggregation: "count",
      });

      expect(result.points).toEqual([
        { label: "Sales", value: 3 },
        { label: "IT", value: 1 },
      ]);
    });

    it("preserves first-seen order for non-date categories", async () => {
      const file = createCsvFile(
        "Department,Score\nSales,10\nIT,20\nFinance,30",
      );

      const result = await generateCustomDatasetVisualization(file, {
        chartType: "bar",
        categoryColumn: "Department",
      });

      expect(result.points.every((point) => "label" in point)).toBe(true);
      expect(
        result.points.map((point) => ("label" in point ? point.label : "")),
      ).toEqual([
        "Sales",
        "IT",
        "Finance",
      ]);
    });

    it("sorts line chart date categories chronologically", async () => {
      const file = createCsvFile(
        "RecordedAt,Score\n2026-03-01,30\n2026-01-01,10\n2026-02-01,20",
      );

      const result = await generateCustomDatasetVisualization(file, {
        chartType: "line",
        categoryColumn: "RecordedAt",
        valueColumn: "Score",
        aggregation: "sum",
      });

      expect(result.points.every((point) => "label" in point)).toBe(true);
      expect(
        result.points.map((point) => ("label" in point ? point.label : "")),
      ).toEqual([
        "2026-01-01",
        "2026-02-01",
        "2026-03-01",
      ]);
    });

    it("rejects non-numeric values in a selected measure column", async () => {
      const file = createCsvFile(
        "Department,Score\nSales,80\nIT,unknown",
      );

      await expect(
        generateCustomDatasetVisualization(file, {
          chartType: "bar",
          categoryColumn: "Department",
          valueColumn: "Score",
          aggregation: "sum",
        }),
      ).rejects.toThrow(CustomVisualizationError);
    });

    it("rejects more than 100 distinct categories", async () => {
      const rows = Array.from(
        { length: 101 },
        (_, index) => `Category ${index + 1}`,
      );

      const file = createCsvFile(
        ["Category", ...rows].join("\n"),
      );

      await expect(
        generateCustomDatasetVisualization(file, {
          chartType: "bar",
          categoryColumn: "Category",
        }),
      ).rejects.toThrow(/more than 100 distinct categories/i);
    });
  });

  describe("scatter charts", () => {
    it("creates numeric X/Y points and skips rows with missing values", async () => {
      const file = createCsvFile(
        "Revenue,Profit\n100,20\n200,40\n,30\n300,",
      );

      const result = await generateCustomDatasetVisualization(file, {
        chartType: "scatter",
        xColumn: "Revenue",
        yColumn: "Profit",
      });

      expect(result.rowCount).toBe(4);
      expect(result.aggregationMethod).toBe("exact");
      expect(result.points).toEqual([
        { x: 100, y: 20 },
        { x: 200, y: 40 },
      ]);
    });

    it("limits scatter output to 5,000 points", async () => {
      const rows = Array.from(
        { length: 5_100 },
        (_, index) => `${index},${index * 2}`,
      );

      const file = createCsvFile(
        ["X,Y", ...rows].join("\n"),
      );

      const result = await generateCustomDatasetVisualization(file, {
        chartType: "scatter",
        xColumn: "X",
        yColumn: "Y",
      });

      expect(result.points).toHaveLength(5_000);
      expect(result.aggregationMethod).toBe("sampled");
      expect(result.rowCount).toBe(5_100);
      expect(result.message).toContain("5,000");
    });

    it("rejects identical X and Y columns", async () => {
      const file = createCsvFile("Value\n10\n20");

      await expect(
        generateCustomDatasetVisualization(file, {
          chartType: "scatter",
          xColumn: "Value",
          yColumn: "Value",
        }),
      ).rejects.toThrow(/different columns/i);
    });
  });

  describe("histograms", () => {
    it("creates 20 bins whose counts total all valid numeric values", async () => {
      const file = createCsvFile(
        "Score\n10\n20\n30\n40\n50",
      );

      const result = await generateCustomDatasetVisualization(file, {
        chartType: "histogram",
        valueColumn: "Score",
      });

      expect(result.points).toHaveLength(20);
      expect(result.points.every((point) => "value" in point)).toBe(true);
      expect(
        result.points.reduce(
          (sum, point) => sum + ("value" in point ? point.value : 0),
          0,
        ),
      ).toBe(5);
      expect(result.aggregationMethod).toBe("exact");
    });

    it("processes a large histogram without losing numeric values", async () => {
      const rowCount = 100_000;
      const rows = Array.from(
        { length: rowCount },
        (_, index) => String(index + 1),
      );
      const file = createCsvFile(["Score", ...rows].join("\n"));

      const result = await generateCustomDatasetVisualization(file, {
        chartType: "histogram",
        valueColumn: "Score",
      });

      expect(result.rowCount).toBe(rowCount);
      expect(result.points).toHaveLength(20);
      expect(
        result.points.reduce(
          (sum, point) => sum + ("value" in point ? point.value : 0),
          0,
        ),
      ).toBe(rowCount);
      expect(result.aggregationMethod).toBe("exact");
    });
    it("places identical numeric values in one bin", async () => {
      const file = createCsvFile(
        "Score\n25\n25\n25\n25",
      );

      const result = await generateCustomDatasetVisualization(file, {
        chartType: "histogram",
        valueColumn: "Score",
      });

      expect(result.points).toEqual([
        {
          label: "25",
          value: 4,
          lowerBound: 25,
          upperBound: 25,
        },
      ]);
    });

    it("returns no bins when there are no valid numeric values", async () => {
      const file = createCsvFile(
        "ID,Score\nA,\nB,\n",
      );

      const result = await generateCustomDatasetVisualization(file, {
        chartType: "histogram",
        valueColumn: "Score",
      });

      expect(result.points).toEqual([]);
      expect(result.rowCount).toBe(2);
      expect(result.message).toContain("No valid numeric values");
    });

    it("rejects non-numeric values in the histogram column", async () => {
      const file = createCsvFile(
        "Score\n10\nunknown\n20",
      );

      await expect(
        generateCustomDatasetVisualization(file, {
          chartType: "histogram",
          valueColumn: "Score",
        }),
      ).rejects.toThrow(/non-numeric values/i);
    });
  });

  describe("configuration validation", () => {
    it("requires a category column for grouped charts", async () => {
      const file = createCsvFile("Department\nSales");

      await expect(
        generateCustomDatasetVisualization(file, {
          chartType: "bar",
        }),
      ).rejects.toThrow(/category or date column/i);
    });

    it("requires a numeric value column for histograms", async () => {
      const file = createCsvFile("Department\nSales");

      await expect(
        generateCustomDatasetVisualization(file, {
          chartType: "histogram",
        }),
      ).rejects.toThrow(/numeric column/i);
    });

    it("requires both X and Y columns for scatter charts", async () => {
      const file = createCsvFile("Revenue\n100");

      await expect(
        generateCustomDatasetVisualization(file, {
          chartType: "scatter",
          xColumn: "Revenue",
        }),
      ).rejects.toThrow(/both an X column and a Y column/i);
    });
  });
});




