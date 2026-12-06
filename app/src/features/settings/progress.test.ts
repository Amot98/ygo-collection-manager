import type { ImportJob_Serialize as ImportJob, StageProgress_Serialize as Stage } from "@/bindings";
import { jobPercent } from "@/features/settings/progress";

const stage = (status: Stage["status"], done = 0, total = 0): Stage => ({
  stage: "SETS",
  status,
  startedAt: null,
  finishedAt: null,
  done,
  total,
  counts: {},
});
const job = (status: ImportJob["status"], stages: Stage[]) => ({ status, stages }) as ImportJob;

describe("import progress", () => {
  it("counts finished stages whole and the running one by its bar", () => {
    expect(
      jobPercent(
        job("RUNNING", [stage("COMPLETED"), stage("RUNNING", 50, 100), stage("PENDING"), stage("PENDING")]),
      ),
    ).toBe(37.5);
  });

  it("leaves skipped stages out", () => {
    expect(jobPercent(job("RUNNING", [stage("COMPLETED"), stage("SKIPPED")]))).toBe(100);
  });

  it("is full when the job completed", () => {
    expect(jobPercent(job("COMPLETED", []))).toBe(100);
    expect(jobPercent(job("PENDING", []))).toBe(0);
  });
});
