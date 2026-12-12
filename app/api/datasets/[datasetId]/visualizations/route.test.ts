import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  createClientMock,
  generateDatasetVisualizationsMock,
  generateCustomDatasetVisualizationMock,
} = vi.hoisted(() => ({
  createClientMock: vi.fn(),
  generateDatasetVisualizationsMock: vi.fn(),
  generateCustomDatasetVisualizationMock: vi.fn(),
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

vi.mock("@/app/lib/services/dataset-visualization-engine", () => ({
  generateDatasetVisualizations: generateDatasetVisualizationsMock,
}));

vi.mock("@/app/lib/services/dataset-custom-visualization-engine", () => ({
  CustomVisualizationError: class CustomVisualizationError extends Error {},
  generateCustomDatasetVisualization: generateCustomDatasetVisualizationMock,
}));

import {
  GET,
  POST,
} from "@/app/api/datasets/[datasetId]/visualizations/route";
import { CustomVisualizationError } from "@/app/lib/services/dataset-custom-visualization-engine";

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

const visualizationResult = {
  rowCount: 42,
  columnCount: 2,
  profile: {
    columns: [
      { name: "Age", dataType: "number" },
      { name: "Region", dataType: "text" },
    ],
  },
  recommendations: [
    {
      id: "histogram-age",
      title: "Age distribution",
      description: "Distribution of customer ages",
      chartType: "histogram",
      column: "Age",
      dataType: "number",
      aggregationMethod: "exact",
      points: [
        { label: "18–25", value: 12 },
        { label: "26–35", value: 20 },
      ],
    },
  ],
};

const customChartConfig = {
  chartType: "bar",
  categoryColumn: "Region",
  valueColumn: "Sales",
  aggregation: "sum",
};

const customVisualizationResult = {
  chartType: "bar",
  aggregation: "sum",
  aggregationMethod: "exact",
  rowCount: 42,
  chartPoints: 2,
  categoryColumn: "Region",
  valueColumn: "Sales",
  xColumn: null,
  yColumn: null,
  points: [
    { label: "North", value: 120 },
    { label: "South", value: 95 },
  ],
  message: "Exact aggregation across 2 categories.",
};

function makeRequest(datasetId = DATASET_ID) {
  return new NextRequest(
    `http://localhost/api/datasets/${datasetId}/visualizations`
  );
}

function makePostRequest(
  config: unknown,
  datasetId = DATASET_ID
) {
  return new NextRequest(
    `http://localhost/api/datasets/${datasetId}/visualizations`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(config),
    }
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

describe("GET /api/datasets/[datasetId]/visualizations", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    generateDatasetVisualizationsMock.mockResolvedValue(
      visualizationResult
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

    expect(generateDatasetVisualizationsMock).not.toHaveBeenCalled();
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

    expect(generateDatasetVisualizationsMock).not.toHaveBeenCalled();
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

    expect(generateDatasetVisualizationsMock).not.toHaveBeenCalled();
  });

  it("returns generated visualization recommendations for a CSV dataset", async () => {
    const mocks = configureSupabase();

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(200);

    expect(await responseJson(response)).toMatchObject({
      success: true,
      visualization: {
        datasetId: DATASET_ID,
        name: "Customer Records",
        fileName: "customers.csv",
        fileType: "CSV",
        rowCount: 42,
        columnCount: 2,
        columns: [
          { name: "Age", dataType: "number" },
          { name: "Region", dataType: "text" },
        ],
        recommendations: visualizationResult.recommendations,
      },
    });

    expect(mocks.storageFrom).toHaveBeenCalledWith("datasets");

    expect(mocks.download).toHaveBeenCalledWith(
      dataset.storage_path
    );

    expect(generateDatasetVisualizationsMock).toHaveBeenCalledOnce();

    const [file] = generateDatasetVisualizationsMock.mock.calls[0];

    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("customers.csv");
    expect(file.type).toBe("text/csv");
  });

  it("allows an authorized shared recipient to visualize the owner's dataset", async () => {
    const mocks = configureSupabase({
      user: { id: SHARED_USER_ID },
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(200);

    expect(mocks.eq).toHaveBeenCalledWith("id", DATASET_ID);

    // No owner-only user_id filter should be added.
    expect(mocks.eq).toHaveBeenCalledTimes(1);

    expect(mocks.download).toHaveBeenCalledWith(
      dataset.storage_path
    );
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

    expect(generateDatasetVisualizationsMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid visualization result", async () => {
    configureSupabase();

    generateDatasetVisualizationsMock.mockResolvedValue({
      ...visualizationResult,
      rowCount: 0,
    });

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(422);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "INVALID_VISUALIZATION_RESULT" },
    });
  });

  it("returns a processing error when visualization generation fails unexpectedly", async () => {
    configureSupabase();

    generateDatasetVisualizationsMock.mockRejectedValue(
      new Error("Unexpected processing failure")
    );

    const response = await GET(makeRequest(), makeContext());

    expect(response.status).toBe(500);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "VISUALIZATION_FAILED" },
    });
  });
});

