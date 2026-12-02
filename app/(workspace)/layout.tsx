import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import AppShell from "@/app/components/app-shell";
import { createClient } from "@/app/lib/supabase/server";

type WorkspaceLayoutProps = {
  children: ReactNode;
};

export default function WorkspaceLayout({
  children,
}: WorkspaceLayoutProps) {
  return (
    <Suspense
      fallback={
        <main className="auth-page">
          <p>Checking your workspace...</p>
        </main>
      }
    >
      <AuthenticatedWorkspace>{children}</AuthenticatedWorkspace>
    </Suspense>
  );
}

async function AuthenticatedWorkspace({
  children,
}: WorkspaceLayoutProps) {
  await connection();

  const supabase = await createClient();

  const { data, error } = await supabase.auth.getClaims();

  if (error || !data?.claims) {
    redirect("/login");
  }

  // RLS determines which datasets are visible to this user.
  const { count, error: countError } = await supabase
    .from("datasets")
    .select("id", { count: "exact", head: true });

  if (countError) {
    console.error("Workspace dataset count failed:", countError);
  }

  return (
    <AppShell datasetCount={countError ? null : count ?? 0}>
      {children}
    </AppShell>
  );
}