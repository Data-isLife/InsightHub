"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";

type VisualizationChartType =
  | "histogram"
  | "category-distribution"
  | "boolean-distribution";

type VisualizationAggregationMethod =
  | "exact"
  | "approximate"
  | "sampled";

type VisualizationChartPoint = {
  label: string;
  value: number;
  error?: number;
};

type RecommendedVisualization = {
  id: string;
  title: string;
  description: string;
  chartType: VisualizationChartType;
  column: string;
  dataType: string;
  aggregationMethod: VisualizationAggregationMethod;
  points: VisualizationChartPoint[];
};

type DatasetVisualizationColumn = {
  name: string;
  dataType: "number" | "text" | "boolean" | "date" | "mixed" | "unknown";
};
type CustomChartType =
  | "bar"
  | "line"
  | "area"
  | "pie"
  | "doughnut"
  | "scatter"
  | "histogram";

type CustomAggregation = "sum" | "average" | "count" | "min" | "max";
type CustomChartConfig = {
  chartType: CustomChartType;
  categoryColumn?: string;
  valueColumn?: string;
  xColumn?: string;
  yColumn?: string;
  aggregation?: CustomAggregation;
};

type CustomGroupedPoint = {
  label: string;
  value: number;
};

type CustomScatterPoint = {
  x: number;
  y: number;
};

type CustomHistogramPoint = {
  label: string;
  value: number;
  lowerBound: number;
  upperBound: number;
};

type CustomChartPoint =
  | CustomGroupedPoint
  | CustomScatterPoint
  | CustomHistogramPoint;

type CustomVisualization = {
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

type CustomVisualizationResponse = {
  success: boolean;
  customVisualization?: CustomVisualization;
  error?: {
    code?: string;
    message?: string;
  };
};

type VisualizationResponse = {
  success: boolean;
  visualization?: {
    datasetId: string;
    name: string;
    fileName: string;
    fileType: string;
    rowCount: number;
    columnCount: number;
    columns: DatasetVisualizationColumn[];
    recommendations: RecommendedVisualization[];
  };
  error?: {
    code?: string;
    message?: string;
  };
};

type VisualizationStudioProps = {
  datasetId: string;
};

function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value);
}

function getMethodLabel(method: VisualizationAggregationMethod): string {
  switch (method) {
    case "exact":
      return "Exact";
    case "approximate":
      return "Approximate";
    case "sampled":
      return "Sampled";
  }
}

function buildChartOption(
  recommendation: RecommendedVisualization,
): EChartsOption {
  const points = recommendation.points;

  if (recommendation.chartType === "boolean-distribution") {
    return {
      tooltip: {
        trigger: "item",
        formatter: "{b}: {c} ({d}%)",
      },
      series: [
        {
          type: "pie",
          radius: ["48%", "72%"],
          avoidLabelOverlap: true,
          label: {
            show: true,
            formatter: "{b}",
          },
          data: points.map((point) => ({
            name: point.label,
            value: point.value,
          })),
        },
      ],
    };
  }

  if (recommendation.chartType === "category-distribution") {
    return {
      tooltip: {
        trigger: "axis",
        axisPointer: {
          type: "shadow",
        },
      },
      grid: {
        left: 12,
        right: 24,
        top: 16,
        bottom: 12,
        containLabel: true,
      },
      xAxis: {
        type: "value",
        minInterval: 1,
      },
      yAxis: {
        type: "category",
        data: points.map((point) => point.label),
        axisLabel: {
          width: 130,
          overflow: "truncate",
        },
      },
      series: [
        {
          type: "bar",
          data: points.map((point) => point.value),
          barMaxWidth: 24,
        },
      ],
    };
  }

  return {
    tooltip: {
      trigger: "axis",
      axisPointer: {
        type: "shadow",
      },
    },
    grid: {
      left: 12,
      right: 20,
      top: 16,
      bottom: 36,
      containLabel: true,
    },
    xAxis: {
      type: "category",
      data: points.map((point) => point.label),
      axisLabel: {
        rotate: 30,
      },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
    },
    series: [
      {
        type: "bar",
        data: points.map((point) => point.value),
        barMaxWidth: 28,
      },
    ],
  };
}

