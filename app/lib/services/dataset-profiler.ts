export type ProfileDataType =
  | "number"
  | "text"
  | "boolean"
  | "date"
  | "mixed"
  | "unknown";

export type ProfileMethod = "exact" | "approximate";

export type CategoryFrequency = {
  value: string | number | boolean;
  count: number;
  error: number;
};

export type NumericProfile = {
  count: number;
  mean: number;
  median: number;
  medianMethod: ProfileMethod;
  populationStandardDeviation: number;
  min: number;
  max: number;
};

export type ColumnProfile = {
  name: string;
  dataType: ProfileDataType;
  totalCount: number;
  nonMissingCount: number;
  missingCount: number;
  missingPercentage: number;
  uniqueCount: number;
  uniqueCountMethod: ProfileMethod;
  numeric: NumericProfile | null;
  topValues: CategoryFrequency[];
  frequenciesMethod: ProfileMethod;
};

export type DatasetProfile = {
  rowCount: number;
  columnCount: number;
  columns: ColumnProfile[];
};

export type ProfileOptions = {
  maxUniqueValues?: number;
  topCategoryCount?: number;
  maxMedianSamples?: number;
  totalMedianSampleBudget?: number;
  totalUniqueValueBudget?: number;
};

type ValueKind = "number" | "text" | "boolean" | "date";

type NumericAccumulator = {
  count: number;
  mean: number;
  sum: number;
  sumCompensation: number;
  m2: number;
  scale: number;
  min: number;
  max: number;
  samples: number[];
};

type FrequencyCandidate = {
  value: string | number | boolean;
  count: number;
  error: number;
};

type ColumnAccumulator = {
  kinds: Set<ValueKind>;
  totalCount: number;
  missingCount: number;
  uniqueValues: Set<string>;
  uniqueExact: boolean;
  numeric: NumericAccumulator;
  frequencies: Map<string, FrequencyCandidate>;
  frequenciesExact: boolean;
};

const DEFAULT_OPTIONS = {
  maxUniqueValues: 10_000,
  topCategoryCount: 10,
  maxMedianSamples: 2_048,
  totalMedianSampleBudget: 100_000,
} as const;

function isMissing(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  );
}

function parseNumeric(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== "string") return null;

  const normalized = value.trim();

  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(normalized)) {
    return null;
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value)) return false;

  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp);
}

function classifyValue(value: unknown): {
  kind: ValueKind;
  displayValue: string | number | boolean;
  numericValue: number | null;
} {
  if (typeof value === "boolean") {
    return {
      kind: "boolean",
      displayValue: value,
      numericValue: null,
    };
  }

  if (value instanceof Date) {
    return {
      kind: "date",
      displayValue: value.toISOString(),
      numericValue: null,
    };
  }

  if (typeof value === "number") {
    return {
      kind: "number",
      displayValue: value,
      numericValue: Number.isFinite(value) ? value : null,
    };
  }

  const text = String(value);

  if (/^(true|false)$/i.test(text.trim())) {
    return {
      kind: "boolean",
      displayValue: text.trim().toLowerCase() === "true",
      numericValue: null,
    };
  }

  const numericValue = parseNumeric(text);

  if (numericValue !== null) {
    return {
      kind: "number",
      displayValue: numericValue,
      numericValue,
    };
  }

  if (isIsoDate(text)) {
    return {
      kind: "date",
      displayValue: text,
      numericValue: null,
    };
  }

  return {
    kind: "text",
    displayValue: text,
    numericValue: null,
  };
}

function makeAccumulator(): ColumnAccumulator {
  return {
    kinds: new Set<ValueKind>(),
    totalCount: 0,
    missingCount: 0,
    uniqueValues: new Set<string>(),
    uniqueExact: true,
    numeric: {
      count: 0,
      mean: 0,
      sum: 0,
      sumCompensation: 0,
      m2: 0,
      scale: 0,
      min: Infinity,
      max: -Infinity,
      samples: [],
    },
    frequencies: new Map<string, FrequencyCandidate>(),
    frequenciesExact: true,
  };
}

