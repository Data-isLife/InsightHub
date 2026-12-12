
import {
  iterateDatasetRows,
  type DatasetRowEvent,
} from "@/app/lib/services/dataset-row-reader";
import type { DatasetCellValue } from "@/app/lib/services/dataset-file-processor";

export type CustomChartType =
  | "bar"
  | "line"
  | "area"
  | "pie"
  | "doughnut"
  | "scatter"
  | "histogram";

export type CustomAggregation = "sum" | "average" | "count" | "min" | "max";

export type CustomChartConfig = {
  chartType: CustomChartType;
  categoryColumn?: string;
  valueColumn?: string;
  xColumn?: string;
  yColumn?: string;
  aggregation?: CustomAggregation;
};

export type CustomGroupedPoint = {
  label: string;
  value: number;
};

export type CustomScatterPoint = {
  x: number;
  y: number;
};

export type CustomHistogramPoint = {
  label: string;
  value: number;
  lowerBound: number;
  upperBound: number;
};

export type CustomChartPoint =
  | CustomGroupedPoint
  | CustomScatterPoint
  | CustomHistogramPoint;

export type CustomVisualizationResult = {
  chartType: CustomChartType;
  aggregation: CustomAggregation | null;
  aggregationMethod: "exact" | "sampled";
  rowCount: number;
  chartPoints: number;
  categoryColumn: string | null;
  valueColumn: string | null;
  xColumn: string | null;
  yColumn: string | null;
  points: CustomChartPoint[];
  message: string;
};

export class CustomVisualizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CustomVisualizationError";
  }
}

const MAX_CATEGORY_GROUPS = 100;
const HISTOGRAM_BIN_COUNT = 20;
const MAX_SCATTER_POINTS = 5_000;

type GroupAccumulator = {
  label: string;
  count: number;
  numericCount: number;
  sum: number;
  min: number;
  max: number;
};

function isMissing(value: DatasetCellValue): boolean {
  return (
    value === null ||
    (typeof value === "string" && value.trim() === "")
  );
}

function parseNumber(value: DatasetCellValue): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }

  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function displayValue(value: DatasetCellValue): string {
  if (value === null) return "";
  return String(value);
}

function categoryKey(value: DatasetCellValue): string {
  return `${typeof value}:${String(value)}`;
}

function validateConfig(config: CustomChartConfig): void {
  const validTypes: CustomChartType[] = [
    "bar",
    "line",
    "area",
    "pie",
    "doughnut",
    "scatter",
    "histogram",
  ];

  const validAggregations: CustomAggregation[] = [
    "sum",
    "average",
    "count",
    "min",
    "max",
  ];

  if (!config || !validTypes.includes(config.chartType)) {
    throw new CustomVisualizationError("Choose a supported chart type.");
  }

  if (
    config.aggregation !== undefined &&
    !validAggregations.includes(config.aggregation)
  ) {
    throw new CustomVisualizationError("Choose a supported aggregation.");
  }

  if (["bar", "line", "area", "pie", "doughnut"].includes(config.chartType)) {
    if (!config.categoryColumn?.trim()) {
      throw new CustomVisualizationError(
        "Select a category or date column.",
      );
    }

    const aggregation = config.aggregation ?? "count";

    if (aggregation !== "count" && !config.valueColumn?.trim()) {
      throw new CustomVisualizationError(
        "Select a numeric value column for this aggregation.",
      );
    }
  }

  if (config.chartType === "scatter") {
    if (!config.xColumn?.trim() || !config.yColumn?.trim()) {
      throw new CustomVisualizationError(
        "Select both an X column and a Y column.",
      );
    }

    if (config.xColumn === config.yColumn) {
      throw new CustomVisualizationError(
        "Choose different columns for the X and Y axes.",
      );
    }
  }

  if (config.chartType === "histogram" && !config.valueColumn?.trim()) {
    throw new CustomVisualizationError(
      "Select a numeric column for the histogram.",
    );
  }
}

function getColumnIndex(
  columns: string[],
  columnName: string | undefined,
  description: string,
): number {
  if (!columnName) {
    throw new CustomVisualizationError(
      `A ${description} column is required.`,
    );
  }

  const index = columns.indexOf(columnName);

  if (index === -1) {
    throw new CustomVisualizationError(
      `The selected ${description} column was not found in the dataset.`,
    );
  }

  return index;
}

function validateNumericValue(
  value: DatasetCellValue,
  columnName: string,
): number | null {
  if (isMissing(value)) return null;

  const parsed = parseNumber(value);

  if (parsed === null) {
    throw new CustomVisualizationError(
      `Column "${columnName}" contains non-numeric values. Choose a numeric column.`,
    );
  }

  return parsed;
}

