import { NextResponse } from "next/server";

import { createClient } from "@/app/lib/supabase/server";
import {
  DATASET_LIMITS,
  DatasetFileError,
} from "@/app/lib/services/dataset-file-processor";
import { profileDatasetFile } from "@/app/lib/services/dataset-profile-file-reader";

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
        "You must be signed in to profile this dataset."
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
      console.error("Dataset profile metadata query failed:", datasetError);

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
      console.error("Dataset profile rejected invalid stored metadata:", {
        datasetId,
      });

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
      console.error("Dataset profile download failed:", downloadError);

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

    const profiled = await profileDatasetFile(file);

    if (profiled.fileType !== dataset.file_type) {
      return errorResponse(
        422,
        "DATASET_TYPE_MISMATCH",
        "The stored file does not match its recorded file type."
      );
    }

    const { profile } = profiled;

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
        "The dataset profiling result is invalid."
      );
    }

    return NextResponse.json({
      success: true,
      profile: {
        datasetId: dataset.id,
        name: dataset.name,
        fileName: profiled.fileName,
        fileType: profiled.fileType,
        rowCount: profile.rowCount,
        columnCount: profile.columnCount,
        columns: profile.columns,
        ...(profiled.worksheetName
          ? { worksheetName: profiled.worksheetName }
          : {}),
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

    console.error("Unexpected dataset profile error:", error);

    return errorResponse(
      500,
      "PROFILE_FAILED",
      "An unexpected error occurred while profiling the dataset."
    );
  }
}