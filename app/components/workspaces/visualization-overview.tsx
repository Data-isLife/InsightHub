"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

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
  success: boolean;
  datasets?: Dataset[];
  error?: {
    message?: string;
  };
};

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 Bytes";

  const units = ["Bytes", "KB", "MB", "GB"];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );

  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatNumber(value: number | null): string {
  return value === null ? "Not available" : value.toLocaleString();
}

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export default function VisualizationOverview() {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadDatasets() {
      try {
        setLoading(true);
        setError("");

        const response = await fetch("/api/datasets", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        const result = (await response.json()) as DatasetListResponse;

        if (!response.ok || !result.success) {
          throw new Error(
            result.error?.message ?? "Unable to load datasets."
          );
        }

        setDatasets(result.datasets ?? []);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred while loading datasets."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadDatasets();

    return () => controller.abort();
  }, []);

  const filteredDatasets = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return datasets;

    return datasets.filter((dataset) =>
      [
        dataset.name,
        dataset.file_name,
        dataset.file_type,
        dataset.description ?? "",
      ].some((value) => value.toLowerCase().includes(query))
    );
  }, [datasets, search]);

  return (
    <div className="ih-content ih-analysis-content">
      <section className="ih-welcome ih-analysis-welcome">
        <div>
          <p className="ih-eyebrow">VISUALIZATION WORKSPACE</p>
          <h1>Visualizations</h1>
          <p className="ih-welcome-description">
            Choose a dataset to inspect its structure, understand its
            variables, and explore its statistical profile.
          </p>
        </div>
      </section>

      <section className="ih-library-section ih-analysis-library">
        <div className="ih-library-heading">
          <div>
            <h2>Choose a dataset</h2>
            <p>
              Choose a dataset available to your account to start creating visualizations.
            </p>
          </div>

          <span className="ih-analysis-dataset-count">
            {loading ? "Loading…" : `${datasets.length} datasets`}
          </span>
        </div>

        <div className="ih-visualization-search">
          <div className="ih-visualization-search-heading">
            <div>
              <h3>Search your datasets</h3>
              <p>Find a dataset by its name, filename, file type, or description.</p>
            </div>
            {search.trim() && (
              <button
                type="button"
                className="ih-visualization-search-clear"
                onClick={() => setSearch("")}
              >
                Clear search
              </button>
            )}
          </div>

          <div className="ih-visualization-search-field">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-4-4" />
            </svg>
            <input
              id="visualization-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by dataset name, filename, or type..."
              aria-label="Search your datasets"
            />
          </div>

          {!loading && !error && datasets.length > 0 && (
            <p className="ih-visualization-search-count" aria-live="polite">
              {search.trim()
                ? `${filteredDatasets.length} of ${datasets.length} datasets match your search`
                : `${datasets.length} datasets available`}
            </p>
          )}
        </div>

        {loading && (
          <div className="ih-analysis-state" role="status">
            <span className="ih-analysis-loader" aria-hidden="true" />
            <strong>Loading your datasets</strong>
            <p>Retrieving datasets available to your account.</p>
          </div>
        )}

        {!loading && error && (
          <div className="ih-analysis-state ih-analysis-error" role="alert">
            <strong>Unable to load datasets</strong>
            <p>{error}</p>
            <button
              type="button"
              className="ih-secondary-button"
              onClick={() => window.location.reload()}
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && datasets.length === 0 && (
          <div className="ih-analysis-state">
            <span className="ih-analysis-empty-icon" aria-hidden="true">
              {"\u25A4"}
            </span>
            <strong>No datasets available yet</strong>
            <p>
              Upload a CSV or Excel dataset in Data Management before
              starting an analysis.
            </p>
            <Link className="ih-primary-button" href="/#datasets">
              Go to Data Management
            </Link>
          </div>
        )}

        {!loading && !error && datasets.length > 0 &&
          filteredDatasets.length === 0 && (
            <div className="ih-analysis-state">
              <strong>No matching datasets</strong>
              <p>Try a different search term.</p>
              <button
                type="button"
                className="ih-secondary-button"
                onClick={() => setSearch("")}
              >
                Clear search
              </button>
            </div>
          )}

        {!loading && !error && filteredDatasets.length > 0 && (
          <div className="ih-analysis-dataset-grid">
            {filteredDatasets.map((dataset) => (
              <article className="ih-analysis-dataset-card" key={dataset.id}>
                <div className="ih-analysis-card-top">
                  <span className="ih-analysis-file-icon" aria-hidden="true">
                    {dataset.file_type === "CSV" ? "CSV" : "XLSX"}
                  </span>
                  <span className="ih-analysis-file-type">
                    {dataset.file_type}
                  </span>
                </div>

                <h3 title={dataset.name}>{dataset.name}</h3>
                <p className="ih-analysis-filename" title={dataset.file_name}>
                  {dataset.file_name}
                </p>

                {dataset.description && (
                  <p className="ih-analysis-description">
                    {dataset.description}
                  </p>
                )}

                <div className="ih-analysis-card-stats">
                  <div>
                    <span>Rows</span>
                    <strong>{formatNumber(dataset.row_count)}</strong>
                  </div>
                  <div>
                    <span>Columns</span>
                    <strong>{formatNumber(dataset.column_count)}</strong>
                  </div>
                  <div>
                    <span>File size</span>
                    <strong>{formatBytes(dataset.file_size)}</strong>
                  </div>
                </div>

                <div className="ih-analysis-card-footer">
                  <span>
                    {dataset.is_owner ? "Owned by you" : "Shared with you"}
                    {" · "}
                    {formatDate(dataset.created_at)}
                  </span>
                  <Link
                    className="ih-analysis-open-link"
                    href={`/visualizations/${encodeURIComponent(dataset.id)}`}
                    aria-label={`Visualize ${dataset.name}`}
                  >
                    Open Visualizations <span aria-hidden="true">{"\u2192"}</span>
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