describe("POST /api/datasets/[datasetId]/visualizations", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    generateCustomDatasetVisualizationMock.mockResolvedValue(
      customVisualizationResult
    );
  });

  it("rejects invalid dataset IDs before authentication", async () => {
    const response = await POST(
      makePostRequest(customChartConfig, "invalid-id"),
      makeContext("invalid-id")
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "INVALID_DATASET_ID" },
    });

    expect(createClientMock).not.toHaveBeenCalled();
    expect(generateCustomDatasetVisualizationMock).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON request bodies", async () => {
    configureSupabase();

    const request = new NextRequest(
      `http://localhost/api/datasets/${DATASET_ID}/visualizations`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{",
      }
    );

    const response = await POST(request, makeContext());

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "INVALID_REQUEST_BODY" },
    });

    expect(generateCustomDatasetVisualizationMock).not.toHaveBeenCalled();
  });

  it("rejects unsupported chart types and unexpected configuration fields", async () => {
    configureSupabase();

    const invalidConfigurations = [
      { ...customChartConfig, chartType: "unsupported" },
      { ...customChartConfig, unexpected: true },
    ];

    for (const config of invalidConfigurations) {
      const response = await POST(
        makePostRequest(config),
        makeContext()
      );

      expect(response.status).toBe(400);

      expect(await responseJson(response)).toMatchObject({
        success: false,
        error: { code: "INVALID_CHART_CONFIGURATION" },
      });
    }

    expect(createClientMock).not.toHaveBeenCalled();
    expect(generateCustomDatasetVisualizationMock).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated users", async () => {
    configureSupabase({ user: null });

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(401);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "UNAUTHORIZED" },
    });

    expect(generateCustomDatasetVisualizationMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the dataset is missing or inaccessible through RLS", async () => {
    configureSupabase({ datasetResult: null });

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(404);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "DATASET_NOT_FOUND" },
    });

    expect(generateCustomDatasetVisualizationMock).not.toHaveBeenCalled();
  });

  it("rejects unsafe stored storage paths", async () => {
    configureSupabase({
      datasetResult: {
        ...dataset,
        storage_path: "another-user/unexpected/customers.csv",
      },
    });

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(422);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "INVALID_DATASET_METADATA" },
    });

    expect(generateCustomDatasetVisualizationMock).not.toHaveBeenCalled();
  });

  it("handles storage download failures", async () => {
    configureSupabase({
      downloadError: { message: "Storage unavailable" },
      fileData: null,
    });

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(404);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "DATASET_FILE_NOT_FOUND" },
    });

    expect(generateCustomDatasetVisualizationMock).not.toHaveBeenCalled();
  });

  it("generates a custom visualization from the stored CSV dataset", async () => {
    const mocks = configureSupabase();

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(200);

    expect(await responseJson(response)).toMatchObject({
      success: true,
      customVisualization: customVisualizationResult,
    });

    expect(mocks.storageFrom).toHaveBeenCalledWith("datasets");
    expect(mocks.download).toHaveBeenCalledWith(dataset.storage_path);

    expect(generateCustomDatasetVisualizationMock).toHaveBeenCalledOnce();

    const [file, config] =
      generateCustomDatasetVisualizationMock.mock.calls[0];

    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("customers.csv");
    expect(file.type).toBe("text/csv");
    expect(config).toEqual(customChartConfig);
  });

  it("allows an authorized shared recipient to create a custom visualization", async () => {
    const mocks = configureSupabase({
      user: { id: SHARED_USER_ID },
    });

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(200);

    expect(mocks.eq).toHaveBeenCalledWith("id", DATASET_ID);

    // No owner-only user_id filter should be added.
    expect(mocks.eq).toHaveBeenCalledTimes(1);

    expect(mocks.download).toHaveBeenCalledWith(dataset.storage_path);
    expect(generateCustomDatasetVisualizationMock).toHaveBeenCalledOnce();
  });

  it("rejects a stored file whose actual size differs from metadata", async () => {
    configureSupabase({
      fileData: new Blob(["short"]),
    });

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(422);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "DATASET_SIZE_MISMATCH" },
    });

    expect(generateCustomDatasetVisualizationMock).not.toHaveBeenCalled();
  });

  it("returns a client error for invalid chart configurations rejected by the engine", async () => {
    configureSupabase();

    generateCustomDatasetVisualizationMock.mockRejectedValue(
      new CustomVisualizationError("The selected column is not numeric.")
    );

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(400);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: {
        code: "INVALID_CHART_CONFIGURATION",
        message: "The selected column is not numeric.",
      },
    });
  });

  it("rejects an invalid custom visualization result", async () => {
    configureSupabase();

    generateCustomDatasetVisualizationMock.mockResolvedValue({
      ...customVisualizationResult,
      chartPoints: 10,
    });

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(422);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "INVALID_CUSTOM_VISUALIZATION_RESULT" },
    });
  });

  it("returns a server error when custom visualization generation fails unexpectedly", async () => {
    configureSupabase();

    generateCustomDatasetVisualizationMock.mockRejectedValue(
      new Error("Unexpected processing failure")
    );

    const response = await POST(
      makePostRequest(customChartConfig),
      makeContext()
    );

    expect(response.status).toBe(500);

    expect(await responseJson(response)).toMatchObject({
      success: false,
      error: { code: "CUSTOM_VISUALIZATION_FAILED" },
    });
  });
});