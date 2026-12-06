import type { ImportJob_Serialize as ImportJob } from "@/bindings";

/** Completed stages count whole, the running one by its bar; skipped ones are left out. */
export function jobPercent(job: ImportJob): number {
  if (job.status === "COMPLETED") return 100;
  const stages = job.stages.filter((s) => s.status !== "SKIPPED");
  if (stages.length === 0) return 0;
  const done = stages.reduce(
    (sum, s) => sum + (s.status === "COMPLETED" ? 1 : s.total > 0 ? s.done / s.total : 0),
    0,
  );
  return (done / stages.length) * 100;
}
