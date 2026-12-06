"use client";

import { useCallback, useEffect, useState } from "react";

type QualityRecommendation = {
  code: string;
  severity: "info" | "warning";
  title: string;
  description: string;
  affectedColumns?: string[];
};

type QualityColumn = {
  name: string;
  missingCount: number;
  missingPercentage: number;
};

type DatasetQualityResponse = {
  success: boolean;
  quality?: {
    dataset: {
      datasetId: string;
      name: string;
      fileName: string;
      fileType: "CSV" | "XLSX";
      rowCount: number;
      columnCount: number;
      worksheetName?: string;
    };
    completeness: {
      totalCells: number;
      nonMissingCells: number;
      missingCells: number;
      completenessPercentage: number;
      missingPercentage: number;
      columnsWithMissingValues: number;
      columns: QualityColumn[];
    };
    duplicates: {
      rowCount: number;
      duplicateRows: number;
      duplicateGroups: number;
      trackedFingerprints: number;
      untrackedRows: number;
      detectionComplete: boolean;
    };
    structure: {
      mixedTypeColumns: string[];
      emptyColumns: string[];
      constantColumns: string[];
      mixedTypeCount: number;
      emptyColumnCount: number;
      constantColumnCount: number;
    };
    recommendations: QualityRecommendation[];
  };
  error?: {
    code?: string;
    message?: string;
  };
};

type DatasetQualityProps = {
  datasetId: string;
};

function formatNumber(value: number): string {
  return value.toLocaleString();
}

function formatPercentage(value: number): string {
  return `${value.toFixed(2)}%`;
}

