import { NextResponse } from "next/server";

import { createClient } from "@/app/lib/supabase/server";
import {
  DATASET_LIMITS,
  DatasetFileError,
} from "@/app/lib/services/dataset-file-processor";
import { generateDatasetVisualizations } from "@/app/lib/services/dataset-visualization-engine";
import {
  CustomVisualizationError,
  generateCustomDatasetVisualization,
  type CustomAggregation,
  type CustomChartConfig,
  type CustomChartType,
} from "@/app/lib/services/dataset-custom-visualization-engine";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MIME_TYPES = {
  CSV: "text/csv",
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

function errorResponse(
  status: number,
  code: string,
  message: string
) {
  return NextResponse.json(
    {
      success: false,
      error: { code, message },
    },
    { status }
  );
}

function isValidStoragePath(
  storagePath: string,
  ownerId: string,
  originalFileName: string
): boolean {
  const safeFileName = originalFileName
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 255);

  if (!safeFileName) {
    return false;
  }

  const segments = storagePath.split("/");

  if (segments.length !== 3) {
    return false;
  }

  const [ownerFolder, uploadFolder, storedFileName] = segments;

  return (
    ownerFolder === ownerId &&
    UUID_PATTERN.test(uploadFolder) &&
    storedFileName === safeFileName
  );
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ datasetId: string }> }
) {
  try {
    const { datasetId } = await context.params;

    if (!UUID_PATTERN.test(datasetId)) {
      return errorResponse(
        400,
        "INVALID_DATASET_ID",
        "The supplied dataset ID is invalid."
      );
    }

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse(
        401,
        "UNAUTHORIZED",
        "You must be signed in to visualize this dataset."
      );
    }

    // RLS determines whether the user owns or has been granted
    // access to this dataset. Do not add an owner-only user_id filter.
    const { data: dataset, error: datasetError } = await supabase
      .from("datasets")
      .select(
        "id, user_id, name, file_name, file_type, file_size, storage_path"
      )
      .eq("id", datasetId)
      .maybeSingle();

    if (datasetError) {
      console.error(
        "Dataset visualization metadata query failed:",
        datasetError
      );

      return errorResponse(
        500,
        "DATASET_LOOKUP_FAILED",
        "The dataset could not be retrieved."
      );
    }

    // Use the same response for missing and inaccessible datasets.
    if (!dataset) {
      return errorResponse(
        404,
        "DATASET_NOT_FOUND",
        "The requested dataset was not found."
      );
    }

    if (
      !UUID_PATTERN.test(dataset.user_id) ||
      typeof dataset.file_name !== "string" ||
      dataset.file_name.trim().length === 0 ||
      (dataset.file_type !== "CSV" && dataset.file_type !== "XLSX") ||
      typeof dataset.storage_path !== "string" ||
      !isValidStoragePath(
        dataset.storage_path,
        dataset.user_id,
        dataset.file_name
      )
    ) {
      console.error(
        "Dataset visualization rejected invalid stored metadata:",
        { datasetId }
      );

      return errorResponse(
        422,
        "INVALID_DATASET_METADATA",
        "The stored dataset metadata is invalid."
      );
    }

    const storedFileSize = Number(dataset.file_size);

    if (
      !Number.isSafeInteger(storedFileSize) ||
      storedFileSize <= 0 ||
      storedFileSize > DATASET_LIMITS.maxFileSize
    ) {
      return errorResponse(
        422,
        "INVALID_DATASET_SIZE",
        "The stored dataset file size is invalid."
      );
    }

    const { data: fileData, error: downloadError } = await supabase
      .storage
      .from("datasets")
      .download(dataset.storage_path);

    if (downloadError || !fileData) {
      console.error(
        "Dataset visualization download failed:",
        downloadError
      );

      return errorResponse(
        404,
        "DATASET_FILE_NOT_FOUND",
        "The dataset file could not be found."
      );
    }

    if (fileData.size === 0) {
      return errorResponse(
        422,
        "EMPTY_STORED_FILE",
        "The stored dataset file is empty."
      );
    }

    if (fileData.size > DATASET_LIMITS.maxFileSize) {
      return errorResponse(
        413,
        "FILE_TOO_LARGE",
        "The dataset file exceeds the allowed size."
      );
    }

    if (fileData.size !== storedFileSize) {
      return errorResponse(
        422,
        "DATASET_SIZE_MISMATCH",
        "The stored dataset file does not match its recorded size."
      );
    }

    const file = new File(
      [fileData],
      dataset.file_name,
      {
        type: MIME_TYPES[dataset.file_type as keyof typeof MIME_TYPES],
      }
    );

    const generated = await generateDatasetVisualizations(file);

    if (
      !Number.isSafeInteger(generated.rowCount) ||
      generated.rowCount < 1 ||
      !Number.isSafeInteger(generated.columnCount) ||
      generated.columnCount < 1 ||
      generated.profile.columns.length !== generated.columnCount ||
      !Array.isArray(generated.recommendations)
    ) {
      return errorResponse(
        422,
        "INVALID_VISUALIZATION_RESULT",
        "The generated visualization result is invalid."
      );
    }

    return NextResponse.json({
      success: true,
      visualization: {
        datasetId: dataset.id,
        name: dataset.name,
        fileName: dataset.file_name,
        fileType: dataset.file_type,
        rowCount: generated.rowCount,
        columnCount: generated.columnCount,
        columns: generated.profile.columns.map(({ name, dataType }) => ({
          name,
          dataType,
        })),
        recommendations: generated.recommendations,
      },
    });
  } catch (error) {
    if (error instanceof DatasetFileError) {
      return errorResponse(
        error.status,
        error.code,
        error.message
      );
    }

    console.error("Unexpected dataset visualization error:", error);

    return errorResponse(
      500,
      "VISUALIZATION_FAILED",
      "An unexpected error occurred while generating dataset visualizations."
    );
  }
}


