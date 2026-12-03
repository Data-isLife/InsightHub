
import { NextRequest, NextResponse } from "next/server";

import {
  DatasetExplorerError,
  exploreDatasetFile,
} from "@/app/lib/services/dataset-explorer-reader";
import {
  DATASET_LIMITS,
  DatasetFileError,
} from "@/app/lib/services/dataset-file-processor";
import { createClient } from "@/app/lib/supabase/server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MIME_TYPES = {
  CSV: "text/csv",
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

type RouteContext = {
  params: Promise<{ datasetId: string }>;
};

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    { status },
  );
}

function isValidStoragePath(
  path: string,
  userId: string,
  fileName: string,
) {
  const segments = path.split("/");

  if (segments.length !== 3) return false;
  if (segments[0] !== userId) return false;
  if (!UUID_REGEX.test(segments[1])) return false;

  const storedFileName = segments[2];

  return (
    storedFileName === fileName &&
    storedFileName.length > 0 &&
    storedFileName.length <= 255 &&
    !storedFileName.includes("..") &&
    !/[<>:"|?*\\]/.test(storedFileName)
  );
}

function parsePositiveInteger(
  value: string | null,
  fallback: number,
) {
  if (value === null || value.trim() === "") return fallback;

  if (!/^\d+$/.test(value)) return Number.NaN;

  return Number(value);
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const { datasetId } = await context.params;

    if (!UUID_REGEX.test(datasetId)) {
      return errorResponse("Invalid dataset ID.", 400);
    }

    const searchParams = request.nextUrl.searchParams;

    const page = parsePositiveInteger(
      searchParams.get("page"),
      1,
    );

    const pageSize = parsePositiveInteger(
      searchParams.get("pageSize"),
      25,
    );

    if (!Number.isSafeInteger(page) || page < 1) {
      return errorResponse("Invalid page number.", 400);
    }

    if (
      !Number.isSafeInteger(pageSize) ||
      ![25, 50, 100].includes(pageSize)
    ) {
      return errorResponse(
        "Page size must be 25, 50, or 100.",
        400,
      );
    }

    const sortDirectionValue =
      searchParams.get("sortDirection") ?? "asc";

    if (
      sortDirectionValue !== "asc" &&
      sortDirectionValue !== "desc"
    ) {
      return errorResponse(
        "Sort direction must be asc or desc.",
        400,
      );
    }

    const options = {
      page,
      pageSize,
      search: searchParams.get("search") ?? undefined,
      filterColumn:
        searchParams.get("filterColumn") ?? undefined,
      filterValue:
        searchParams.get("filterValue") ?? undefined,
      sortBy: searchParams.get("sortBy") ?? undefined,
      sortDirection: sortDirectionValue,
    } as const;

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse("Unauthorized.", 401);
    }

    const { data: dataset, error: datasetError } =
      await supabase
        .from("datasets")
        .select(
          "id, user_id, name, file_name, file_type, file_size, storage_path",
        )
        .eq("id", datasetId)
        .maybeSingle();

    if (datasetError) {
      console.error(
        "Dataset Explorer lookup failed:",
        datasetError,
      );

      return errorResponse(
        "Unable to retrieve this dataset.",
        500,
      );
    }

    if (!dataset) {
      return errorResponse(
        "Dataset not found or access denied.",
        404,
      );
    }

    if (
      !dataset.user_id ||
      !dataset.file_name ||
      !dataset.storage_path ||
      !["CSV", "XLSX"].includes(dataset.file_type)
    ) {
      return errorResponse(
        "Dataset metadata is invalid.",
        400,
      );
    }

    if (
      !Number.isSafeInteger(dataset.file_size) ||
      dataset.file_size <= 0 ||
      dataset.file_size > DATASET_LIMITS.maxFileSize
    ) {
      return errorResponse(
        "Dataset file size is invalid or exceeds the upload limit.",
        400,
      );
    }

    if (
      !isValidStoragePath(
        dataset.storage_path,
        dataset.user_id,
        dataset.file_name,
      )
    ) {
      return errorResponse(
        "Dataset storage path is invalid.",
        400,
      );
    }

    const { data: fileData, error: downloadError } =
      await supabase.storage
        .from("datasets")
        .download(dataset.storage_path);

    if (downloadError || !fileData) {
      console.error(
        "Dataset Explorer download failed:",
        downloadError,
      );

      return errorResponse(
        "Unable to download the dataset file.",
        500,
      );
    }

    if (
      fileData.size === 0 ||
      fileData.size > DATASET_LIMITS.maxFileSize ||
      fileData.size !== dataset.file_size
    ) {
      return errorResponse(
        "Dataset file size does not match its stored metadata.",
        400,
      );
    }

    const fileType = dataset.file_type as "CSV" | "XLSX";

    const file = new File(
      [fileData],
      dataset.file_name,
      {
        type: MIME_TYPES[fileType],
      },
    );

    const exploration = await exploreDatasetFile(
      file,
      options,
    );

    return NextResponse.json({
      success: true,
      dataset: {
        id: dataset.id,
        name: dataset.name,
        fileName: dataset.file_name,
        fileType,
      },
      exploration,
    });
  } catch (error) {
    if (error instanceof DatasetExplorerError) {
      return errorResponse(error.message, error.status);
    }

    if (error instanceof DatasetFileError) {
      return errorResponse(error.message, error.status);
    }

    console.error("Dataset Explorer API error:", error);

    return errorResponse(
      "An unexpected error occurred while exploring this dataset.",
      500,
    );
  }
}
