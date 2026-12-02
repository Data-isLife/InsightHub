import { NextResponse } from "next/server";

import { createClient } from "@/app/lib/supabase/server";

import {
  DATASET_LIMITS,
  DatasetFileError,
} from "@/app/lib/services/dataset-file-processor";

import { profileDatasetFileWithDuplicates } from "@/app/lib/services/dataset-profile-file-reader";

import { assessDatasetQuality } from "@/app/lib/services/dataset-quality-assessor";

type RouteContext = {
  params: Promise<{
    datasetId: string;
  }>;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MIME_TYPES = {
  CSV: "text/csv",
  XLSX:
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

function errorResponse(
  status: number,
  code: string,
  message: string,
) {
  return NextResponse.json(
    {
      success: false,
      error: { code, message },
    },
    { status },
  );
}

function isValidStoragePath(
  storagePath: string,
  ownerId: string,
  originalFileName: string,
): boolean {
  const safeFileName = originalFileName
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 255);

  const segments = storagePath.split("/");

  return (
    segments.length === 3 &&
    segments[0] === ownerId &&
    UUID_PATTERN.test(segments[1]) &&
    segments[2] === safeFileName
  );
}

export async function GET(
  _request: Request,
  { params }: RouteContext,
) {
  try {
    const { datasetId } = await params;

    if (!UUID_PATTERN.test(datasetId)) {
      return errorResponse(
        400,
        "INVALID_DATASET_ID",
        "The dataset ID is invalid.",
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
        "You must be signed in to assess dataset quality.",
      );
    }

    const { data: dataset, error: lookupError } = await supabase
      .from("datasets")
      .select(
        "id, user_id, name, file_name, file_type, file_size, storage_path",
      )
      .eq("id", datasetId)
      .maybeSingle();

    if (lookupError) {
      console.error("Dataset quality lookup failed:", {
        datasetId,
      });

      return errorResponse(
        500,
        "DATASET_LOOKUP_FAILED",
        "The dataset could not be retrieved.",
      );
    }

    if (!dataset) {
      return errorResponse(
        404,
        "DATASET_NOT_FOUND",
        "The requested dataset was not found.",
      );
    }

    const fileType: "CSV" | "XLSX" | null =
      dataset.file_type === "CSV" || dataset.file_type === "XLSX"
        ? dataset.file_type
        : null;

    if (
      typeof dataset.user_id !== "string" ||
      !UUID_PATTERN.test(dataset.user_id) ||
      typeof dataset.file_name !== "string" ||
      dataset.file_name.trim().length === 0 ||
      !fileType ||
      typeof dataset.storage_path !== "string" ||
      !isValidStoragePath(
        dataset.storage_path,
        dataset.user_id,
        dataset.file_name,
      )
    ) {
      console.error("Dataset quality rejected invalid stored metadata:", {
        datasetId,
      });

      return errorResponse(
        422,
        "INVALID_DATASET_METADATA",
        "The dataset metadata is invalid.",
      );
    }

    if (
      !Number.isSafeInteger(dataset.file_size) ||
      dataset.file_size <= 0 ||
      dataset.file_size > DATASET_LIMITS.maxFileSize
    ) {
      return errorResponse(
        422,
        "INVALID_DATASET_SIZE",
        "The stored dataset size is invalid.",
      );
    }

    const { data: fileData, error: downloadError } = await supabase.storage
      .from("datasets")
      .download(dataset.storage_path);

    if (downloadError || !fileData) {
      console.error("Dataset quality download failed:", {
        datasetId,
        message: downloadError?.message,
      });

      return errorResponse(
        404,
        "DATASET_FILE_NOT_FOUND",
        "The dataset file could not be found.",
      );
    }

    if (fileData.size === 0) {
      return errorResponse(
        422,
        "EMPTY_STORED_FILE",
        "The stored dataset file is empty.",
      );
    }

    if (fileData.size > DATASET_LIMITS.maxFileSize) {
      return errorResponse(
        413,
        "FILE_TOO_LARGE",
        "The dataset exceeds the maximum allowed file size.",
      );
    }

    if (fileData.size !== dataset.file_size) {
      return errorResponse(
        422,
        "DATASET_SIZE_MISMATCH",
        "The stored file size does not match the dataset metadata.",
      );
    }

    const file = new File(
      [fileData],
      dataset.file_name,
      { type: MIME_TYPES[fileType] },
    );

    const processed = await profileDatasetFileWithDuplicates(file);

    if (processed.fileType !== fileType) {
      return errorResponse(
        422,
        "DATASET_TYPE_MISMATCH",
        "The stored file type does not match the dataset metadata.",
      );
    }

    const { profile, duplicateDetection } = processed;

    if (
      !Number.isSafeInteger(profile.rowCount) ||
      profile.rowCount < 1 ||
      !Number.isSafeInteger(profile.columnCount) ||
      profile.columnCount < 1 ||
      profile.columns.length !== profile.columnCount
    ) {
      return errorResponse(
        422,
        "INVALID_PROFILE_RESULT",
        "The dataset could not be profiled reliably.",
      );
    }

    let assessment;

    try {
      assessment = assessDatasetQuality(
        profile,
        duplicateDetection,
      );
    } catch (error) {
      console.error("Dataset quality assessment rejected invalid results:", {
        datasetId,
        message:
          error instanceof Error ? error.message : "Unknown assessment error",
      });

      return errorResponse(
        422,
        "INVALID_QUALITY_RESULT",
        "The dataset quality assessment could not be completed reliably.",
      );
    }

    return NextResponse.json({
      success: true,
      quality: {
        dataset: {
          datasetId: dataset.id,
          name: dataset.name,
          fileName: processed.fileName,
          fileType: processed.fileType,
          rowCount: profile.rowCount,
          columnCount: profile.columnCount,
          ...(processed.worksheetName
            ? { worksheetName: processed.worksheetName }
            : {}),
        },
        ...assessment,
      },
    });
  } catch (error) {
    if (error instanceof DatasetFileError) {
      return errorResponse(
        error.status,
        error.code,
        error.message,
      );
    }

    console.error("Dataset quality assessment failed:", error);

    return errorResponse(
      500,
      "QUALITY_ASSESSMENT_FAILED",
      "The dataset quality assessment could not be completed.",
    );
  }
}