import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  createClientMock,
  profileDatasetFileWithDuplicatesMock,
  assessDatasetQualityMock,
} = vi.hoisted(() => ({
  createClientMock: vi.fn(),
  profileDatasetFileWithDuplicatesMock: vi.fn(),
  assessDatasetQualityMock: vi.fn(),
}));

vi.mock("@/app/lib/supabase/server", () => ({
  createClient: createClientMock,
}));

vi.mock("@/app/lib/services/dataset-file-processor", () => ({
  DATASET_LIMITS: {
    maxFileSize: 50 * 1024 * 1024,
  },
  DatasetFileError: class DatasetFileError extends Error {
    code: string;
    status: number;

    constructor(code: string, message: string, status = 400) {
      super(message);
      this.name = "DatasetFileError";
      this.code = code;
      this.status = status;
    }
  },
}));

vi.mock("@/app/lib/services/dataset-profile-file-reader", () => ({
  profileDatasetFileWithDuplicates: profileDatasetFileWithDuplicatesMock,
}));

vi.mock("@/app/lib/services/dataset-quality-assessor", () => ({
  assessDatasetQuality: assessDatasetQualityMock,
}));

import { GET } from "@/app/api/datasets/[datasetId]/quality/route";

const DATASET_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const SHARED_USER_ID = "33333333-3333-4333-8333-333333333333";
const UPLOAD_ID = "44444444-4444-4444-8444-444444444444";

const dataset = {
  id: DATASET_ID,
  user_id: OWNER_ID,
  name: "Customer Records",
  file_name: "customers.csv",
  file_type: "CSV",
  file_size: 10,
  storage_path: `${OWNER_ID}/${UPLOAD_ID}/customers.csv`,
};

const profileResult = {
  rowCount: 42,
  columnCount: 2,
  columns: [
    {
      name: "Name",
      dataType: "text",
      totalCount: 42,
      nonMissingCount: 42,
      missingCount: 0,
      missingPercentage: 0,
      uniqueCount: 38,
      uniqueCountMethod: "exact",
      numeric: null,
      topValues: [],
      frequenciesMethod: "exact",
    },
    {
      name: "Age",
      dataType: "number",
      totalCount: 42,
      nonMissingCount: 40,
      missingCount: 2,
      missingPercentage: 4.7619,
      uniqueCount: 30,
      uniqueCountMethod: "exact",
      numeric: {
        count: 40,
        mean: 29.5,
        median: 28,
        medianMethod: "exact",
        populationStandardDeviation: 8.2,
        min: 18,
        max: 60,
      },
      topValues: [],
      frequenciesMethod: "exact",
    },
  ],
};

const duplicateDetectionResult = {
  rowCount: 42,
  duplicateRows: 3,
  duplicateGroups: 2,
  trackedFingerprints: 39,
  untrackedRows: 0,
  detectionComplete: true,
};

const processedFileResult = {
  fileName: "customers.csv",
  fileType: "CSV" as const,
  profile: profileResult,
  duplicateDetection: duplicateDetectionResult,
};

const qualityAssessmentResult = {
  completeness: {
    totalCells: 84,
    nonMissingCells: 82,
    missingCells: 2,
    completenessPercentage: 97.619,
    missingPercentage: 2.381,
    columnsWithMissingValues: 1,
    columns: [
      {
        name: "Name",
        missingCount: 0,
        missingPercentage: 0,
      },
      {
        name: "Age",
        missingCount: 2,
        missingPercentage: 4.7619,
      },
    ],
  },
  duplicates: duplicateDetectionResult,
  structure: {
    mixedTypeColumns: [],
    emptyColumns: [],
    constantColumns: [],
    mixedTypeColumnCount: 0,
    emptyColumnCount: 0,
    constantColumnCount: 0,
  },
  recommendations: [],
};

function makeRequest(datasetId = DATASET_ID) {
  return new NextRequest(
    `http://localhost/api/datasets/${datasetId}/quality`,
  );
}

function makeContext(datasetId = DATASET_ID) {
  return {
    params: Promise.resolve({ datasetId }),
  };
}

function configureSupabase(options: {
  user?: { id: string } | null;
  datasetResult?: typeof dataset | null;
  queryError?: { message: string } | null;
  downloadError?: { message: string } | null;
  fileData?: Blob | null;
} = {}) {
  const {
    user = { id: OWNER_ID },
    datasetResult = dataset,
    queryError = null,
    downloadError = null,
    fileData = new Blob(["1234567890"]),
  } = options;

  const maybeSingle = vi.fn().mockResolvedValue({
    data: datasetResult,
    error: queryError,
  });

  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });

  const download = vi.fn().mockResolvedValue({
    data: fileData,
    error: downloadError,
  });

  const storageFrom = vi.fn().mockReturnValue({ download });

  createClientMock.mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user },
        error: null,
      }),
    },
    from,
    storage: {
      from: storageFrom,
    },
  });

  return {
    from,
    select,
    eq,
    maybeSingle,
    storageFrom,
    download,
  };
}

