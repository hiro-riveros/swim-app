"use client";

import { Loaded, PageHeader } from "@/components/common";
import { SkillsPanel, Summary, TimesPanel, WeeklyMeters } from "@/components/progress-view";
import { useProgress } from "@/lib/queries";
import { useSession } from "@/lib/session";

export default function MyProgressPage() {
  const query = useProgress(useSession().memberId);
  return (
    <>
      <PageHeader title="Mi progreso" />
      <Loaded query={query}>
        {(progress) => (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="lg:col-span-2">
              <Summary progress={progress} />
            </div>
            <TimesPanel trials={progress.trials} />
            <WeeklyMeters weekly={progress.weekly} />
            <div className="lg:col-span-2">
              <SkillsPanel progress={progress} />
            </div>
          </div>
        )}
      </Loaded>
    </>
  );
}
