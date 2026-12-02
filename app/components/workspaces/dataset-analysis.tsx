"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type ProfileDataType =
  | "number"
  | "text"
  | "boolean"
  | "date"
  | "mixed"
  | "unknown";

type CategoryFrequency = {
  value: string | number | boolean;
  count: number;
  error: number;
};

type NumericProfile = {
  count: number;
  mean: number;
  median: number;
  medianMethod: "exact" | "approximate";
  populationStandardDeviation: number;
  min: number;
  max: number;
};

type ColumnProfile = {
  name: string;
  dataType: ProfileDataType;
  totalCount: number;
  nonMissingCount: number;
  missingCount: number;
  missingPercentage: number;
  uniqueCount: number;
  uniqueCountMethod: "exact" | "approximate";
  numeric: NumericProfile | null;
  topValues: CategoryFrequency[];
  frequenciesMethod: "exact" | "approximate";
};

type DatasetProfileResponse = {
  success: boolean;
  profile?: {
    datasetId: string;
    name: string;
    fileName: string;
    fileType: "CSV" | "XLSX";
    rowCount: number;
    columnCount: number;
    columns: ColumnProfile[];
    worksheetName?: string;
  };
  error?: {
    code?: string;
    message?: string;
  };
};

type DatasetAnalysisProps = {
  datasetId: string;
};

function formatNumber(value: number): string {
  return value.toLocaleString(undefined, {
    maximumFractionDigits: 4,
  });
}

function formatPercentage(value: number): string {
  return `${value.toFixed(2)}%`;
}

function formatDataType(value: ProfileDataType): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatMethod(value: "exact" | "approximate"): string {
  return value === "exact" ? "Exact" : "Approximate";
}

function formatValue(value: string | number | boolean): string {
  return String(value);
}