async function responseJson(response: Response) {
  return response.json();
}

describe("GET /api/datasets/[datasetId]/quality", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    profileDatasetFileWithDuplicatesMock.mockResolvedValue(
      processedFileResult,
    );

    assessDatasetQualityMock.mockReturnValue(
      qualityAssessmentResult,
    );
  });

  it("rejects invalid dataset IDs before authentication", async () => {
    const response = await GET(
      makeRequest("invalid-id"),
      makeContext("invalid-id"),
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "INVALID_DATASET_ID" },
    });

    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated users", async () => {
    configureSupabase({ user: null });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(401);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "UNAUTHORIZED" },
    });

    expect(profileDatasetFileWithDuplicatesMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the dataset is missing or inaccessible through RLS", async () => {
    configureSupabase({ datasetResult: null });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(404);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "DATASET_NOT_FOUND" },
    });
  });

  it("returns a lookup error when the dataset query fails", async () => {
    configureSupabase({
      queryError: { message: "Database unavailable" },
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(500);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "DATASET_LOOKUP_FAILED" },
    });

    expect(profileDatasetFileWithDuplicatesMock).not.toHaveBeenCalled();
  });

  it("rejects unsafe stored storage paths", async () => {
    configureSupabase({
      datasetResult: {
        ...dataset,
        storage_path: "another-user/unexpected/customers.csv",
      },
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(422);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "INVALID_DATASET_METADATA" },
    });

    expect(profileDatasetFileWithDuplicatesMock).not.toHaveBeenCalled();
  });

  it("rejects unsupported stored file types", async () => {
    configureSupabase({
      datasetResult: {
        ...dataset,
        file_type: "PDF",
      },
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(422);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "INVALID_DATASET_METADATA" },
    });

    expect(profileDatasetFileWithDuplicatesMock).not.toHaveBeenCalled();
  });

  it("handles storage download failures", async () => {
    configureSupabase({
      downloadError: { message: "Storage unavailable" },
      fileData: null,
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(404);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "DATASET_FILE_NOT_FOUND" },
    });

    expect(profileDatasetFileWithDuplicatesMock).not.toHaveBeenCalled();
  });

  it("rejects a stored file whose actual size differs from metadata", async () => {
    configureSupabase({
      fileData: new Blob(["short"]),
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(422);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "DATASET_SIZE_MISMATCH" },
    });

    expect(profileDatasetFileWithDuplicatesMock).not.toHaveBeenCalled();
  });

  it("returns the dataset quality assessment and duplicate detection results", async () => {
    const mocks = configureSupabase();

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(200);

    const body = await responseJson(response);

    expect(body).toMatchObject({
      success: true,
      quality: {
        dataset: {
          datasetId: DATASET_ID,
          name: "Customer Records",
          fileName: "customers.csv",
          fileType: "CSV",
          rowCount: 42,
          columnCount: 2,
        },
        completeness: qualityAssessmentResult.completeness,
        duplicates: duplicateDetectionResult,
        structure: qualityAssessmentResult.structure,
        recommendations: [],
      },
    });

    expect(mocks.storageFrom).toHaveBeenCalledWith("datasets");

    expect(mocks.download).toHaveBeenCalledWith(
      dataset.storage_path,
    );

    expect(profileDatasetFileWithDuplicatesMock).toHaveBeenCalledOnce();

    const [file] =
      profileDatasetFileWithDuplicatesMock.mock.calls[0];

    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("customers.csv");

    expect(assessDatasetQualityMock).toHaveBeenCalledWith(
      profileResult,
      duplicateDetectionResult,
    );
  });

  it("allows an authorized shared recipient to assess the owner's dataset", async () => {
    const mocks = configureSupabase({
      user: { id: SHARED_USER_ID },
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(200);

    expect(mocks.eq).toHaveBeenCalledWith("id", DATASET_ID);

    // RLS controls access. Do not add an owner-only user_id filter.
    expect(mocks.eq).toHaveBeenCalledTimes(1);

    expect(mocks.download).toHaveBeenCalledWith(
      dataset.storage_path,
    );
  });

  it("rejects a file whose detected type differs from stored metadata", async () => {
    configureSupabase();

    profileDatasetFileWithDuplicatesMock.mockResolvedValue({
      ...processedFileResult,
      fileType: "XLSX",
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(422);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "DATASET_TYPE_MISMATCH" },
    });

    expect(assessDatasetQualityMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid profiling result", async () => {
    configureSupabase();

    profileDatasetFileWithDuplicatesMock.mockResolvedValue({
      ...processedFileResult,
      profile: {
        ...profileResult,
        rowCount: 0,
      },
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(422);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "INVALID_PROFILE_RESULT" },
    });

    expect(assessDatasetQualityMock).not.toHaveBeenCalled();
  });
});