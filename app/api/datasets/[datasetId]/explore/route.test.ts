
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  createClientMock,
  exploreDatasetFileMock,
} = vi.hoisted(() => ({
  createClientMock: vi.fn(),
  exploreDatasetFileMock: vi.fn(),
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

    constructor(
      code: string,
      message: string,
      status = 400
    ) {
      super(message);
      this.name = "DatasetFileError";
      this.code = code;
      this.status = status;
    }
  },
}));

vi.mock("@/app/lib/services/dataset-explorer-reader", () => ({
  exploreDatasetFile: exploreDatasetFileMock,
  DatasetExplorerError: class DatasetExplorerError extends Error {
    status: number;

    constructor(message: string, status = 400) {
      super(message);
      this.name = "DatasetExplorerError";
      this.status = status;
    }
  },
}));

import { GET } from "@/app/api/datasets/[datasetId]/explore/route";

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

const explorationResult = {
  fileName: "customers.csv",
  fileType: "CSV" as const,
  columns: ["Name", "Age"],
  rows: [
    {
      rowNumber: 1,
      values: {
        Name: "Alice",
        Age: "28",
      },
    },
    {
      rowNumber: 2,
      values: {
        Name: "Bob",
        Age: "35",
      },
    },
  ],
  page: 1,
  pageSize: 25,
  totalRows: 42,
  totalPages: 2,
  search: "",
  filterColumn: null,
  filterValue: "",
  sortBy: null,
  sortDirection: "asc" as const,
};

function makeRequest(
  datasetId = DATASET_ID,
  query = ""
) {
  return new NextRequest(
    `http://localhost/api/datasets/${datasetId}/explore${query}`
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

describe("GET /api/datasets/[datasetId]/explore", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    exploreDatasetFileMock.mockResolvedValue(
      explorationResult
    );
  });

  it("rejects invalid dataset IDs before authentication", async () => {
    const response = await GET(
      makeRequest("invalid-id"),
      makeContext("invalid-id")
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Invalid dataset ID.",
    });

    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated users", async () => {
    configureSupabase({ user: null });

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(401);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Unauthorized.",
    });

    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the dataset is missing or inaccessible through RLS", async () => {
    configureSupabase({ datasetResult: null });

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(404);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Dataset not found or access denied.",
    });
  });

  it("rejects invalid page numbers", async () => {
    configureSupabase();

    const response = await GET(
      makeRequest(DATASET_ID, "?page=0"),
      makeContext()
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Invalid page number.",
    });

    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });

  it("rejects non-numeric page values", async () => {
    configureSupabase();

    const response = await GET(
      makeRequest(DATASET_ID, "?page=invalid"),
      makeContext()
    );

    expect(response.status).toBe(400);
    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });

  it("rejects unsupported page sizes", async () => {
    configureSupabase();

    const response = await GET(
      makeRequest(DATASET_ID, "?pageSize=75"),
      makeContext()
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Page size must be 25, 50, or 100.",
    });

    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });

  it("rejects invalid sort directions", async () => {
    configureSupabase();

    const response = await GET(
      makeRequest(DATASET_ID, "?sortDirection=random"),
      makeContext()
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Sort direction must be asc or desc.",
    });

    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });

  it("rejects unsafe stored storage paths", async () => {
    configureSupabase({
      datasetResult: {
        ...dataset,
        storage_path: "another-user/unexpected/customers.csv",
      },
    });

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Dataset storage path is invalid.",
    });

    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });

  it("handles storage download failures", async () => {
    configureSupabase({
      downloadError: { message: "Storage unavailable" },
      fileData: null,
    });

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(500);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Unable to download the dataset file.",
    });

    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });

  it("returns the exploration result for a CSV dataset", async () => {
    const mocks = configureSupabase();

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(200);

    const body = await responseJson(response);

    expect(body).toMatchObject({
      success: true,
      dataset: {
        id: DATASET_ID,
        name: "Customer Records",
        fileName: "customers.csv",
        fileType: "CSV",
      },
      exploration: explorationResult,
    });

    expect(mocks.storageFrom).toHaveBeenCalledWith("datasets");

    expect(mocks.download).toHaveBeenCalledWith(
      dataset.storage_path
    );

    expect(exploreDatasetFileMock).toHaveBeenCalledOnce();

    const [file, options] =
      exploreDatasetFileMock.mock.calls[0];

    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("customers.csv");

    expect(options).toMatchObject({
      page: 1,
      pageSize: 25,
      sortDirection: "asc",
    });
  });

  it("passes search, filtering, sorting and pagination options to the service", async () => {
    configureSupabase();

    const response = await GET(
      makeRequest(
        DATASET_ID,
        "?page=2&pageSize=50&search=Alice&filterColumn=Name&filterValue=Ali&sortBy=Age&sortDirection=desc"
      ),
      makeContext()
    );

    expect(response.status).toBe(200);

    expect(exploreDatasetFileMock).toHaveBeenCalledOnce();

    const [, options] =
      exploreDatasetFileMock.mock.calls[0];

    expect(options).toEqual({
      page: 2,
      pageSize: 50,
      search: "Alice",
      filterColumn: "Name",
      filterValue: "Ali",
      sortBy: "Age",
      sortDirection: "desc",
    });
  });

  it("allows an authorized shared recipient to explore the owner's dataset", async () => {
    const mocks = configureSupabase({
      user: { id: SHARED_USER_ID },
    });

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(200);

    expect(mocks.eq).toHaveBeenCalledWith("id", DATASET_ID);

    // RLS controls access. No owner-only filter is permitted here.
    expect(mocks.eq).toHaveBeenCalledTimes(1);

    expect(mocks.download).toHaveBeenCalledWith(
      dataset.storage_path
    );
  });

  it("rejects a stored file whose actual size differs from metadata", async () => {
    configureSupabase({
      fileData: new Blob(["short"]),
    });

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error:
        "Dataset file size does not match its stored metadata.",
    });

    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });

  it("rejects an empty stored file", async () => {
    configureSupabase({
      fileData: new Blob([]),
    });

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(400);
    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });

  it("returns the service validation error", async () => {
    configureSupabase();

    exploreDatasetFileMock.mockRejectedValue(
      new Error("Invalid filter column.")
    );

    const { DatasetExplorerError } = await import(
      "@/app/lib/services/dataset-explorer-reader"
    );

    exploreDatasetFileMock.mockRejectedValue(
      new DatasetExplorerError("Invalid filter column.", 400)
    );

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Invalid filter column.",
    });
  });

  it("returns a server error when dataset metadata lookup fails", async () => {
    configureSupabase({
      queryError: { message: "Database unavailable" },
    });

    const response = await GET(
      makeRequest(),
      makeContext()
    );

    expect(response.status).toBe(500);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: "Unable to retrieve this dataset.",
    });

    expect(exploreDatasetFileMock).not.toHaveBeenCalled();
  });
});
