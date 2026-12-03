
"use client";

import { useEffect, useState } from "react";

type ExplorerRow = {
  rowNumber: number;
  values: Record<string, string | number | boolean | null>;
};

type ExplorationResult = {
  fileName: string;
  fileType: "CSV" | "XLSX";
  worksheetName?: string;
  columns: string[];
  rows: ExplorerRow[];
  page: number;
  pageSize: number;
  totalRows: number;
  totalPages: number;
  search: string;
  filterColumn: string | null;
  filterValue: string;
  sortBy: string | null;
  sortDirection: "asc" | "desc";
};

type ExplorerResponse = {
  success?: boolean;
  dataset?: {
    id: string;
    name: string;
    fileName: string;
    fileType: "CSV" | "XLSX";
  };
  exploration?: ExplorationResult;
  error?: string;
};

type DatasetExplorerProps = {
  datasetId: string;
};

function formatCellValue(
  value: string | number | boolean | null | undefined
): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  return String(value);
}

function formatNumber(value: number): string {
  return value.toLocaleString();
}

export default function DatasetExplorer({
  datasetId,
}: DatasetExplorerProps) {
  const [result, setResult] = useState<ExplorationResult | null>(null);

  const [search, setSearch] = useState("");
  const [filterColumn, setFilterColumn] = useState("");
  const [filterValue, setFilterValue] = useState("");

  const [sortBy, setSortBy] = useState("");
  const [sortDirection, setSortDirection] =
    useState<"asc" | "desc">("asc");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    const timeout = window.setTimeout(async () => {
      try {
        setLoading(true);
        setError("");

        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          sortDirection,
        });

        if (search.trim()) {
          params.set("search", search.trim());
        }

        if (filterColumn) {
          params.set("filterColumn", filterColumn);
        }

        if (filterValue.trim()) {
          params.set("filterValue", filterValue.trim());
        }

        if (sortBy) {
          params.set("sortBy", sortBy);
        }

        const response = await fetch(
          `/api/datasets/${encodeURIComponent(datasetId)}/explore?${params.toString()}`,
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const body = (await response.json()) as ExplorerResponse;

        if (!response.ok || !body.success || !body.exploration) {
          throw new Error(
            body.error || "Unable to explore this dataset."
          );
        }

        setResult(body.exploration);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred while exploring this dataset."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [
    datasetId,
    page,
    pageSize,
    search,
    filterColumn,
    filterValue,
    sortBy,
    sortDirection,
    reloadKey,
  ]);

  function handleSort(column: string) {
    if (sortBy === column) {
      setSortDirection((current) =>
        current === "asc" ? "desc" : "asc"
      );
    } else {
      setSortBy(column);
      setSortDirection("asc");
    }

    setPage(1);
  }

  function clearFilters() {
    setSearch("");
    setFilterColumn("");
    setFilterValue("");
    setSortBy("");
    setSortDirection("asc");
    setPage(1);
  }

  const totalRows = result?.totalRows ?? 0;
  const totalPages = result?.totalPages ?? 0;
  const startRow =
    totalRows === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(page * pageSize, totalRows);

  const hasActiveFilters =
    search.trim().length > 0 ||
    (filterColumn.length > 0 && filterValue.trim().length > 0);

  return (
    <div className="ih-explorer">
      <header className="ih-explorer-heading">
        <div>
          <span className="ih-eyebrow">
            INTERACTIVE DATA EXPLORATION
          </span>
          <h2>Explore your records</h2>
          <p>
            Search, filter, sort and inspect individual records
            without modifying your original dataset.
          </p>
        </div>

        {result && (
          <div className="ih-explorer-record-badge">
            <strong>{formatNumber(totalRows)}</strong>
            <span>records</span>
          </div>
        )}
      </header>

      <section
        className="ih-explorer-toolbar"
        aria-label="Dataset exploration controls"
      >
        <div className="ih-explorer-search">
          <label htmlFor="ih-explorer-search">
            Search all columns
          </label>

          <div className="ih-explorer-search-field">
            <span aria-hidden="true">⌕</span>
            <input
              id="ih-explorer-search"
              type="search"
              value={search}
              maxLength={200}
              placeholder="Search records..."
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        <div className="ih-explorer-filter">
          <label htmlFor="ih-explorer-filter-column">
            Filter column
          </label>

          <select
            id="ih-explorer-filter-column"
            value={filterColumn}
            onChange={(event) => {
              setFilterColumn(event.target.value);
              setPage(1);
            }}
            disabled={!result?.columns.length}
          >
            <option value="">Choose a column</option>

            {result?.columns.map((column) => (
              <option key={column} value={column}>
                {column}
              </option>
            ))}
          </select>
        </div>

        <div className="ih-explorer-filter">
          <label htmlFor="ih-explorer-filter-value">
            Filter value
          </label>

          <input
            id="ih-explorer-filter-value"
            type="search"
            value={filterValue}
            maxLength={200}
            placeholder="Enter a value..."
            onChange={(event) => {
              setFilterValue(event.target.value);
              setPage(1);
            }}
            disabled={!filterColumn}
          />
        </div>

        <button
          type="button"
          className="ih-explorer-clear-button"
          onClick={clearFilters}
          disabled={!search && !filterColumn && !filterValue && !sortBy}
        >
          Clear
        </button>
      </section>

      {result?.worksheetName && (
        <p className="ih-explorer-worksheet">
          Worksheet: <strong>{result.worksheetName}</strong>
        </p>
      )}

      {error && (
        <div className="ih-explorer-state ih-explorer-error" role="alert">
          <strong>Unable to load records</strong>
          <p>{error}</p>
          <button
            type="button"
            onClick={() => 
                setReloadKey((current) => current + 1)}                      
          >
            Retry
          </button>
        </div>
      )}

      {!error && loading && !result && (
        <div className="ih-explorer-state" role="status">
          <span className="ih-analysis-loader" aria-hidden="true" />
          <strong>Loading dataset records</strong>
          <p>Preparing your interactive data table.</p>
        </div>
      )}

      {!error && result && (
        <>
          <div className="ih-explorer-table-card">
            <div className="ih-explorer-table-heading">
              <div>
                <h3>Dataset records</h3>
                <p>
                  {loading
                    ? "Updating records..."
                    : `${formatNumber(totalRows)} matching records`}
                </p>
              </div>

              <label className="ih-explorer-page-size">
                Rows per page
                <select
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setPage(1);
                  }}
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>

            {result.rows.length > 0 ? (
              <div className="ih-explorer-table-scroll">
                <table className="ih-explorer-table">
                  <thead>
                    <tr>
                      <th scope="col" className="ih-explorer-row-number">
                        #
                      </th>

                      {result.columns.map((column) => {
                        const activeSort = sortBy === column;

                        return (
                          <th
                            key={column}
                            scope="col"
                            aria-sort={
                              activeSort
                                ? sortDirection === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                          >
                            <button
                              type="button"
                              className="ih-explorer-sort-button"
                              onClick={() => handleSort(column)}
                              title={`Sort by ${column}`}
                            >
                              <span>{column}</span>
                              <span
                                className={`ih-explorer-sort-indicator${
                                  activeSort ? " is-active" : ""
                                }`}
                                aria-hidden="true"
                              >
                                {activeSort
                                  ? sortDirection === "asc"
                                    ? "↑"
                                    : "↓"
                                  : "↕"}
                              </span>
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>

                  <tbody>
                    {result.rows.map((row) => (
                      <tr key={row.rowNumber}>
                        <td className="ih-explorer-row-number">
                          {formatNumber(row.rowNumber)}
                        </td>

                        {result.columns.map((column) => {
                          const value = row.values[column];

                          return (
                            <td
                              key={column}
                              title={formatCellValue(value)}
                            >
                              {formatCellValue(value)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="ih-explorer-empty">
                <span aria-hidden="true">⌕</span>
                <strong>No matching records</strong>
                <p>
                  {hasActiveFilters
                    ? "Try changing your search or filter conditions."
                    : "This dataset does not contain any records to display."}
                </p>

                {hasActiveFilters && (
                  <button type="button" onClick={clearFilters}>
                    Clear search and filters
                  </button>
                )}
              </div>
            )}

            <footer className="ih-explorer-pagination">
              <span>
                {totalRows > 0
                  ? `Showing ${formatNumber(startRow)}–${formatNumber(endRow)} of ${formatNumber(totalRows)}`
                  : "No records to display"}
              </span>

              <div className="ih-explorer-pagination-actions">
                <button
                  type="button"
                  onClick={() => setPage((current) => current - 1)}
                  disabled={page <= 1 || loading}
                  aria-label="Previous page"
                >
                  Previous
                </button>

                <span>
                  Page {totalPages === 0 ? 0 : page} of {totalPages}
                </span>

                <button
                  type="button"
                  onClick={() => setPage((current) => current + 1)}
                  disabled={
                    page >= totalPages ||
                    totalPages === 0 ||
                    loading
                  }
                  aria-label="Next page"
                >
                  Next
                </button>
              </div>
            </footer>
          </div>

          <p className="ih-explorer-footnote">
            Your original dataset remains unchanged. All exploration
            operations are read-only.
          </p>
        </>
      )}
    </div>
  );
}
