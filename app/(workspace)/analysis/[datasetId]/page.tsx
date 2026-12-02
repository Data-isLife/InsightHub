import { Suspense } from "react";
import DatasetAnalysis from "@/app/components/workspaces/dataset-analysis";

type DatasetAnalysisPageProps = {
  params: Promise<{
    datasetId: string;
  }>;
};

export default function DatasetAnalysisPage({
  params,
}: DatasetAnalysisPageProps) {
  return (
    <Suspense
      fallback={
        <div role="status" aria-live="polite">
          Loading dataset analysis...
        </div>
      }
    >
      <DatasetAnalysisContent params={params} />
    </Suspense>
  );
}

async function DatasetAnalysisContent({
  params,
}: DatasetAnalysisPageProps) {
  const { datasetId } = await params;

  return <DatasetAnalysis datasetId={datasetId} />;
}