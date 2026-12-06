import {
  createDatasetProfiler,
  type DatasetProfile,
  type ProfileDataType,
} from "@/app/lib/services/dataset-profiler";
import {
  iterateDatasetRows,
} from "@/app/lib/services/dataset-row-reader";
import type { DatasetCellValue } from "@/app/lib/services/dataset-file-processor";

export type VisualizationChartType =
  | "histogram"
  | "category-distribution"
  | "boolean-distribution";

export type VisualizationAggregationMethod =
  | "exact"
  | "approximate"
  | "sampled";

export type VisualizationChartPoint = {
  label: string;
  value: number;
  error?: number;
};

export type RecommendedVisualization = {
  id: string;
  title: string;
  description: string;
  chartType: VisualizationChartType;
  column: string;
  dataType: ProfileDataType;
  aggregationMethod: VisualizationAggregationMethod;
  points: VisualizationChartPoint[];
};

export type DatasetVisualizationResult = {
  rowCount: number;
  columnCount: number;
  profile: DatasetProfile;
  recommendations: RecommendedVisualization[];
};

const HISTOGRAM_BIN_COUNT = 20;
const MAX_CATEGORY_COUNT = 10;


function isMissingValue(value: DatasetCellValue): boolean {
  return (
    value === null ||
    (typeof value === "string" && value.trim() === "")
  );
}

