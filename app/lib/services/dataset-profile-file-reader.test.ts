import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";

import { DatasetFileError } from "./dataset-file-processor";
import {
  profileDatasetFile,
  profileDatasetFileWithDuplicates,
} from "./dataset-profile-file-reader";

function createCsvFile(
  content: string,
  name = "sample.csv",
): File {
  return new File([content], name, {
    type: "text/csv",
  });
}

function createXlsxFile(
  buffer: ExcelJS.Buffer,
  name = "sample.xlsx",
): File {
  return new File(
    [new Uint8Array(buffer)],
    name,
    {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  );
}

describe("profileDatasetFile", () => {
  it("detects duplicate CSV rows during the same profiling pass", async () => {
    const file = createCsvFile(
      "Name,Age\nJames,24\nMary,22\nJames,24\nJames,24\n",
    );

    const result = await profileDatasetFileWithDuplicates(file);

    expect(result.profile.rowCount).toBe(4);
    expect(result.duplicateDetection).toEqual({
      rowCount: 4,
      duplicateRows: 2,
      duplicateGroups: 1,
      trackedFingerprints: 2,
      untrackedRows: 0,
      detectionComplete: true,
    });
  });

  it("reports incomplete duplicate detection when the fingerprint cap is exceeded", async () => {
    const file = createCsvFile(
      "Name\nJames\nMary\nPeter\nJames\n",
    );

    const result = await profileDatasetFileWithDuplicates(
      file,
      {},
      { maxFingerprints: 2 },
    );

    expect(result.duplicateDetection).toEqual({
      rowCount: 4,
      duplicateRows: 1,
      duplicateGroups: 1,
      trackedFingerprints: 2,
      untrackedRows: 1,
      detectionComplete: false,
    });
  });

  it("detects duplicate XLSX rows", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Customers");

    worksheet.addRow(["Name", "Age"]);
    worksheet.addRow(["James", 24]);
    worksheet.addRow(["Mary", 22]);
    worksheet.addRow(["James", 24]);

    const buffer = await workbook.xlsx.writeBuffer();
    const file = createXlsxFile(buffer);

    const result = await profileDatasetFileWithDuplicates(file);

    expect(result.fileType).toBe("XLSX");
    expect(result.worksheetName).toBe("Customers");
    expect(result.profile.rowCount).toBe(3);
    expect(result.duplicateDetection.duplicateRows).toBe(1);
    expect(result.duplicateDetection.duplicateGroups).toBe(1);
    expect(result.duplicateDetection.detectionComplete).toBe(true);
  });

  it("profiles every CSV row, including rows beyond the preview limit", async () => {
    const rows = Array.from(
      { length: 40 },
      (_, index) => `${index + 1},${index + 1}`,
    );

    const file = createCsvFile(
      ["ID,Score", ...rows].join("\n"),
    );

    const result = await profileDatasetFile(file);

    expect(result.fileType).toBe("CSV");
    expect("duplicateDetection" in result).toBe(false);
    expect(result.profile.rowCount).toBe(40);
    expect(result.profile.columnCount).toBe(2);

    const score = result.profile.columns[1];

    expect(score.name).toBe("Score");
    expect(score.dataType).toBe("number");
    expect(score.nonMissingCount).toBe(40);
    expect(score.missingCount).toBe(0);
    expect(score.numeric).toMatchObject({
      count: 40,
      mean: 20.5,
      median: 20.5,
      medianMethod: "exact",
      min: 1,
      max: 40,
    });
  });

  it("calculates CSV missing-value statistics across all rows", async () => {
    const rows = Array.from(
      { length: 40 },
      (_, index) => {
        const score = index === 9 ? "" : String(index + 1);
        return `${index + 1},${score}`;
      },
    );

    const file = createCsvFile(
      ["ID,Score", ...rows].join("\n"),
    );

    const result = await profileDatasetFile(file);
    const score = result.profile.columns[1];

    expect(result.profile.rowCount).toBe(40);
    expect(score.totalCount).toBe(40);
    expect(score.nonMissingCount).toBe(39);
    expect(score.missingCount).toBe(1);
    expect(score.missingPercentage).toBe(2.5);
    expect(score.numeric?.count).toBe(39);
    expect(score.numeric?.min).toBe(1);
    expect(score.numeric?.max).toBe(40);
    expect(score.numeric?.mean).toBeCloseTo(810 / 39);
  });

  it("supports UTF-8 BOM and duplicate or empty CSV headers", async () => {
    const file = createCsvFile(
      "\uFEFFName,Name,\nJames,Otieno,Kenya\nMary,Atieno,Uganda",
    );

    const result = await profileDatasetFile(file);

    expect(result.profile.columnCount).toBe(3);
    expect(result.profile.rowCount).toBe(2);

    expect(result.profile.columns.map((column) => column.name)).toEqual([
      "Name",
      "Name_2",
      "column_3",
    ]);
  });

  it("profiles every XLSX data row and returns its worksheet name", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Customers");

    worksheet.addRow(["Customer", "Age"]);

    for (let age = 1; age <= 40; age++) {
      worksheet.addRow([`Customer ${age}`, age]);
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const file = createXlsxFile(buffer);

    const result = await profileDatasetFile(file);

    expect(result.fileType).toBe("XLSX");
    expect(result.worksheetName).toBe("Customers");
    expect(result.profile.rowCount).toBe(40);
    expect(result.profile.columnCount).toBe(2);

    const age = result.profile.columns[1];

    expect(age.dataType).toBe("number");
    expect(age.nonMissingCount).toBe(40);
    expect(age.missingCount).toBe(0);
    expect(age.numeric).toMatchObject({
      count: 40,
      mean: 20.5,
      median: 20.5,
      medianMethod: "exact",
      min: 1,
      max: 40,
    });
  });

  it("skips empty CSV records while profiling", async () => {
    const file = createCsvFile(
      "Name,Age\nJames,24\n\nMary,22\n",
    );

    const result = await profileDatasetFile(file);

    expect(result.profile.rowCount).toBe(2);
    expect(result.profile.columns[0].nonMissingCount).toBe(2);
  });

  it("rejects CSV files containing only headers", async () => {
    const file = createCsvFile("Name,Age");

    await expect(
      profileDatasetFile(file),
    ).rejects.toMatchObject({
      code: "EMPTY_DATASET",
    });
  });

  it("rejects inconsistent CSV rows", async () => {
    const file = createCsvFile(
      "Name,Age\nJames,24,Nairobi",
    );

    await expect(
      profileDatasetFile(file),
    ).rejects.toMatchObject({
      code: "INCONSISTENT_COLUMNS",
    });
  });

  it("rejects XLSX files without a valid ZIP signature", async () => {
    const file = new File(
      ["This is not an Excel workbook"],
      "invalid.xlsx",
    );

    await expect(
      profileDatasetFile(file),
    ).rejects.toMatchObject({
      code: "INVALID_FILE_SIGNATURE",
    });
  });

  it("returns structured file errors", async () => {
    const file = createCsvFile("");

    try {
      await profileDatasetFile(file);
      throw new Error("Expected profiling to fail.");
    } catch (error) {
      expect(error).toBeInstanceOf(DatasetFileError);
    }
  });
});