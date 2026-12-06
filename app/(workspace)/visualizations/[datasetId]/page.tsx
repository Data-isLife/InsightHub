import { Suspense } from "react";
import VisualizationStudio from "@/app/components/workspaces/visualization-studio";

type VisualizationPageProps = {
  params: Promise<{
    datasetId: string;
  }>;
};

export default function VisualizationPage({
  params,
}: VisualizationPageProps) {
  return (
    <Suspense
      fallback={
        <div role="status" aria-live="polite">
          Loading dataset visualizations...
        </div>
      }
    >
      <VisualizationContent params={params} />
    </Suspense>
  );
}

async function VisualizationContent({
  params,
}: VisualizationPageProps) {
  const { datasetId } = await params;

  return <VisualizationStudio datasetId={datasetId} />;
}
