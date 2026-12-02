import { describe, expect, it } from "vitest";

import {
  createDatasetProfiler,
  profileAsyncRows,
} from "./dataset-profiler";

describe("streaming dataset profiler", () => {
  it("profiles rows incrementally", () => {
    const profiler = createDatasetProfiler(["amount", "category"]);

    profiler.addRow([10, "A"]);
    profiler.addRow([20, "B"]);
    profiler.addRow([30, "A"]);

    const result = profiler.finish();

    expect(result.rowCount).toBe(3);
    expect(result.columnCount).toBe(2);

    expect(result.columns[0].numeric?.mean).toBe(20);
    expect(result.columns[0].numeric?.median).toBe(20);
    expect(result.columns[1].uniqueCount).toBe(2);
  });

  it("rejects additional rows after finish", () => {
    const profiler = createDatasetProfiler(["value"]);

    profiler.addRow([10]);
    profiler.finish();

    expect(() => profiler.addRow([20])).toThrow();
  });

  it("profiles asynchronous row streams", async () => {
    async function* rows() {
      yield [10, "A"];
      yield [20, "B"];
      yield [30, "A"];
    }

    const result = await profileAsyncRows(
      ["amount", "category"],
      rows(),
    );

    expect(result.rowCount).toBe(3);
    expect(result.columns[0].numeric?.mean).toBe(20);
    expect(result.columns[1].uniqueCount).toBe(2);
  });

  it("respects the dataset-wide unique-value budget", () => {
    const profiler = createDatasetProfiler(
      ["first", "second"],
      {
        maxUniqueValues: 10,
        totalUniqueValueBudget: 2,
      },
    );

    profiler.addRow(["A", "X"]);
    profiler.addRow(["B", "Y"]);

    const result = profiler.finish();

    expect(result.columns[0].uniqueCount).toBe(1);
    expect(result.columns[0].uniqueCountMethod).toBe("approximate");

    expect(result.columns[1].uniqueCount).toBe(1);
    expect(result.columns[1].uniqueCountMethod).toBe("approximate");

    const totalTracked = result.columns.reduce(
      (total, column) => total + column.uniqueCount,
      0,
    );

    expect(totalTracked).toBe(2);
  });
});