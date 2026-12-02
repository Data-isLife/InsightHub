import { describe, expect, it } from "vitest";

import { createDatasetDuplicateDetector } from "./dataset-duplicate-detector";

describe("createDatasetDuplicateDetector", () => {
  it("detects repeated rows and counts duplicate groups separately", () => {
    const detector = createDatasetDuplicateDetector(2);

    detector.addRow(["Alice", 20]);
    detector.addRow(["Bob", 30]);
    detector.addRow(["Alice", 20]);
    detector.addRow(["Alice", 20]);
    detector.addRow(["Bob", 30]);

    expect(detector.finish()).toEqual({
      rowCount: 5,
      duplicateRows: 3,
      duplicateGroups: 2,
      trackedFingerprints: 2,
      untrackedRows: 0,
      detectionComplete: true,
    });
  });

  it("treats null, undefined, and whitespace-only cells as equivalent", () => {
    const detector = createDatasetDuplicateDetector(2);

    detector.addRow([null, "A"]);
    detector.addRow([undefined, "A"]);
    detector.addRow(["   ", "A"]);

    const result = detector.finish();

    expect(result.duplicateRows).toBe(2);
    expect(result.duplicateGroups).toBe(1);
  });

  it("preserves string values rather than trimming nonempty strings", () => {
    const detector = createDatasetDuplicateDetector(1);

    detector.addRow([" value "]);
    detector.addRow(["value"]);

    expect(detector.finish().duplicateRows).toBe(0);
  });

  it("distinguishes values with different data types", () => {
    const detector = createDatasetDuplicateDetector(1);

    detector.addRow([1]);
    detector.addRow(["1"]);
    detector.addRow([true]);
    detector.addRow(["true"]);

    const result = detector.finish();

    expect(result.duplicateRows).toBe(0);
    expect(result.trackedFingerprints).toBe(4);
  });

  it("treats omitted trailing cells as missing cells", () => {
    const detector = createDatasetDuplicateDetector(3);

    detector.addRow(["A"]);
    detector.addRow(["A", null, undefined]);

    expect(detector.finish().duplicateRows).toBe(1);
  });

  it("continues counting fingerprints already tracked after reaching the cap", () => {
    const detector = createDatasetDuplicateDetector(1, {
      maxFingerprints: 2,
    });

    detector.addRow(["A"]);
    detector.addRow(["B"]);
    detector.addRow(["C"]);
    detector.addRow(["A"]);
    detector.addRow(["B"]);
    detector.addRow(["C"]);

    expect(detector.finish()).toEqual({
      rowCount: 6,
      duplicateRows: 2,
      duplicateGroups: 2,
      trackedFingerprints: 2,
      untrackedRows: 2,
      detectionComplete: false,
    });
  });

  it("remains complete when the cap is reached but no new fingerprint appears", () => {
    const detector = createDatasetDuplicateDetector(1, {
      maxFingerprints: 2,
    });

    detector.addRow(["A"]);
    detector.addRow(["B"]);
    detector.addRow(["A"]);

    const result = detector.finish();

    expect(result.detectionComplete).toBe(true);
    expect(result.untrackedRows).toBe(0);
  });

  it("does not mark detection incomplete when the cap is not exceeded", () => {
    const detector = createDatasetDuplicateDetector(1, {
      maxFingerprints: 2,
    });

    detector.addRow(["A"]);
    detector.addRow(["B"]);

    expect(detector.finish().detectionComplete).toBe(true);
  });

  it("rejects rows wider than the declared column count", () => {
    const detector = createDatasetDuplicateDetector(1);

    expect(() => detector.addRow(["A", "unexpected"])).toThrow(
      "A data row contains more values than the column headers.",
    );
  });

  it("rejects invalid column counts and fingerprint limits", () => {
    expect(() => createDatasetDuplicateDetector(0)).toThrow(
      "At least one column is required for duplicate detection.",
    );

    expect(() =>
      createDatasetDuplicateDetector(1, { maxFingerprints: 0 }),
    ).toThrow(
      "Invalid duplicate detection option: maxFingerprints.",
    );
  });

  it("rejects adding rows after finish", () => {
    const detector = createDatasetDuplicateDetector(1);

    detector.addRow(["A"]);
    detector.finish();

    expect(() => detector.addRow(["B"])).toThrow(
      "Cannot add rows after duplicate detection has finished.",
    );
  });

  it("rejects calling finish more than once", () => {
    const detector = createDatasetDuplicateDetector(1);

    detector.finish();

    expect(() => detector.finish()).toThrow(
      "Duplicate detection has already been finalized.",
    );
  });
});