
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";

import {
  DatasetExplorerError,
  exploreDatasetFile,
} from "./dataset-explorer-reader";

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

describe("exploreDatasetFile", () => {
  it("returns the first page of CSV records", async () => {
    const file = createCsvFile(
      "Name,Age\nJames,24\nMary,22\nPeter,30\n",
    );

    const result = await exploreDatasetFile(file, {
      page: 1,
      pageSize: 25,
    });

    expect(result.fileType).toBe("CSV");
    expect(result.columns).toEqual(["Name", "Age"]);
    expect(result.totalRows).toBe(3);
    expect(result.totalPages).toBe(1);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]).toEqual({
      rowNumber: 1,
      values: {
        Name: "James",
        Age: "24",
      },
    });
  });

  it("paginates through records without losing original row numbers", async () => {
    const records = Array.from(
      { length: 60 },
      (_, index) => `Customer ${index + 1},${index + 1}`,
    );

    const file = createCsvFile(
      ["Name,Score", ...records].join("\n"),
    );

    const firstPage = await exploreDatasetFile(file, {
      page: 1,
      pageSize: 25,
    });

    const secondPage = await exploreDatasetFile(file, {
      page: 2,
      pageSize: 25,
    });

    const thirdPage = await exploreDatasetFile(file, {
      page: 3,
      pageSize: 25,
    });

    expect(firstPage.rows).toHaveLength(25);
    expect(secondPage.rows).toHaveLength(25);
    expect(thirdPage.rows).toHaveLength(10);

    expect(firstPage.rows[0].rowNumber).toBe(1);
    expect(secondPage.rows[0].rowNumber).toBe(26);
    expect(thirdPage.rows[0].rowNumber).toBe(51);

    expect(secondPage.totalRows).toBe(60);
    expect(secondPage.totalPages).toBe(3);
  });

  it("sorts the complete dataset before returning a page", async () => {
    const file = createCsvFile(
      "Name,Score\nJames,30\nMary,10\nPeter,20\nAnne,5\n",
    );

    const result = await exploreDatasetFile(file, {
      page: 1,
      pageSize: 25,
      sortBy: "Score",
      sortDirection: "asc",
    });

    expect(
      result.rows.map((row) => row.values.Score),
    ).toEqual(["5", "10", "20", "30"]);

    expect(
      result.rows.map((row) => row.rowNumber),
    ).toEqual([4, 2, 3, 1]);
  });

  it("maintains global sorting across different pages", async () => {
    const records = Array.from(
      { length: 60 },
      (_, index) => ({
        name: `Customer ${index + 1}`,
        score: 60 - index,
      }),
    );

    const file = createCsvFile(
      [
        "Name,Score",
        ...records.map(
          (record) => `${record.name},${record.score}`,
        ),
      ].join("\n"),
    );

    const firstPage = await exploreDatasetFile(file, {
      page: 1,
      pageSize: 25,
      sortBy: "Score",
      sortDirection: "asc",
    });

    const secondPage = await exploreDatasetFile(file, {
      page: 2,
      pageSize: 25,
      sortBy: "Score",
      sortDirection: "asc",
    });

    expect(secondPage.rows[0].values.Score).toBe("26");
    expect(firstPage.rows[0].values.Score).toBe("1");

    expect(
      firstPage.rows[firstPage.rows.length - 1].values.Score,
    ).toBe("25");

    expect(
      secondPage.rows[0].rowNumber,
    ).toBe(35);
  });

  it("sorts in descending order", async () => {
    const file = createCsvFile(
      "Name,Score\nJames,10\nMary,30\nPeter,20\n",
    );

    const result = await exploreDatasetFile(file, {
      sortBy: "Score",
      sortDirection: "desc",
    });

    expect(
      result.rows.map((row) => row.values.Score),
    ).toEqual(["30", "20", "10"]);
  });

  it("sorts numeric-looking values numerically", async () => {
    const file = createCsvFile(
      "ID\n10\n2\n1\n20\n",
    );

    const result = await exploreDatasetFile(file, {
      sortBy: "ID",
      sortDirection: "asc",
    });

    expect(
      result.rows.map((row) => row.values.ID),
    ).toEqual(["1", "2", "10", "20"]);
  });

  it("searches across all columns without case sensitivity", async () => {
    const file = createCsvFile(
      "Name,Country\nJames,Kenya\nMary,Uganda\nPeter,KENYA\n",
    );

    const result = await exploreDatasetFile(file, {
      search: "kenya",
    });

    expect(result.totalRows).toBe(2);

    expect(
      result.rows.map((row) => row.values.Name),
    ).toEqual(["James", "Peter"]);
  });

  it("filters by a specific column", async () => {
    const file = createCsvFile(
      "Name,Country\nJames,Kenya\nMary,Uganda\nPeter,Kenya\n",
    );

    const result = await exploreDatasetFile(file, {
      filterColumn: "Country",
      filterValue: "Ken",
    });

    expect(result.totalRows).toBe(2);

    expect(
      result.rows.map((row) => row.values.Name),
    ).toEqual(["James", "Peter"]);
  });

  it("combines global search and column filtering", async () => {
    const file = createCsvFile(
      "Name,Country,Department\nJames,Kenya,Sales\nMary,Kenya,Finance\nPeter,Uganda,Sales\n",
    );

    const result = await exploreDatasetFile(file, {
      search: "sales",
      filterColumn: "Country",
      filterValue: "Kenya",
    });

    expect(result.totalRows).toBe(1);
    expect(result.rows[0].values.Name).toBe("James");
  });

  it("supports filtering and sorting together", async () => {
    const file = createCsvFile(
      "Name,Score\nJames,30\nMary,10\nPeter,20\nAnne,5\n",
    );

    const result = await exploreDatasetFile(file, {
      filterColumn: "Name",
      filterValue: "a",
      sortBy: "Score",
      sortDirection: "asc",
    });

    expect(
      result.rows.map((row) => row.values.Name),
    ).toEqual(["Anne", "Mary", "James"]);
  });

  it("keeps missing values at the bottom when sorting", async () => {
    const file = createCsvFile(
      "Name,Score\nJames,30\nMary,\nPeter,10\n",
    );

    const result = await exploreDatasetFile(file, {
      sortBy: "Score",
      sortDirection: "asc",
    });

    expect(
      result.rows.map((row) => row.values.Name),
    ).toEqual(["Peter", "James", "Mary"]);

    expect(result.rows[2].values.Score).toBeNull();
  });

  it("supports UTF-8 BOM and duplicate or empty headers", async () => {
    const file = createCsvFile(
      "\uFEFFName,Name,\nJames,Otieno,Kenya\nMary,Atieno,Uganda",
    );

    const result = await exploreDatasetFile(file);

    expect(result.columns).toEqual([
      "Name",
      "Name_2",
      "column_3",
    ]);

    expect(result.rows[0].values).toEqual({
      Name: "James",
      Name_2: "Otieno",
      column_3: "Kenya",
    });
  });

  it("skips empty CSV records", async () => {
    const file = createCsvFile(
      "Name,Age\nJames,24\n\nMary,22\n",
    );

    const result = await exploreDatasetFile(file);

    expect(result.totalRows).toBe(2);
    expect(result.rows).toHaveLength(2);
  });

  it("reads XLSX data and returns its worksheet name", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Customers");

    worksheet.addRow(["Name", "Age"]);
    worksheet.addRow(["James", 24]);
    worksheet.addRow(["Mary", 22]);
    worksheet.addRow(["Peter", 30]);

    const buffer = await workbook.xlsx.writeBuffer();
    const file = createXlsxFile(buffer);

    const result = await exploreDatasetFile(file);

    expect(result.fileType).toBe("XLSX");
    expect(result.worksheetName).toBe("Customers");
    expect(result.totalRows).toBe(3);

    expect(result.rows[0].values).toEqual({
      Name: "James",
      Age: 24,
    });
  });

  it("sorts XLSX numeric values numerically", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Scores");

    worksheet.addRow(["Name", "Score"]);
    worksheet.addRow(["James", 30]);
    worksheet.addRow(["Mary", 10]);
    worksheet.addRow(["Peter", 20]);

    const buffer = await workbook.xlsx.writeBuffer();
    const file = createXlsxFile(buffer);

    const result = await exploreDatasetFile(file, {
      sortBy: "Score",
      sortDirection: "asc",
    });

    expect(
      result.rows.map((row) => row.values.Score),
    ).toEqual([10, 20, 30]);
  });

  it("returns an empty result when no rows match", async () => {
    const file = createCsvFile(
      "Name,Age\nJames,24\nMary,22\n",
    );

    const result = await exploreDatasetFile(file, {
      search: "nonexistent",
    });

    expect(result.rows).toEqual([]);
    expect(result.totalRows).toBe(0);
    expect(result.totalPages).toBe(0);
  });

  it("rejects invalid page numbers", async () => {
    const file = createCsvFile(
      "Name\nJames\n",
    );

    await expect(
      exploreDatasetFile(file, {
        page: 0,
      }),
    ).rejects.toBeInstanceOf(DatasetExplorerError);
  });

  it("rejects page numbers beyond the maximum", async () => {
    const file = createCsvFile(
      "Name\nJames\n",
    );

    await expect(
      exploreDatasetFile(file, {
        page: 1001,
      }),
    ).rejects.toThrow("Page must be between 1 and 1000.");
  });

  it("rejects unsupported page sizes", async () => {
    const file = createCsvFile(
      "Name\nJames\n",
    );

    await expect(
      exploreDatasetFile(file, {
        pageSize: 200,
      }),
    ).rejects.toThrow("Page size must be 25, 50 or 100.");
  });

  it("rejects unknown sort columns", async () => {
    const file = createCsvFile(
      "Name\nJames\n",
    );

    await expect(
      exploreDatasetFile(file, {
        sortBy: "Unknown",
      }),
    ).rejects.toThrow(
      "The selected sort column does not exist.",
    );
  });

  it("rejects unknown filter columns", async () => {
    const file = createCsvFile(
      "Name\nJames\n",
    );

    await expect(
      exploreDatasetFile(file, {
        filterColumn: "Unknown",
        filterValue: "James",
      }),
    ).rejects.toThrow(
      "The selected filter column does not exist.",
    );
  });

  it("rejects search values longer than 200 characters", async () => {
    const file = createCsvFile(
      "Name\nJames\n",
    );

    await expect(
      exploreDatasetFile(file, {
        search: "a".repeat(201),
      }),
    ).rejects.toThrow(
      "Search and filter values cannot exceed 200 characters.",
    );
  });
});