function addNumeric(
  accumulator: NumericAccumulator,
  value: number,
  sampleLimit: number,
): void {
  const nextScale = Math.max(accumulator.scale, Math.abs(value));

  if (nextScale > accumulator.scale) {
    const ratio =
      accumulator.scale === 0 ? 0 : accumulator.scale / nextScale;

    accumulator.mean *= ratio;
    accumulator.sum *= ratio;
    accumulator.sumCompensation *= ratio;
    accumulator.m2 *= ratio * ratio;
    accumulator.scale = nextScale;
  }

  const scaledValue =
    accumulator.scale === 0 ? 0 : value / accumulator.scale;

  accumulator.count++;

  const delta = scaledValue - accumulator.mean;
  accumulator.mean += delta / accumulator.count;
  const deltaAfterMean = scaledValue - accumulator.mean;

  accumulator.m2 += delta * deltaAfterMean;

  // Neumaier compensated summation preserves small contributions
  // when large positive and negative values cancel.
  const nextSum = accumulator.sum + scaledValue;

  if (Math.abs(accumulator.sum) >= Math.abs(scaledValue)) {
    accumulator.sumCompensation +=
      accumulator.sum - nextSum + scaledValue;
  } else {
    accumulator.sumCompensation +=
      scaledValue - nextSum + accumulator.sum;
  }

  accumulator.sum = nextSum;

  accumulator.min = Math.min(accumulator.min, value);
  accumulator.max = Math.max(accumulator.max, value);

  if (accumulator.samples.length < sampleLimit) {
    accumulator.samples.push(value);
    return;
  }

  // Reservoir sampling: every observed numeric value has an equal
  // probability of being retained in the bounded median sample.
  const replacementIndex = Math.floor(Math.random() * accumulator.count);

  if (replacementIndex < sampleLimit) {
    accumulator.samples[replacementIndex] = value;
  }
}

function addFrequency(
  frequencies: Map<string, FrequencyCandidate>,
  value: string | number | boolean,
  capacity: number,
): boolean {
  const key = `${typeof value}:${String(value)}`;
  const existing = frequencies.get(key);

  if (existing) {
    existing.count++;
    return false;
  }

  if (frequencies.size < capacity) {
    frequencies.set(key, { value, count: 1, error: 0 });
    return false;
  }

  let smallestKey: string | null = null;
  let smallestCount = Infinity;

  for (const [candidateKey, candidate] of frequencies) {
    if (candidate.count < smallestCount) {
      smallestCount = candidate.count;
      smallestKey = candidateKey;
    }
  }

  if (smallestKey !== null) {
    frequencies.delete(smallestKey);
    frequencies.set(key, {
      value,
      count: smallestCount + 1,
      error: smallestCount,
    });
    return true;
  }

  return false;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 0) {
    const lower = sorted[middle - 1];
    const upper = sorted[middle];

    return Math.sign(lower) === Math.sign(upper)
      ? lower + (upper - lower) / 2
      : (lower + upper) / 2;
  }

  return sorted[middle];
}

function createNumericProfile(
  accumulator: NumericAccumulator,
): NumericProfile {
  const mean =
    ((accumulator.sum + accumulator.sumCompensation) / accumulator.count) *
    accumulator.scale;
  const medianValue = median(accumulator.samples);
  const populationStandardDeviation =
    Math.sqrt(accumulator.m2 / accumulator.count) * accumulator.scale;

  if (
    !Number.isFinite(mean) ||
    !Number.isFinite(medianValue) ||
    !Number.isFinite(populationStandardDeviation)
  ) {
    throw new Error(
      "Numeric statistics exceed the supported finite number range.",
    );
  }

  return {
    count: accumulator.count,
    mean,
    median: medianValue,
    medianMethod:
      accumulator.count <= accumulator.samples.length
        ? "exact"
        : "approximate",
    populationStandardDeviation,
    min: accumulator.min,
    max: accumulator.max,
  };
}

function resolveDataType(kinds: Set<ValueKind>): ProfileDataType {
  if (kinds.size === 0) return "unknown";
  if (kinds.size > 1) return "mixed";

  return [...kinds][0];
}

export type DatasetProfiler = {
  addRow(row: readonly unknown[]): void;
  finish(): DatasetProfile;
};

