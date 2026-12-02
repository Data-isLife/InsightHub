"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Dataset = {
  id: string;
  name: string;
  file_name: string;
  file_type: "CSV" | "XLSX";
  file_size: number;
  row_count: number | null;
  column_count: number | null;
  created_at: string;
};

type DatasetResponse = {
  success: boolean;
  datasets?: Dataset[];
  message?: string;
  error?: {
    message?: string;
  };
};

function formatBytes(bytes: number): string {
  if (!bytes) return "0 Bytes";

  const units = ["Bytes", "KB", "MB", "GB"];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );

  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}


export default function Dashboard() {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  async function loadDashboardData() {
    setLoading(true);
    setLoadError("");

    try {
      const response = await fetch("/api/datasets", {
        method: "GET",
        cache: "no-store",
      });

      const result = (await response.json()) as DatasetResponse;

      if (!response.ok || !result.success) {
        throw new Error(
          result.message ||
          result.error?.message ||
          "Unable to load workspace information."
        );
      }

      setDatasets(result.datasets ?? []);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "Unable to load workspace information."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function loadInitialDashboardData() {
      try {
        const response = await fetch("/api/datasets", {
          method: "GET",
          cache: "no-store",
        });

        const result = (await response.json()) as DatasetResponse;

        if (!response.ok || !result.success) {
          throw new Error(
            result.message ||
            result.error?.message ||
            "Unable to load workspace information."
          );
        }

        if (active) {
          setDatasets(result.datasets ?? []);
        }
      } catch (error) {
        if (active) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Unable to load workspace information."
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadInitialDashboardData();

    return () => {
      active = false;
    };
  }, []);

  const totalStorage = datasets.reduce(
    (total, dataset) => total + Number(dataset.file_size || 0),
    0
  );

  const csvCount = datasets.filter(
    (dataset) => dataset.file_type === "CSV"
  ).length;

  const xlsxCount = datasets.length - csvCount;



  return (
    <div className="ih-content" id="overview">
      <section className="ih-welcome">
        <div>
          <p className="ih-eyebrow">INSIGHTHUB OVERVIEW</p>
          <h1>Your data workspace.</h1>
          <p className="ih-welcome-description">
            Your central starting point for data management, analysis and future analytical tools.
          </p>
        </div>


      </section>

      {loadError && (
        <div className="ih-empty-state" role="alert">
          <strong>Workspace information unavailable</strong>
          <p>{loadError}</p>
          <button
            type="button"
            className="ih-secondary-button"
            onClick={() => void loadDashboardData()}
          >
            Try again
          </button>
        </div>
      )}

      <section className="ih-stat-grid" aria-label="Workspace statistics">
        <article className="ih-stat-card">
          <div className="ih-stat-heading">
            <span>Total datasets</span>
          </div>
          <strong>
            {loading ? "—" : datasets.length.toLocaleString()}
          </strong>
          <small>Accessible datasets</small>
        </article>

        <article className="ih-stat-card">
          <div className="ih-stat-heading">
            <span>Storage used</span>
          </div>
          <strong>{loading ? "—" : formatBytes(totalStorage)}</strong>
          <small>Combined file sizes</small>
        </article>

        <article className="ih-stat-card">
          <div className="ih-stat-heading">
            <span>CSV datasets</span>
          </div>
          <strong>{loading ? "—" : csvCount.toLocaleString()}</strong>
          <small>CSV files</small>
        </article>

        <article className="ih-stat-card">
          <div className="ih-stat-heading">
            <span>Excel datasets</span>
          </div>
          <strong>{loading ? "—" : xlsxCount.toLocaleString()}</strong>
          <small>XLSX files</small>
        </article>
      </section>



      <section className="ih-library-section">
        <div className="ih-library-heading">
          <div>
            <h2>Workspaces</h2>
            <p>Move directly into the work you want to do.</p>
          </div>
        </div>

        <div className="ih-stat-grid">
          <article className="ih-stat-card">
            <h3>Data Management</h3>
            <p>Upload, organize, preview and manage your datasets.</p>
            <Link className="ih-secondary-button" href="/datasets">
              Open workspace
            </Link>
          </article>

          <article className="ih-stat-card">
            <h3>Data Analysis</h3>
            <p>Profile datasets and inspect their statistical properties.</p>
            <Link className="ih-secondary-button" href="/analysis">
              Open workspace
            </Link>
          </article>
        </div>
      </section>

    </div>
  );
}