export async function POST(
  request: Request,
  context: { params: Promise<{ datasetId: string }> }
) {
  try {
    const { datasetId } = await context.params;

    if (!UUID_PATTERN.test(datasetId)) {
      return errorResponse(
        400,
        "INVALID_DATASET_ID",
        "The supplied dataset ID is invalid."
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return errorResponse(
        400,
        "INVALID_REQUEST_BODY",
        "The request body must contain valid JSON."
      );
    }

    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body)
    ) {
      return errorResponse(
        400,
        "INVALID_CHART_CONFIGURATION",
        "The chart configuration must be a JSON object."
      );
    }

    const record = body as Record<string, unknown>;
    const allowedKeys = new Set([
      "chartType",
      "categoryColumn",
      "valueColumn",
      "xColumn",
      "yColumn",
      "aggregation",
    ]);

    if (Object.keys(record).some((key) => !allowedKeys.has(key))) {
      return errorResponse(
        400,
        "INVALID_CHART_CONFIGURATION",
        "The chart configuration contains unsupported fields."
      );
    }

    const chartTypes: CustomChartType[] = [
      "bar",
      "line",
      "area",
      "pie",
      "doughnut",
      "scatter",
      "histogram",
    ];

    if (
      typeof record.chartType !== "string" ||
      !chartTypes.includes(record.chartType as CustomChartType)
    ) {
      return errorResponse(
        400,
        "INVALID_CHART_CONFIGURATION",
        "The selected chart type is invalid."
      );
    }

    const aggregations: CustomAggregation[] = [
      "sum",
      "average",
      "count",
      "min",
      "max",
    ];

    if (
      record.aggregation !== undefined &&
      (
        typeof record.aggregation !== "string" ||
        !aggregations.includes(record.aggregation as CustomAggregation)
      )
    ) {
      return errorResponse(
        400,
        "INVALID_CHART_CONFIGURATION",
        "The selected aggregation is invalid."
      );
    }

    const columnKeys = [
      "categoryColumn",
      "valueColumn",
      "xColumn",
      "yColumn",
    ] as const;

    for (const key of columnKeys) {
      if (
        record[key] !== undefined &&
        (
          typeof record[key] !== "string" ||
          record[key].length > 1024
        )
      ) {
        return errorResponse(
          400,
          "INVALID_CHART_CONFIGURATION",
          "Column names must be strings no longer than 1024 characters."
        );
      }
    }

    const config: CustomChartConfig = {
      chartType: record.chartType as CustomChartType,
      ...(typeof record.categoryColumn === "string"
        ? { categoryColumn: record.categoryColumn }
        : {}),
      ...(typeof record.valueColumn === "string"
        ? { valueColumn: record.valueColumn }
        : {}),
      ...(typeof record.xColumn === "string"
        ? { xColumn: record.xColumn }
        : {}),
      ...(typeof record.yColumn === "string"
        ? { yColumn: record.yColumn }
        : {}),
      ...(typeof record.aggregation === "string"
        ? { aggregation: record.aggregation as CustomAggregation }
        : {}),
    };

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse(
        401,
        "UNAUTHORIZED",
        "You must be signed in to create a custom visualization."
      );
    }

    // RLS determines whether the user owns or has been granted
    // access to this dataset. Do not add an owner-only user_id filter.
    const { data: dataset, error: datasetError } = await supabase
      .from("datasets")
      .select(
        "id, user_id, name, file_name, file_type, file_size, storage_path"
      )
      .eq("id", datasetId)
      .maybeSingle();

    if (datasetError) {
      console.error(
        "Custom dataset visualization metadata query failed:",
        datasetError
      );

      return errorResponse(
        500,
        "DATASET_LOOKUP_FAILED",
        "The dataset could not be retrieved."
      );
    }

    // Use the same response for missing and inaccessible datasets.
    if (!dataset) {
      return errorResponse(
        404,
        "DATASET_NOT_FOUND",
        "The requested dataset was not found."
      );
    }

    if (
      !UUID_PATTERN.test(dataset.user_id) ||
      typeof dataset.file_name !== "string" ||
      dataset.file_name.trim().length === 0 ||
      (dataset.file_type !== "CSV" && dataset.file_type !== "XLSX") ||
      typeof dataset.storage_path !== "string" ||
      !isValidStoragePath(
        dataset.storage_path,
        dataset.user_id,
        dataset.file_name
      )
    ) {
      console.error(
        "Custom dataset visualization rejected invalid stored metadata:",
        { datasetId }
      );

      return errorResponse(
        422,
        "INVALID_DATASET_METADATA",
        "The stored dataset metadata is invalid."
      );
    }

    const storedFileSize = Number(dataset.file_size);

    if (
      !Number.isSafeInteger(storedFileSize) ||
      storedFileSize <= 0 ||
      storedFileSize > DATASET_LIMITS.maxFileSize
    ) {
      return errorResponse(
        422,
        "INVALID_DATASET_SIZE",
        "The stored dataset file size is invalid."
      );
    }

    const { data: fileData, error: downloadError } = await supabase
      .storage
      .from("datasets")
      .download(dataset.storage_path);

    if (downloadError || !fileData) {
      console.error(
        "Custom dataset visualization download failed:",
        downloadError
      );

      return errorResponse(
        404,
        "DATASET_FILE_NOT_FOUND",
        "The dataset file could not be found."
      );
    }

    if (fileData.size === 0) {
      return errorResponse(
        422,
        "EMPTY_STORED_FILE",
        "The stored dataset file is empty."
      );
    }

    if (fileData.size > DATASET_LIMITS.maxFileSize) {
      return errorResponse(
        413,
        "FILE_TOO_LARGE",
        "The dataset file exceeds the allowed size."
      );
    }

    if (fileData.size !== storedFileSize) {
      return errorResponse(
        422,
        "DATASET_SIZE_MISMATCH",
        "The stored dataset file does not match its recorded size."
      );
    }

    const file = new File(
      [fileData],
      dataset.file_name,
      {
        type: MIME_TYPES[dataset.file_type as keyof typeof MIME_TYPES],
      }
    );

    const generated = await generateCustomDatasetVisualization(
      file,
      config
    );

    if (
      generated.chartType !== config.chartType ||
      !Number.isSafeInteger(generated.rowCount) ||
      generated.rowCount < 0 ||
      !Number.isSafeInteger(generated.chartPoints) ||
      generated.chartPoints < 0 ||
      !Array.isArray(generated.points) ||
      generated.chartPoints !== generated.points.length ||
      !["exact", "sampled"].includes(generated.aggregationMethod)
    ) {
      return errorResponse(
        422,
        "INVALID_CUSTOM_VISUALIZATION_RESULT",
        "The generated custom visualization result is invalid."
      );
    }

    return NextResponse.json({
      success: true,
      customVisualization: generated,
    });
  } catch (error) {
    if (error instanceof DatasetFileError) {
      return errorResponse(
        error.status,
        error.code,
        error.message
      );
    }

    if (error instanceof CustomVisualizationError) {
      return errorResponse(
        400,
        "INVALID_CHART_CONFIGURATION",
        error.message
      );
    }

    console.error(
      "Unexpected custom dataset visualization error:",
      error
    );

    return errorResponse(
      500,
      "CUSTOM_VISUALIZATION_FAILED",
      "An unexpected error occurred while generating the custom visualization."
    );
  }
}