function createGroup(
  label: string,
): GroupAccumulator {
  return {
    label,
    count: 0,
    numericCount: 0,
    sum: 0,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
  };
}

function aggregateGroup(
  group: GroupAccumulator,
  value: number | null,
  aggregation: CustomAggregation,
): void {
  // Count always counts dataset rows, including rows with missing
  // numeric values in the selected measure column.
  group.count += 1;

  if (aggregation === "count" || value === null) return;

  group.numericCount += 1;
  group.sum += value;
  group.min = Math.min(group.min, value);
  group.max = Math.max(group.max, value);
}

function getGroupValue(
  group: GroupAccumulator,
  aggregation: CustomAggregation,
): number {
  switch (aggregation) {
    case "count":
      return group.count;
    case "sum":
      return group.sum;
    case "average":
      return group.numericCount === 0
        ? 0
        : group.sum / group.numericCount;
    case "min":
      return group.min;
    case "max":
      return group.max;
  }
}

function isDateLabel(value: string): number | null {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function sortGroupedPoints(
  points: CustomGroupedPoint[],
): CustomGroupedPoint[] {
  if (points.length < 2) return points;

  const timestamps = points.map((point) => isDateLabel(point.label));

  // Sort chronologically only when every category is a valid date.
  if (timestamps.every((value) => value !== null)) {
    return points
      .map((point, index) => ({
        point,
        timestamp: timestamps[index] as number,
      }))
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((entry) => entry.point);
  }

  // Otherwise preserve the order in which categories first appeared.
  return points;
}

function createEmptyResult(
  config: CustomChartConfig,
  rowCount: number,
  points: CustomChartPoint[],
  message: string,
  aggregationMethod: "exact" | "sampled" = "exact",
): CustomVisualizationResult {
  return {
    chartType: config.chartType,
    aggregation: config.aggregation ?? (
      ["bar", "line", "area", "pie", "doughnut"].includes(config.chartType)
        ? "count"
        : null
    ),
    aggregationMethod,
    rowCount,
    chartPoints: points.length,
    categoryColumn: config.categoryColumn ?? null,
    valueColumn: config.valueColumn ?? null,
    xColumn: config.xColumn ?? null,
    yColumn: config.yColumn ?? null,
    points,
    message,
  };
}

async function readDatasetHeader(
  file: File,
): Promise<{ columns: string[]; events: AsyncGenerator<DatasetRowEvent> }> {
  const events = iterateDatasetRows(file);
  const firstEvent = await events.next();

  if (
    firstEvent.done ||
    firstEvent.value.type !== "header" ||
    firstEvent.value.columns.length === 0
  ) {
    throw new CustomVisualizationError(
      "The dataset does not contain a valid header row.",
    );
  }

  return {
    columns: firstEvent.value.columns,
    events,
  };
}

async function generateGroupedChart(
  file: File,
  config: CustomChartConfig,
  columns: string[],
  events: AsyncGenerator<DatasetRowEvent>,
): Promise<CustomVisualizationResult> {
  const categoryIndex = getColumnIndex(
    columns,
    config.categoryColumn,
    "category",
  );

  const aggregation = config.aggregation ?? "count";

  const valueIndex =
    aggregation === "count"
      ? -1
      : getColumnIndex(columns, config.valueColumn, "numeric value");

  const groups = new Map<string, GroupAccumulator>();
  let rowCount = 0;

  for await (const event of events) {
    if (event.type !== "row") continue;

    rowCount += 1;

    const category = event.values[categoryIndex];

    if (isMissing(category)) continue;

    const key = categoryKey(category);
    let group = groups.get(key);

    if (!group) {
      if (groups.size >= MAX_CATEGORY_GROUPS) {
        throw new CustomVisualizationError(
          `This chart has more than ${MAX_CATEGORY_GROUPS} distinct categories. Filter or reduce the dataset before creating this chart.`,
        );
      }

      group = createGroup(displayValue(category));
      groups.set(key, group);
    }

    const numericValue =
      aggregation === "count"
        ? null
        : validateNumericValue(
            event.values[valueIndex],
            config.valueColumn as string,
          );

    aggregateGroup(group, numericValue, aggregation);
  }

  let points = Array.from(groups.values()).map((group) => ({
    label: group.label,
    value: getGroupValue(group, aggregation),
  }));

  if (config.chartType === "line" || config.chartType === "area") {
    points = sortGroupedPoints(points);
  }

  return createEmptyResult(
    config,
    rowCount,
    points,
    aggregation === "count"
      ? "Each category shows the number of dataset rows. Missing measure values do not affect Count."
      : `${aggregation} calculated from available numeric values in each category.`,
  );
}

async function generateScatterChart(
  file: File,
  config: CustomChartConfig,
  columns: string[],
  events: AsyncGenerator<DatasetRowEvent>,
): Promise<CustomVisualizationResult> {
  const xIndex = getColumnIndex(columns, config.xColumn, "X-axis");
  const yIndex = getColumnIndex(columns, config.yColumn, "Y-axis");

  const points: CustomScatterPoint[] = [];
  let rowCount = 0;
  let validPointCount = 0;

  for await (const event of events) {
    if (event.type !== "row") continue;

    rowCount += 1;

    const x = validateNumericValue(
      event.values[xIndex],
      config.xColumn as string,
    );

    const y = validateNumericValue(
      event.values[yIndex],
      config.yColumn as string,
    );

    if (x === null || y === null) continue;

    validPointCount += 1;

    const point = { x, y };

    if (points.length < MAX_SCATTER_POINTS) {
      points.push(point);
      continue;
    }

    // Reservoir sampling keeps a representative bounded sample
    // instead of always selecting the first rows.
    const replacementIndex = Math.floor(
      Math.random() * validPointCount,
    );

    if (replacementIndex < MAX_SCATTER_POINTS) {
      points[replacementIndex] = point;
    }
  }

  const sampled = validPointCount > MAX_SCATTER_POINTS;

  return createEmptyResult(
    config,
    rowCount,
    points,
    sampled
      ? `Showing a random sample of ${MAX_SCATTER_POINTS.toLocaleString()} from ${validPointCount.toLocaleString()} valid points.`
      : `Showing all ${validPointCount.toLocaleString()} valid numeric points.`,
    sampled ? "sampled" : "exact",
  );
}

async function generateHistogram(
  file: File,
  config: CustomChartConfig,
  columns: string[],
  events: AsyncGenerator<DatasetRowEvent>,
): Promise<CustomVisualizationResult> {
  const valueIndex = getColumnIndex(
    columns,
    config.valueColumn,
    "numeric value",
  );

  let rowCount = 0;
  let validValueCount = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  // Pass 1: determine the numeric range without retaining dataset values.
  for await (const event of events) {
    if (event.type !== "row") continue;

    rowCount += 1;

    const value = validateNumericValue(
      event.values[valueIndex],
      config.valueColumn as string,
    );

    if (value === null) continue;

    validValueCount += 1;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }

  if (validValueCount === 0) {
    return createEmptyResult(
      config,
      rowCount,
      [],
      "No valid numeric values were found for this histogram.",
    );
  }

  if (min === max) {
    return createEmptyResult(
      config,
      rowCount,
      [{
        label: String(min),
        value: validValueCount,
        lowerBound: min,
        upperBound: max,
      }],
      "All numeric values are identical, so they are displayed in one bin.",
    );
  }

  const binWidth = (max - min) / HISTOGRAM_BIN_COUNT;

  if (!Number.isFinite(binWidth) || binWidth <= 0) {
    throw new CustomVisualizationError(
      "The numeric range is too large to create a histogram safely.",
    );
  }

  const bins = Array.from(
    { length: HISTOGRAM_BIN_COUNT },
    (_, index) => ({
      label: "",
      value: 0,
      lowerBound: min + index * binWidth,
      upperBound: index === HISTOGRAM_BIN_COUNT - 1
        ? max
        : min + (index + 1) * binWidth,
    }),
  );

  // Pass 2: count values directly into bins.
  for await (const event of iterateDatasetRows(file)) {
    if (event.type !== "row") continue;

    const value = validateNumericValue(
      event.values[valueIndex],
      config.valueColumn as string,
    );

    if (value === null) continue;

    const index = Math.min(
      HISTOGRAM_BIN_COUNT - 1,
      Math.floor((value - min) / binWidth),
    );

    bins[index].value += 1;
  }

  bins.forEach((bin) => {
    bin.label = `${bin.lowerBound.toPrecision(5)} - ${bin.upperBound.toPrecision(5)}`;
  });

  return createEmptyResult(
    config,
    rowCount,
    bins,
    `Exact distribution across ${HISTOGRAM_BIN_COUNT} equal-width bins.`,
  );
}
export async function generateCustomDatasetVisualization(
  file: File,
  config: CustomChartConfig,
): Promise<CustomVisualizationResult> {
  validateConfig(config);

  const { columns, events } = await readDatasetHeader(file);

  if (config.chartType === "scatter") {
    return generateScatterChart(file, config, columns, events);
  }

  if (config.chartType === "histogram") {
    return generateHistogram(file, config, columns, events);
  }

  return generateGroupedChart(file, config, columns, events);
}