function buildCustomChartOption(
  visualization: CustomVisualization,
): EChartsOption {
  const points = visualization.points;

  if (visualization.chartType === "scatter") {
    const scatterPoints = points.filter(
      (point): point is CustomScatterPoint =>
        "x" in point && "y" in point,
    );

    return {
      tooltip: {
        trigger: "item",
        formatter: (params) => {
          const item = Array.isArray(params) ? params[0] : params;
          const value =
            item && Array.isArray(item.value) ? item.value : [];
          return `X: ${value[0]}<br/>Y: ${value[1]}`;
        },
      },
      grid: {
        left: 20,
        right: 24,
        top: 20,
        bottom: 36,
        containLabel: true,
      },
      xAxis: { type: "value", name: visualization.xColumn ?? "X" },
      yAxis: { type: "value", name: visualization.yColumn ?? "Y" },
      series: [
        {
          type: "scatter",
          data: scatterPoints.map((point) => [point.x, point.y]),
          symbolSize: 8,
        },
      ],
    };
  }

  const groupedPoints = points.filter(
    (point): point is CustomGroupedPoint =>
      "label" in point && "value" in point,
  );

  if (visualization.chartType === "pie" ||
      visualization.chartType === "doughnut") {
    return {
      tooltip: {
        trigger: "item",
        formatter: "{b}: {c} ({d}%)",
      },
      series: [
        {
          type: "pie",
          radius:
            visualization.chartType === "doughnut"
              ? ["48%", "72%"]
              : "72%",
          avoidLabelOverlap: true,
          label: { show: true, formatter: "{b}" },
          data: groupedPoints.map((point) => ({
            name: point.label,
            value: point.value,
          })),
        },
      ],
    };
  }

  const isHorizontal = visualization.chartType === "bar";

  return {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
    },
    grid: {
      left: 16,
      right: 24,
      top: 20,
      bottom: 36,
      containLabel: true,
    },
    xAxis: isHorizontal
      ? {
          type: "value",
          minInterval: 1,
        }
      : {
          type: "category",
          data: groupedPoints.map((point) => point.label),
          axisLabel: { rotate: 30 },
        },
    yAxis: isHorizontal
      ? {
          type: "category",
          data: groupedPoints.map((point) => point.label),
          axisLabel: { width: 130, overflow: "truncate" },
        }
      : {
          type: "value",
        },
    series: [
      {
        type:
          visualization.chartType === "line" ||
          visualization.chartType === "area"
            ? "line"
            : "bar",
        data: groupedPoints.map((point) => point.value),
        ...(visualization.chartType === "area"
          ? { areaStyle: { opacity: 0.25 } }
          : {}),
        smooth: visualization.chartType === "line" ||
          visualization.chartType === "area",
        barMaxWidth: 28,
      },
    ],
  };
}
export default function VisualizationStudio({
  datasetId,
}: VisualizationStudioProps) {
  const [visualization, setVisualization] =
    useState<VisualizationResponse["visualization"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  const [customChartType, setCustomChartType] =
    useState<CustomChartType>("bar");
  const [customAggregation, setCustomAggregation] =
    useState<CustomAggregation>("sum");
  const [categoryColumn, setCategoryColumn] = useState("");
  const [valueColumn, setValueColumn] = useState("");
  const [xColumn, setXColumn] = useState("");
  const [yColumn, setYColumn] = useState("");
  const [customVisualization, setCustomVisualization] =
    useState<CustomVisualization | null>(null);
  const [customLoading, setCustomLoading] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadVisualizations() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(
          `/api/datasets/${encodeURIComponent(datasetId)}/visualizations`,
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const result =
          (await response.json()) as VisualizationResponse;

        if (
          !response.ok ||
          !result.success ||
          !result.visualization
        ) {
          throw new Error(
            result.error?.message ??
              "Unable to generate dataset visualizations.",
          );
        }

        setVisualization(result.visualization);

        const columns = result.visualization.columns;
        const numericColumns = columns.filter(
          (column) => column.dataType === "number",
        );

        const defaultCategory =
          columns.find((column) => column.dataType !== "number")?.name ??
          columns[0]?.name ??
          "";

        setCategoryColumn(defaultCategory);
        setValueColumn(numericColumns[0]?.name ?? "");
        setXColumn(numericColumns[0]?.name ?? "");
        setYColumn(numericColumns[1]?.name ?? "");
        setCustomVisualization(null);
        setCustomError(null);
      } catch (caughtError) {
        if (controller.signal.aborted) {
          return;
        }

        setError(
          caughtError instanceof Error
            ? caughtError.message
            : "An unexpected error occurred while generating visualizations.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadVisualizations();

    return () => controller.abort();
  }, [datasetId, retry]);

  const numericColumns =
    visualization?.columns.filter(
      (column) => column.dataType === "number",
    ) ?? [];

  const isGroupedChart =
    customChartType === "bar" ||
    customChartType === "line" ||
    customChartType === "area" ||
    customChartType === "pie" ||
    customChartType === "doughnut";

  const canGenerateCustomChart =
    !customLoading &&
    (customChartType === "scatter"
      ? Boolean(
          xColumn &&
          yColumn &&
          xColumn !== yColumn &&
          numericColumns.some((column) => column.name === xColumn) &&
          numericColumns.some((column) => column.name === yColumn),
        )
      : customChartType === "histogram"
        ? numericColumns.some((column) => column.name === valueColumn)
        : Boolean(
            categoryColumn &&
            visualization?.columns.some(
              (column) => column.name === categoryColumn,
            ) &&
            (customAggregation === "count" ||
              numericColumns.some(
                (column) => column.name === valueColumn,
              )),
          ));

  async function generateCustomChart() {
    if (!canGenerateCustomChart) return;

    const config: CustomChartConfig = {
      chartType: customChartType,
      ...(isGroupedChart
        ? {
            categoryColumn,
            aggregation: customAggregation,
            ...(customAggregation !== "count" ? { valueColumn } : {}),
          }
        : customChartType === "scatter"
          ? { xColumn, yColumn }
          : { valueColumn }),
    };

    setCustomLoading(true);
    setCustomError(null);

    try {
      const response = await fetch(
        `/api/datasets/${encodeURIComponent(datasetId)}/visualizations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify(config),
        },
      );

      const result =
        (await response.json()) as CustomVisualizationResponse;

      if (!response.ok || !result.success || !result.customVisualization) {
        throw new Error(
          result.error?.message ??
            "Unable to generate this custom chart.",
        );
      }

      setCustomVisualization(result.customVisualization);
    } catch (caughtError) {
      setCustomVisualization(null);
      setCustomError(
        caughtError instanceof Error
          ? caughtError.message
          : "An unexpected error occurred while generating the custom chart.",
      );
    } finally {
      setCustomLoading(false);
    }
  }
  if (loading) {
    return (
      <div className="ih-analysis-tab-content">
        <div
          className="ih-analysis-state ih-analysis-profile-state"
          role="status"
          aria-live="polite"
        >
          <span className="ih-analysis-loader" aria-hidden="true" />
          <strong>Generating dataset visualizations</strong>
          <p>
            Analysing your dataset and preparing recommended charts.
            Large datasets may take a little longer.
          </p>
        </div>
      </div>
    );
  }

  if (error || !visualization) {
    return (
      <div className="ih-analysis-tab-content">
        <div className="ih-analysis-state ih-analysis-error" role="alert">
          <strong>Unable to load visualizations</strong>
          <p>{error ?? "The visualization data could not be loaded."}</p>
          <div className="ih-analysis-error-actions">
            <button
              type="button"
              className="ih-secondary-button"
              onClick={() => setRetry((current) => current + 1)}
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ih-analysis-tab-content ih-visualization-studio">
      <Link href="/visualizations" className="ih-visualization-back-link">
        <span aria-hidden="true">&larr;</span> All datasets
      </Link>
      <section className="ih-welcome ih-analysis-welcome">
        <div>
          <span className="ih-analysis-eyebrow">
            VISUALIZATION STUDIO
          </span>
          <h2>{visualization.name}</h2>
          <p>
            Explore automatically generated charts based on the
            structure and contents of your dataset.
          </p>
        </div>
        <span className="ih-analysis-badge">
          Recommended visualizations
        </span>
      </section>

      <section
        className="ih-analysis-metric-grid"
        aria-label="Dataset visualization summary"
      >
        <article className="ih-analysis-metric">
          <span>Total rows</span>
          <strong>{formatNumber(visualization.rowCount)}</strong>
          <small>Dataset records</small>
        </article>

        <article className="ih-analysis-metric">
          <span>Total columns</span>
          <strong>{formatNumber(visualization.columnCount)}</strong>
          <small>Dataset fields</small>
        </article>

        <article className="ih-analysis-metric">
          <span>Recommended charts</span>
          <strong>
            {formatNumber(visualization.recommendations.length)}
          </strong>
          <small>Automatically generated</small>
        </article>
      </section>

      <section className="ih-visualization-section ih-custom-builder">
        <div className="ih-visualization-section-heading">
          <div>
            <h3>Custom chart builder</h3>
            <p>
              Choose a chart type and configure it using columns from this dataset.
            </p>
          </div>
        </div>

        <div className="ih-custom-builder-panel">
          <div className="ih-custom-builder-fields">
            <label className="ih-field">
              Chart type
              <select
                value={customChartType}
                onChange={(event) => {
                  setCustomChartType(event.target.value as CustomChartType);
                  setCustomVisualization(null);
                  setCustomError(null);
                }}
                disabled={customLoading}
              >
                <option value="bar">Bar chart</option>
                <option value="line">Line chart</option>
                <option value="area">Area chart</option>
                <option value="pie">Pie chart</option>
                <option value="doughnut">Doughnut chart</option>
                <option value="scatter">Scatter plot</option>
                <option value="histogram">Histogram</option>
              </select>
            </label>

            {isGroupedChart && (
              <>
                <label className="ih-field">
                  Category column
                  <select
                    value={categoryColumn}
                    onChange={(event) => {
                      setCategoryColumn(event.target.value);
                      setCustomVisualization(null);
                      setCustomError(null);
                    }}
                    disabled={customLoading}
                  >
                    {visualization.columns.map((column) => (
                      <option key={column.name} value={column.name}>
                        {column.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="ih-field">
                  Aggregation
                  <select
                    value={customAggregation}
                    onChange={(event) => {
                      setCustomAggregation(
                        event.target.value as CustomAggregation,
                      );
                      setCustomVisualization(null);
                      setCustomError(null);
                    }}
                    disabled={customLoading}
                  >
                    <option value="sum">Sum</option>
                    <option value="average">Average</option>
                    <option value="count">Count records</option>
                    <option value="min">Minimum</option>
                    <option value="max">Maximum</option>
                  </select>
                </label>

                {customAggregation !== "count" && (
                  <label className="ih-field">
                    Numeric value column
                    <select
                      value={valueColumn}
                      onChange={(event) => {
                        setValueColumn(event.target.value);
                        setCustomVisualization(null);
                        setCustomError(null);
                      }}
                      disabled={customLoading}
                    >
                      {numericColumns.map((column) => (
                        <option key={column.name} value={column.name}>
                          {column.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}

            {customChartType === "scatter" && (
              <>
                <label className="ih-field">
                  X-axis column
                  <select
                    value={xColumn}
                    onChange={(event) => {
                      setXColumn(event.target.value);
                      setCustomVisualization(null);
                      setCustomError(null);
                    }}
                    disabled={customLoading}
                  >
                    {numericColumns.map((column) => (
                      <option key={column.name} value={column.name}>
                        {column.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="ih-field">
                  Y-axis column
                  <select
                    value={yColumn}
                    onChange={(event) => {
                      setYColumn(event.target.value);
                      setCustomVisualization(null);
                      setCustomError(null);
                    }}
                    disabled={customLoading}
                  >
                    {numericColumns.map((column) => (
                      <option key={column.name} value={column.name}>
                        {column.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            {customChartType === "histogram" && (
              <label className="ih-field">
                Numeric value column
                <select
                  value={valueColumn}
                  onChange={(event) => {
                    setValueColumn(event.target.value);
                    setCustomVisualization(null);
                    setCustomError(null);
                  }}
                  disabled={customLoading}
                >
                  {numericColumns.map((column) => (
                    <option key={column.name} value={column.name}>
                      {column.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="ih-custom-builder-actions">
            <button
              type="button"
              className="ih-primary-button"
              onClick={() => void generateCustomChart()}
              disabled={!canGenerateCustomChart}
            >
              {customLoading ? "Generating chart..." : "Generate chart"}
            </button>
            {customChartType === "scatter" &&
              numericColumns.length < 2 && (
                <span className="ih-custom-builder-hint">
                  A scatter plot requires at least two numeric columns.
                </span>
              )}
            {customChartType === "histogram" &&
              numericColumns.length === 0 && (
                <span className="ih-custom-builder-hint">
                  A histogram requires a numeric column.
                </span>
              )}
            {isGroupedChart &&
              customAggregation !== "count" &&
              numericColumns.length === 0 && (
                <span className="ih-custom-builder-hint">
                  This aggregation requires a numeric column.
                </span>
              )}
          </div>

          {customError && (
            <div className="ih-custom-builder-error" role="alert">
              {customError}
            </div>
          )}
        </div>

        {customVisualization && (
          <article className="ih-visualization-card ih-custom-result">
            <div className="ih-visualization-card-header">
              <div>
                <h4>Your custom visualization</h4>
                <p>{customVisualization.message}</p>
              </div>
              <span className="ih-visualization-method">
                {customVisualization.aggregationMethod === "sampled"
                  ? "Sampled"
                  : "Exact"}
              </span>
            </div>

            <div className="ih-visualization-chart">
              <ReactECharts
                option={buildCustomChartOption(customVisualization)}
                notMerge
                lazyUpdate
                style={{ height: 360, width: "100%" }}
              />
            </div>

            <div className="ih-visualization-card-footer">
              <span>
                Rows processed:{" "}
                <strong>{formatNumber(customVisualization.rowCount)}</strong>
              </span>
              <span>
                Chart points:{" "}
                <strong>{formatNumber(customVisualization.chartPoints)}</strong>
              </span>
            </div>
          </article>
        )}
      </section>
      <section className="ih-visualization-section">
        <div className="ih-visualization-section-heading">
          <div>
            <h3>Recommended charts</h3>
            <p>
              Charts selected from the available data types and
              distributions in your dataset.
            </p>
          </div>
        </div>

        {visualization.recommendations.length === 0 ? (
          <div className="ih-analysis-state">
            <strong>No chart recommendations available</strong>
            <p>
              This dataset does not currently contain columns suitable
              for the supported chart types.
            </p>
          </div>
        ) : (
          <div className="ih-visualization-grid">
            {visualization.recommendations.map((recommendation) => (
              <article
                className="ih-visualization-card"
                key={recommendation.id}
              >
                <div className="ih-visualization-card-header">
                  <div>
                    <h4>{recommendation.title}</h4>
                    <p>{recommendation.description}</p>
                  </div>
                  <span className="ih-visualization-method">
                    {getMethodLabel(recommendation.aggregationMethod)}
                  </span>
                </div>

                <div className="ih-visualization-chart">
                  <ReactECharts
                    option={buildChartOption(recommendation)}
                    notMerge
                    lazyUpdate
                    style={{ height: 320, width: "100%" }}
                  />
                </div>

                <div className="ih-visualization-card-footer">
                  <span>
                    Column: <strong>{recommendation.column}</strong>
                  </span>
                  <span>
                    Data type: <strong>{recommendation.dataType}</strong>
                  </span>
                </div>

                {recommendation.aggregationMethod !== "exact" && (
                  <p className="ih-visualization-note">
                    This chart uses {recommendation.aggregationMethod}{" "}
                    aggregation. Values may be estimates.
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}