function parseVisualizationNumber(
  value: DatasetCellValue,
): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== "string") return null;

  const normalized = value.trim();

  if (
    !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(normalized)
  ) {
    return null;
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatHistogramValue(value: number): string {
  return Number(value.toPrecision(5)).toString();
}

type CategoryCounterEntry = {
  label: string;
  count: number;
  error: number;
};

function addCategoryCount(
  counts: Map<string, CategoryCounterEntry>,
  value: string,
  capacity: number,
): boolean {
  const existing = counts.get(value);

  if (existing) {
    existing.count++;
    return false;
  }

  if (counts.size < capacity) {
    counts.set(value, {
      label: value,
      count: 1,
      error: 0,
    });
    return false;
  }

  let smallestKey: string | null = null;
  let smallestCount = Number.POSITIVE_INFINITY;

  for (const [key, entry] of counts) {
    if (entry.count < smallestCount) {
      smallestKey = key;
      smallestCount = entry.count;
    }
  }

  if (smallestKey === null) return false;

  counts.delete(smallestKey);
  counts.set(value, {
    label: value,
    count: smallestCount + 1,
    error: smallestCount,
  });

  return true;
}

type HistogramAccumulator = {
  min: number;
  max: number;
  counts: number[];
  add(value: number): void;
  toPoints(): VisualizationChartPoint[];
};

function createHistogramAccumulator(
  min: number,
  max: number,
  binCount: number,
): HistogramAccumulator {
  const counts = Array.from({ length: binCount }, () => 0);

  function add(value: number): void {
    if (!Number.isFinite(value) || value < min || value > max) {
      return;
    }

    if (min === max) {
      counts[0]++;
      return;
    }

    const index = Math.min(
      binCount - 1,
      Math.floor(((value - min) / (max - min)) * binCount),
    );

    counts[index]++;
  }

  function toPoints(): VisualizationChartPoint[] {
    if (min === max) {
      return [{
        label: formatHistogramValue(min),
        value: counts[0],
      }];
    }

    const width = (max - min) / binCount;

    return counts.map((count, index) => {
      const lower = min + index * width;
      const upper = index === binCount - 1
        ? max
        : min + (index + 1) * width;

      return {
        label: `${formatHistogramValue(lower)} � ${formatHistogramValue(upper)}`,
        value: count,
      };
    });
  }

  return { min, max, counts, add, toPoints };
}

type BooleanAccumulator = {
  trueCount: number;
  falseCount: number;
  add(value: boolean): void;
  toPoints(): VisualizationChartPoint[];
};

function createBooleanAccumulator(): BooleanAccumulator {
  let trueCount = 0;
  let falseCount = 0;

  function add(value: boolean): void {
    if (value) {
      trueCount++;
    } else {
      falseCount++;
    }
  }

  function toPoints(): VisualizationChartPoint[] {
    return [
      { label: "True", value: trueCount },
      { label: "False", value: falseCount },
    ];
  }

  return {
    get trueCount() {
      return trueCount;
    },
    get falseCount() {
      return falseCount;
    },
    add,
    toPoints,
  };
}

async function profileVisualizationDataset(
  file: File,
): Promise<DatasetProfile> {
  let profiler: ReturnType<typeof createDatasetProfiler> | null = null;

  for await (const event of iterateDatasetRows(file)) {
    if (event.type === "header") {
      if (profiler !== null) {
        throw new Error("The dataset contains multiple header records.");
      }

      profiler = createDatasetProfiler(event.columns);
      continue;
    }

    if (profiler === null) {
      throw new Error("Dataset rows were encountered before the header.");
    }

    profiler.addRow(event.values);
  }

  if (profiler === null) {
    throw new Error("The dataset does not contain a valid header.");
  }

  return profiler.finish();
}

type ColumnAggregation =
  | {
      kind: "number";
      histogram: HistogramAccumulator;
    }
  | {
      kind: "text";
      counts: Map<string, CategoryCounterEntry>;
      approximate: boolean;
    }
  | {
      kind: "boolean";
      distribution: BooleanAccumulator;
    };

export async function generateDatasetVisualizations(
  file: File,
): Promise<DatasetVisualizationResult> {
  const profile = await profileVisualizationDataset(file);

  const aggregations: (ColumnAggregation | null)[] =
    profile.columns.map((column) => {
      if (column.dataType === "number" && column.numeric !== null) {
        return {
          kind: "number",
          histogram: createHistogramAccumulator(
            column.numeric.min,
            column.numeric.max,
            HISTOGRAM_BIN_COUNT,
          ),
        };
      }

      if (column.dataType === "text") {
        return {
          kind: "text",
          counts: new Map<string, CategoryCounterEntry>(),
          approximate: false,
        };
      }

      if (column.dataType === "boolean") {
        return {
          kind: "boolean",
          distribution: createBooleanAccumulator(),
        };
      }

      return null;
    });

  let secondPassRowCount = 0;
  let headerFound = false;

  for await (const event of iterateDatasetRows(file)) {
    if (event.type === "header") {
      if (headerFound) {
        throw new Error("The dataset contains multiple header records.");
      }

      headerFound = true;

      if (
        event.columns.length !== profile.columnCount ||
        event.columns.some(
          (column, index) => column !== profile.columns[index]?.name,
        )
      ) {
        throw new Error("The dataset structure changed between processing passes.");
      }

      continue;
    }

    if (!headerFound) {
      throw new Error("Dataset rows were encountered before the header.");
    }

    secondPassRowCount++;

    for (let index = 0; index < aggregations.length; index++) {
      const aggregation = aggregations[index];
      const value = event.values[index];

      if (aggregation === null || value === undefined || isMissingValue(value)) {
        continue;
      }

      if (aggregation.kind === "number") {
        const numericValue = parseVisualizationNumber(value);

        if (numericValue !== null) {
          aggregation.histogram.add(numericValue);
        }

        continue;
      }

      if (aggregation.kind === "text") {
        if (typeof value === "string") {
          const wasReplaced = addCategoryCount(
            aggregation.counts,
            value,
            MAX_CATEGORY_COUNT,
          );

          if (wasReplaced) {
            aggregation.approximate = true;
          }
        }

        continue;
      }

      const booleanValue =
        typeof value === "boolean"
          ? value
          : typeof value === "string"
            ? value.trim().toLowerCase()
            : null;

      if (booleanValue === true || booleanValue === "true") {
        aggregation.distribution.add(true);
      } else if (booleanValue === false || booleanValue === "false") {
        aggregation.distribution.add(false);
      }
    }
  }

  if (!headerFound) {
    throw new Error("The dataset does not contain a valid header.");
  }

  if (secondPassRowCount !== profile.rowCount) {
    throw new Error("The dataset changed between profiling and chart aggregation.");
  }

  const recommendations: RecommendedVisualization[] = [];

  profile.columns.forEach((column, index) => {
    const aggregation = aggregations[index];

    if (aggregation === null) return;

    if (aggregation.kind === "number") {
      recommendations.push({
        id: `histogram:${encodeURIComponent(column.name)}`,
        title: `Distribution of ${column.name}`,
        description: `Shows how ${column.name} is distributed across its numeric range.`,
        chartType: "histogram",
        column: column.name,
        dataType: column.dataType,
        aggregationMethod: "exact",
        points: aggregation.histogram.toPoints(),
      });

      return;
    }

    if (aggregation.kind === "text") {
      const points = [...aggregation.counts.values()]
        .sort((left, right) => right.count - left.count)
        .map((entry) => ({
          label: entry.label,
          value: entry.count,
          ...(entry.error > 0 ? { error: entry.error } : {}),
        }));

      recommendations.push({
        id: `category-distribution:${encodeURIComponent(column.name)}`,
        title: `Most frequent values in ${column.name}`,
        description: aggregation.approximate
          ? `Shows the leading categories in ${column.name}. Counts are approximate because the category limit was reached.`
          : `Shows the frequency of each observed category in ${column.name}.`,
        chartType: "category-distribution",
        column: column.name,
        dataType: column.dataType,
        aggregationMethod: aggregation.approximate ? "approximate" : "exact",
        points,
      });

      return;
    }

    recommendations.push({
      id: `boolean-distribution:${encodeURIComponent(column.name)}`,
      title: `${column.name} distribution`,
      description: `Compares true and false values in ${column.name}.`,
      chartType: "boolean-distribution",
      column: column.name,
      dataType: column.dataType,
      aggregationMethod: "exact",
      points: aggregation.distribution.toPoints(),
    });
  });

  return {
    rowCount: profile.rowCount,
    columnCount: profile.columnCount,
    profile,
    recommendations,
  };
}