export default function DatasetQuality({
  datasetId,
}: DatasetQualityProps) {
  const [quality, setQuality] =
    useState<NonNullable<DatasetQualityResponse["quality"]> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const loadQuality = useCallback(
    async (signal: AbortSignal) => {
      try {
        setLoading(true);
        setError("");
        setQuality(null);

        const response = await fetch(
          `/api/datasets/${encodeURIComponent(datasetId)}/quality`,
          {
            method: "GET",
            cache: "no-store",
            signal,
          }
        );

        const result = (await response.json()) as DatasetQualityResponse;

        if (!response.ok || !result.success || !result.quality) {
          throw new Error(
            result.error?.message ??
              "Unable to complete the dataset quality assessment."
          );
        }

        setQuality(result.quality);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred during quality assessment."
        );
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [datasetId]
  );

  useEffect(() => {
    const controller = new AbortController();

    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void loadQuality(controller.signal);
      }
    });

    return () => controller.abort();
  }, [loadQuality, reloadKey]);

  if (loading) {
    return (
      <div className="ih-analysis-tab-content">
        <div
          className="ih-analysis-state ih-analysis-profile-state"
          role="status"
        >
          <span className="ih-analysis-loader" aria-hidden="true" />
          <strong>Assessing dataset quality</strong>
          <p>
            Evaluating completeness, duplicate records and structural
            consistency. Large datasets may take a little longer.
          </p>
        </div>
      </div>
    );
  }

  if (error || !quality) {
    return (
      <div className="ih-analysis-tab-content">
        <div className="ih-analysis-state ih-analysis-error" role="alert">
          <strong>Could not assess dataset quality</strong>
          <p>{error || "The quality assessment response was incomplete."}</p>
          <div className="ih-analysis-error-actions">
            <button
              type="button"
              className="ih-secondary-button"
              onClick={() => setReloadKey((current) => current + 1)}
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { dataset, completeness, duplicates, structure, recommendations } =
    quality;

  const structuralIssueCount =
    structure.mixedTypeCount +
    structure.emptyColumnCount +
    structure.constantColumnCount;

  return (
    <div className="ih-analysis-tab-content">
      <section className="ih-welcome ih-analysis-welcome">
        <div>
          <p className="ih-eyebrow">DATA ANALYSIS / QUALITY ASSESSMENT</p>
          <h1>{dataset.name}</h1>
          <p className="ih-welcome-description">
            Data completeness, consistency and duplicate-record assessment
            for {dataset.fileName}.
          </p>
          {dataset.worksheetName && (
            <p className="ih-analysis-worksheet">
              Worksheet: <strong>{dataset.worksheetName}</strong>
            </p>
          )}
        </div>
        <span className="ih-analysis-format-badge">{dataset.fileType}</span>
      </section>

      <section
        className="ih-analysis-metric-grid"
        aria-label="Dataset quality summary"
      >
        <article className="ih-analysis-metric">
          <span>Data completeness</span>
          <strong>{formatPercentage(completeness.completenessPercentage)}</strong>
          <small>{formatNumber(completeness.nonMissingCells)} populated cells</small>
        </article>

        <article className="ih-analysis-metric">
          <span>Missing cells</span>
          <strong>{formatNumber(completeness.missingCells)}</strong>
          <small>
            {formatPercentage(completeness.missingPercentage)} of all cells
          </small>
        </article>

        <article className="ih-analysis-metric">
          <span>Duplicate rows</span>
          <strong>{formatNumber(duplicates.duplicateRows)}</strong>
          <small>
            {formatNumber(duplicates.duplicateGroups)} duplicate groups
          </small>
        </article>

        <article className="ih-analysis-metric">
          <span>Structural issues</span>
          <strong>{formatNumber(structuralIssueCount)}</strong>
          <small>Across identified columns</small>
        </article>
      </section>

      <section className="ih-library-section ih-quality-section">
        <div className="ih-library-heading">
          <div>
            <h2>Dataset completeness</h2>
            <p>
              How much of the dataset contains populated values.
            </p>
          </div>
          <span className="ih-analysis-dataset-count">
            {formatNumber(completeness.totalCells)} total cells
          </span>
        </div>

        <div
          className="ih-quality-completeness-bar"
          role="img"
          aria-label={`${formatPercentage(completeness.completenessPercentage)} complete and ${formatPercentage(completeness.missingPercentage)} missing`}
        >
          <span
            className="ih-quality-completeness-filled"
            style={{
              width: `${Math.min(100, Math.max(0, completeness.completenessPercentage))}%`,
            }}
          />
        </div>

        <div className="ih-quality-completeness-legend">
          <span>
            <i className="ih-quality-legend-complete" />
            Populated: {formatNumber(completeness.nonMissingCells)}
          </span>
          <span>
            <i className="ih-quality-legend-missing" />
            Missing: {formatNumber(completeness.missingCells)}
          </span>
        </div>

        <div className="ih-quality-subheading">
          <h3>Completeness by column</h3>
          <span>
            {formatNumber(completeness.columnsWithMissingValues)} columns with
            missing values
          </span>
        </div>

        {completeness.columns.length === 0 ? (
          <p className="ih-quality-empty">
            No column-level completeness information is available.
          </p>
        ) : (
          <div className="ih-quality-column-list">
            {completeness.columns.map((column, index) => {
              const completePercentage = Math.min(
                100,
                Math.max(0, 100 - column.missingPercentage)
              );

              return (
                <div
                  className="ih-quality-column-row"
                  key={`${column.name}-${index}`}
                >
                  <div className="ih-quality-column-heading">
                    <strong title={column.name}>{column.name}</strong>
                    <span>
                      {formatNumber(column.missingCount)} missing
                    </span>
                  </div>
                  <div
                    className="ih-quality-column-track"
                    role="img"
                    aria-label={`${column.name}: ${formatPercentage(completePercentage)} complete`}
                  >
                    <span
                      style={{ width: `${completePercentage}%` }}
                    />
                  </div>
                  <small>
                    {formatPercentage(column.missingPercentage)} missing
                  </small>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="ih-library-section ih-quality-section">
        <div className="ih-library-heading">
          <div>
            <h2>Structural assessment</h2>
            <p>
              Columns that may require review before analysis or modelling.
            </p>
          </div>
          <span className="ih-analysis-dataset-count">
            {formatNumber(structuralIssueCount)} findings
          </span>
        </div>

        <div className="ih-quality-structure-grid">
          <article className="ih-quality-structure-card">
            <span>Empty columns</span>
            <strong>{formatNumber(structure.emptyColumnCount)}</strong>
            <p>Columns containing no populated values.</p>
            {structure.emptyColumns.length > 0 && (
              <div className="ih-quality-tag-list">
                {structure.emptyColumns.map((column) => (
                  <span key={column}>{column}</span>
                ))}
              </div>
            )}
          </article>

          <article className="ih-quality-structure-card">
            <span>Mixed data types</span>
            <strong>{formatNumber(structure.mixedTypeCount)}</strong>
            <p>Columns containing inconsistent value types.</p>
            {structure.mixedTypeColumns.length > 0 && (
              <div className="ih-quality-tag-list">
                {structure.mixedTypeColumns.map((column) => (
                  <span key={column}>{column}</span>
                ))}
              </div>
            )}
          </article>

          <article className="ih-quality-structure-card">
            <span>Constant columns</span>
            <strong>{formatNumber(structure.constantColumnCount)}</strong>
            <p>Columns with only one distinct observed value.</p>
            {structure.constantColumns.length > 0 && (
              <div className="ih-quality-tag-list">
                {structure.constantColumns.map((column) => (
                  <span key={column}>{column}</span>
                ))}
              </div>
            )}
          </article>
        </div>
      </section>

      <section className="ih-library-section ih-quality-section">
        <div className="ih-library-heading">
          <div>
            <h2>Duplicate record assessment</h2>
            <p>
              Repeated rows identified using row fingerprints.
            </p>
          </div>
          <span
            className={`ih-quality-status ${
              duplicates.detectionComplete
                ? "ih-quality-status-complete"
                : "ih-quality-status-warning"
            }`}
          >
            {duplicates.detectionComplete
              ? "Detection complete"
              : "Partial detection"}
          </span>
        </div>

        <div className="ih-quality-duplicate-grid">
          <div>
            <span>Rows processed</span>
            <strong>{formatNumber(duplicates.rowCount)}</strong>
          </div>
          <div>
            <span>Duplicate rows</span>
            <strong>{formatNumber(duplicates.duplicateRows)}</strong>
          </div>
          <div>
            <span>Duplicate groups</span>
            <strong>{formatNumber(duplicates.duplicateGroups)}</strong>
          </div>
          <div>
            <span>Tracked fingerprints</span>
            <strong>{formatNumber(duplicates.trackedFingerprints)}</strong>
          </div>
        </div>

        {!duplicates.detectionComplete && (
          <div className="ih-quality-warning" role="status">
            <strong>Duplicate detection was limited</strong>
            <p>
              {formatNumber(duplicates.untrackedRows)} rows could not be
              tracked after the fingerprint limit was reached. The reported
              duplicate count is therefore not guaranteed to include every
              duplicate in the dataset.
            </p>
          </div>
        )}
      </section>

      <section className="ih-library-section ih-quality-section">
        <div className="ih-library-heading">
          <div>
            <h2>Quality recommendations</h2>
            <p>
              Suggested actions based on the confirmed assessment findings.
            </p>
          </div>
          <span className="ih-analysis-dataset-count">
            {formatNumber(recommendations.length)} recommendations
          </span>
        </div>

        {recommendations.length === 0 ? (
          <div className="ih-quality-empty-state">
            <strong>No quality issues identified</strong>
            <p>
              The assessment did not identify any issues requiring
              recommendations.
            </p>
          </div>
        ) : (
          <div className="ih-quality-recommendations">
            {recommendations.map((recommendation, index) => (
              <article
                className={`ih-quality-recommendation ih-quality-recommendation-${recommendation.severity}`}
                key={`${recommendation.code}-${index}`}
              >
                <div className="ih-quality-recommendation-heading">
                  <span>{recommendation.title}</span>
                  <small>
                    {recommendation.severity === "warning"
                      ? "Warning"
                      : "Information"}
                  </small>
                </div>
                <p>{recommendation.description}</p>
                {recommendation.affectedColumns &&
                  recommendation.affectedColumns.length > 0 && (
                    <div className="ih-quality-tag-list">
                      {recommendation.affectedColumns.map((column) => (
                        <span key={column}>{column}</span>
                      ))}
                    </div>
                  )}
              </article>
            ))}
          </div>
        )}
      </section>

      <p className="ih-analysis-profile-footnote">
        Assessment generated from the stored dataset file. Duplicate detection
        and statistical findings are subject to the limits reported above.
      </p>
    </div>
  );
}