export function createDatasetProfiler(
  columnNames: string[],
  options: ProfileOptions = {},
): DatasetProfiler {
  if (columnNames.length === 0) {
    throw new Error("At least one column is required for profiling.");
  }

  const settings = {
    ...DEFAULT_OPTIONS,
    totalUniqueValueBudget: 100_000,
    ...options,
  };

  for (const [name, value] of Object.entries(settings)) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new Error(`Invalid profiling option: ${name}.`);
    }
  }

  const sampleLimit = Math.max(
    1,
    Math.min(
      settings.maxMedianSamples,
      Math.floor(settings.totalMedianSampleBudget / columnNames.length),
    ),
  );

  const accumulators = columnNames.map(() => makeAccumulator());
  let rowCount = 0;
  let trackedUniqueValues = 0;
  let finished = false;

  function addRow(row: readonly unknown[]): void {
    if (finished) {
      throw new Error("Cannot add rows after profiling has finished.");
    }

    if (row.length > columnNames.length) {
      throw new Error("A data row contains more values than the column headers.");
    }

    rowCount++;

    for (let index = 0; index < columnNames.length; index++) {
      const accumulator = accumulators[index];
      const value = row[index];

      accumulator.totalCount++;

      if (isMissing(value)) {
        accumulator.missingCount++;
        continue;
      }

      const classified = classifyValue(value);
      accumulator.kinds.add(classified.kind);

      const uniqueKey =
        `${typeof classified.displayValue}:${String(classified.displayValue)}`;

      if (!accumulator.uniqueValues.has(uniqueKey)) {
        if (
          accumulator.uniqueValues.size < settings.maxUniqueValues &&
          trackedUniqueValues < settings.totalUniqueValueBudget
        ) {
          accumulator.uniqueValues.add(uniqueKey);
          trackedUniqueValues++;
        } else {
          accumulator.uniqueExact = false;
        }
      }

      const frequencyWasReplaced = addFrequency(
        accumulator.frequencies,
        classified.displayValue,
        settings.topCategoryCount,
      );

      if (frequencyWasReplaced) {
        accumulator.frequenciesExact = false;
      }

      if (
        classified.kind === "number" &&
        classified.numericValue !== null
      ) {
        addNumeric(
          accumulator.numeric,
          classified.numericValue,
          sampleLimit,
        );
      }
    }
  }

  function finish(): DatasetProfile {
    if (finished) {
      throw new Error("The dataset profiler has already been finalized.");
    }

    finished = true;

    const columns = accumulators.map((accumulator, index): ColumnProfile => {
      const numeric = accumulator.numeric;
      const dataType = resolveDataType(accumulator.kinds);
      const isNumeric = dataType === "number";

      const numericProfile: NumericProfile | null =
        isNumeric && numeric.count > 0
          ? createNumericProfile(numeric)
          : null;

      const topValues = [...accumulator.frequencies.values()]
        .sort((a, b) => b.count - a.count)
        .map((candidate) => ({ ...candidate }));

      return {
        name: columnNames[index],
        dataType,
        totalCount: accumulator.totalCount,
        nonMissingCount:
          accumulator.totalCount - accumulator.missingCount,
        missingCount: accumulator.missingCount,
        missingPercentage:
          accumulator.totalCount === 0
            ? 0
            : (accumulator.missingCount / accumulator.totalCount) * 100,
        uniqueCount: accumulator.uniqueValues.size,
        uniqueCountMethod: accumulator.uniqueExact
          ? "exact"
          : "approximate",
        numeric: numericProfile,
        topValues,
        frequenciesMethod: accumulator.frequenciesExact
          ? "exact"
          : "approximate",
      };
    });

    return {
      rowCount,
      columnCount: columnNames.length,
      columns,
    };
  }

  return { addRow, finish };
}

export function profileRows(
  columnNames: string[],
  rows: Iterable<readonly unknown[]>,
  options: ProfileOptions = {},
): DatasetProfile {
  const profiler = createDatasetProfiler(columnNames, options);

  for (const row of rows) {
    profiler.addRow(row);
  }

  return profiler.finish();
}

export async function profileAsyncRows(
  columnNames: string[],
  rows: AsyncIterable<readonly unknown[]>,
  options: ProfileOptions = {},
): Promise<DatasetProfile> {
  const profiler = createDatasetProfiler(columnNames, options);

  for await (const row of rows) {
    profiler.addRow(row);
  }

  return profiler.finish();
}