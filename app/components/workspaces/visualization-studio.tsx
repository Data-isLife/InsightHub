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

type VisualizationResponse = {
  success: boolean;
  visualization?: {
    datasetId: string;
    name: string;
    fileName: string;
    fileType: string;
    rowCount: number;
    columnCount: number;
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

export default function VisualizationStudio({
  datasetId,
}: VisualizationStudioProps) {
  const [visualization, setVisualization] =
    useState<VisualizationResponse["visualization"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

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