export default function DatasetAnalysis({
  datasetId,
}: DatasetAnalysisProps) {
  const [profile, setProfile] =
    useState<NonNullable<DatasetProfileResponse["profile"]> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadProfile() {
      try {
        setLoading(true);
        setError("");
        setProfile(null);

        const response = await fetch(
          `/api/datasets/${encodeURIComponent(datasetId)}/profile`,
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const result = (await response.json()) as DatasetProfileResponse;

        if (!response.ok || !result.success || !result.profile) {
          throw new Error(
            result.error?.message ?? "Unable to generate the dataset profile."
          );
        }

        setProfile(result.profile);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred while profiling this dataset."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadProfile();

    return () => controller.abort();
  }, [datasetId]);

  if (loading) {
    return (
      <div className="ih-content ih-analysis-content">
        <Link className="ih-analysis-back-link" href="/analysis">
          {"\u2190"} All datasets
        </Link>
        <div className="ih-analysis-state ih-analysis-profile-state" role="status">
          <span className="ih-analysis-loader" aria-hidden="true" />
          <strong>Generating dataset profile</strong>
          <p>
            Reading the dataset and calculating column-level statistics.
            Large datasets may take a little longer.
          </p>
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="ih-content ih-analysis-content">
        <Link className="ih-analysis-back-link" href="/analysis">
          {"\u2190"} All datasets
        </Link>
        <div className="ih-analysis-state ih-analysis-error" role="alert">
          <strong>Could not profile this dataset</strong>
          <p>{error || "The profile response was incomplete."}</p>
          <div className="ih-analysis-error-actions">
            <button
              type="button"
              className="ih-secondary-button"
              onClick={() => window.location.reload()}
            >
              Try again
            </button>
            <Link className="ih-primary-button" href="/analysis">
              Choose another dataset
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const columnsWithMissing = profile.columns.filter(
    (column) => column.missingCount > 0
  ).length;

  const numericColumns = profile.columns.filter(
    (column) => column.numeric !== null
  ).length;

  const approximateColumns = profile.columns.filter(
    (column) =>
      column.uniqueCountMethod === "approximate" ||
      column.frequenciesMethod === "approximate" ||
      column.numeric?.medianMethod === "approximate"
  ).length;

  return (
    <div className="ih-content ih-analysis-content">
      <div className="ih-analysis-profile-toolbar">
        <Link className="ih-analysis-back-link" href="/analysis">
          {"\u2190"} All datasets
        </Link>
        <span className="ih-analysis-profile-badge">DATASET PROFILING</span>
      </div>

      <section className="ih-welcome ih-analysis-welcome">
        <div>
          <p className="ih-eyebrow">DATA ANALYSIS / PROFILING</p>
          <h1>{profile.name}</h1>
          <p className="ih-welcome-description">
            Structural and statistical overview of {profile.fileName}.
          </p>
          {profile.worksheetName && (
            <p className="ih-analysis-worksheet">
              Worksheet: <strong>{profile.worksheetName}</strong>
            </p>
          )}
        </div>
        <span className="ih-analysis-format-badge">{profile.fileType}</span>
      </section>

      <section className="ih-analysis-metric-grid" aria-label="Dataset summary">
        <article className="ih-analysis-metric">
          <span>Total rows</span>
          <strong>{formatNumber(profile.rowCount)}</strong>
          <small>Records processed</small>
        </article>
        <article className="ih-analysis-metric">
          <span>Total columns</span>
          <strong>{formatNumber(profile.columnCount)}</strong>
          <small>Variables identified</small>
        </article>
        <article className="ih-analysis-metric">
          <span>Numeric columns</span>
          <strong>{formatNumber(numericColumns)}</strong>
          <small>Columns with numeric statistics</small>
        </article>
        <article className="ih-analysis-metric">
          <span>Columns with missing data</span>
          <strong>{formatNumber(columnsWithMissing)}</strong>
          <small>At least one missing value</small>
        </article>
      </section>

      <section className="ih-library-section ih-analysis-profile-section">
        <div className="ih-library-heading">
          <div>
            <h2>Column profile</h2>
            <p>
              Data types, completeness, uniqueness, and numeric summaries
              for each variable.
            </p>
          </div>
          <span className="ih-analysis-dataset-count">
            {profile.columns.length} columns
          </span>
        </div>

        {approximateColumns > 0 && (
          <div className="ih-analysis-method-note">
            <strong>Statistical method notice</strong>
            <p>
              Some column summaries use approximate methods to keep
              processing bounded for large datasets. The affected columns
              and methods are identified below.
            </p>
          </div>
        )}

        <div className="ih-analysis-column-list">
          {profile.columns.map((column, index) => (
            <details
              className="ih-analysis-column"
              key={`${column.name}-${index}`}
            >
              <summary>
                <span className="ih-analysis-column-index">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="ih-analysis-column-name" title={column.name}>
                  {column.name}
                </span>
                <span className="ih-analysis-type-badge">
                  {formatDataType(column.dataType)}
                </span>
                <span className="ih-analysis-missing-summary">
                  {formatPercentage(column.missingPercentage)} missing
                </span>
                <span className="ih-analysis-expand" aria-hidden="true">
                  {"\u2304"}
                </span>
              </summary>

              <div className="ih-analysis-column-content">
                <div className="ih-analysis-column-stats">
                  <div>
                    <span>Non-missing</span>
                    <strong>{formatNumber(column.nonMissingCount)}</strong>
                  </div>
                  <div>
                    <span>Missing</span>
                    <strong>{formatNumber(column.missingCount)}</strong>
                  </div>
                  <div>
                    <span>Unique values</span>
                    <strong>{formatNumber(column.uniqueCount)}</strong>
                    <small>
                      {formatMethod(column.uniqueCountMethod)}
                    </small>
                  </div>
                  <div>
                    <span>Missing percentage</span>
                    <strong>{formatPercentage(column.missingPercentage)}</strong>
                  </div>
                </div>

                {column.numeric && (
                  <div className="ih-analysis-numeric-section">
                    <h3>Numeric statistics</h3>
                    <div className="ih-analysis-numeric-grid">
                      <div>
                        <span>Minimum</span>
                        <strong>{formatNumber(column.numeric.min)}</strong>
                      </div>
                      <div>
                        <span>Maximum</span>
                        <strong>{formatNumber(column.numeric.max)}</strong>
                      </div>
                      <div>
                        <span>Mean</span>
                        <strong>{formatNumber(column.numeric.mean)}</strong>
                      </div>
                      <div>
                        <span>Median</span>
                        <strong>{formatNumber(column.numeric.median)}</strong>
                        <small>
                          {formatMethod(column.numeric.medianMethod)}
                        </small>
                      </div>
                      <div>
                        <span>Population standard deviation</span>
                        <strong>
                          {formatNumber(
                            column.numeric.populationStandardDeviation
                          )}
                        </strong>
                      </div>
                      <div>
                        <span>Numeric observations</span>
                        <strong>{formatNumber(column.numeric.count)}</strong>
                      </div>
                    </div>
                  </div>
                )}

                {column.topValues.length > 0 && (
                  <div className="ih-analysis-values-section">
                    <div className="ih-analysis-values-heading">
                      <h3>Most frequent values</h3>
                      <span>
                        {formatMethod(column.frequenciesMethod)}
                      </span>
                    </div>
                    <div className="ih-analysis-values-list">
                      {column.topValues.map((item, valueIndex) => (
                        <div
                          className="ih-analysis-value-row"
                          key={`${String(item.value)}-${valueIndex}`}
                        >
                          <span title={formatValue(item.value)}>
                            {formatValue(item.value)}
                          </span>
                          <strong>{formatNumber(item.count)}</strong>
                          {item.error > 0 && (
                            <small>
                              Error bound: {formatNumber(item.error)}
                            </small>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </details>
          ))}
        </div>
      </section>

      <p className="ih-analysis-profile-footnote">
        Profile generated from the dataset file. Missing-value counts and
        numeric summaries are based on the profiling service&apos;s documented
        rules. Approximation labels are shown where applicable.
      </p>
    </div>
  );
}