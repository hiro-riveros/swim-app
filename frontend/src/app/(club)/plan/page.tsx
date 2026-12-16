"use client";

import { Loaded, PageHeader } from "@/components/common";
import { PlanPanel } from "@/components/progress-view";
import { useProgress } from "@/lib/queries";
import { useSession } from "@/lib/session";

export default function MyPlanPage() {
  const query = useProgress(useSession().memberId);
  return (
    <>
      <PageHeader title="Mi plan" />
      <Loaded query={query}>{({ plan }) => <PlanPanel plan={plan} detailed />}</Loaded>
    </>
  );
}
