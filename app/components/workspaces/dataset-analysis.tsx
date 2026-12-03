
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import DatasetProfiling from "@/app/components/workspaces/dataset-profiling";

type Dataset = {
  id: string;
  name: string;
  description: string | null;
  file_name: string;
  file_type: "CSV" | "XLSX";
  file_size: number;
  row_count: number | null;
  column_count: number | null;
  created_at: string;
  is_owner: boolean;
};

type DatasetListResponse = {
  success?: boolean;
  datasets?: Dataset[];
  message?: string;
  error?: {
    message?: string;
  };
};

type DatasetAnalysisProps = {
  datasetId: string;
};

type WorkspaceTab = "overview" | "explorer" | "profiling" | "quality";

const tabs: { id: WorkspaceTab; label: string; description: string }[] = [
  {
    id: "overview",
    label: "Overview",
    description: "Dataset information and summary",
  },
  {
    id: "explorer",
    label: "Data Explorer",
    description: "Browse and interact with dataset records",
  },
  {
    id: "profiling",
    label: "Profiling",
    description: "Statistical and structural analysis",
  },
  {
    id: "quality",
    label: "Data Quality",
    description: "Completeness and quality assessment",
  },
];

function isWorkspaceTab(value: string | null): value is WorkspaceTab {
  return tabs.some((tab) => tab.id === value);
}

function formatNumber(value: number | null): string {
  return value === null ? "—" : value.toLocaleString();
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;

  const units = ["KB", "MB", "GB"];
  let size = bytes / 1024;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  return `${size.toFixed(2)} ${units[unitIndex]}`;
}

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Unknown";

  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default function DatasetAnalysis({
  datasetId,
}: DatasetAnalysisProps) {
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const activeTab: WorkspaceTab = isWorkspaceTab(requestedTab)
    ? requestedTab
    : "overview";

  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadDataset() {
      try {
        setLoading(true);
        setError("");
        setDataset(null);

        const response = await fetch("/api/datasets", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        const result = (await response.json()) as DatasetListResponse;

        if (!response.ok) {
          throw new Error(
            result.message ??
              result.error?.message ??
              "Unable to load dataset information."
          );
        }

        const matchingDataset = result.datasets?.find(
          (item) => item.id === datasetId
        );

        if (!matchingDataset) {
          throw new Error(
            "This dataset could not be found or you do not have permission to access it."
          );
        }

        setDataset(matchingDataset);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred while loading this dataset."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadDataset();

    return () => controller.abort();
  }, [datasetId]);

  if (loading) {
    return (
      <main className="ih-content ih-analysis-content">
        <div className="ih-analysis-state" role="status">
          <span className="ih-analysis-loader" aria-hidden="true" />
          <strong>Loading analysis workspace</strong>
          <p>Retrieving your dataset information.</p>
        </div>
      </main>
    );
  }

  if (error || !dataset) {
    return (
      <main className="ih-content ih-analysis-content">
        <Link className="ih-analysis-back-link" href="/analysis">
          {"\u2190"} All datasets
        </Link>

        <div className="ih-analysis-state ih-analysis-error" role="alert">
          <strong>Unable to open analysis workspace</strong>
          <p>{error || "Dataset information is unavailable."}</p>
          <Link className="ih-primary-button" href="/analysis">
            Return to datasets
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="ih-content ih-analysis-content ih-analysis-workspace">
      <Link className="ih-analysis-back-link" href="/analysis">
        {"\u2190"} All datasets
      </Link>

      <header className="ih-analysis-workspace-header">
        <div>
          <p className="ih-eyebrow">DATA ANALYSIS WORKSPACE</p>
          <h1>{dataset.name}</h1>
          <p className="ih-welcome-description">
            {dataset.description || dataset.file_name}
          </p>
        </div>

        <span className="ih-analysis-format-badge">
          {dataset.file_type}
        </span>
      </header>

      <nav
        className="ih-analysis-tabs"
        role="tablist"
        aria-label="Dataset analysis sections"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.id}
            id={`analysis-tab-${tab.id}`}
            className={`ih-analysis-tab${
              activeTab === tab.id ? " is-active" : ""
            }`}
            href={`/analysis/${encodeURIComponent(datasetId)}?tab=${tab.id}`}
            scroll={false}
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`analysis-panel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <section
        id={`analysis-panel-${activeTab}`}
        className="ih-analysis-tab-panel"
        role="tabpanel"
        aria-labelledby={`analysis-tab-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === "overview" && (
          <div className="ih-analysis-overview">
            <div className="ih-library-heading">
              <div>
                <h2>Dataset overview</h2>
                <p>
                  A summary of the dataset currently selected for analysis.
                </p>
              </div>
            </div>

            <div className="ih-analysis-overview-grid">
              <article className="ih-analysis-overview-card">
                <span>Total rows</span>
                <strong>{formatNumber(dataset.row_count)}</strong>
                <small>Records in this dataset</small>
              </article>

              <article className="ih-analysis-overview-card">
                <span>Total columns</span>
                <strong>{formatNumber(dataset.column_count)}</strong>
                <small>Variables in this dataset</small>
              </article>

              <article className="ih-analysis-overview-card">
                <span>File size</span>
                <strong>{formatBytes(dataset.file_size)}</strong>
                <small>Stored dataset size</small>
              </article>

              <article className="ih-analysis-overview-card">
                <span>File format</span>
                <strong>{dataset.file_type}</strong>
                <small>Uploaded file type</small>
              </article>
            </div>

            <section className="ih-analysis-overview-details">
              <h3>Dataset information</h3>

              <dl>
                <div>
                  <dt>File name</dt>
                  <dd>{dataset.file_name}</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd>{formatDate(dataset.created_at)}</dd>
                </div>
                <div>
                  <dt>Access</dt>
                  <dd>{dataset.is_owner ? "Owner" : "Shared with you"}</dd>
                </div>
              </dl>
            </section>
          </div>
        )}

        {activeTab === "explorer" && (
          <div className="ih-analysis-placeholder">
            <span className="ih-eyebrow">INTERACTIVE DATA EXPLORATION</span>
            <h2>Explore your data</h2>
            <p>
              Browse dataset records, inspect individual values, and
              interact with your data through filtering, sorting, and
              pagination.
            </p>
            <span className="ih-analysis-placeholder-status">
              Data Explorer is under development
            </span>
          </div>
        )}

        {activeTab === "profiling" && (
          <DatasetProfiling datasetId={datasetId} />
        )}

        {activeTab === "quality" && (
          <div className="ih-analysis-placeholder">
            <span className="ih-eyebrow">DATA QUALITY INTELLIGENCE</span>
            <h2>Assess dataset quality</h2>
            <p>
              Identify missing values, duplicate records, unusual values,
              and potential data-quality issues.
            </p>
            <span className="ih-analysis-placeholder-status">
              Data Quality assessment is under development
            </span>
          </div>
        )}
      </section>
    </main>
  );
}
