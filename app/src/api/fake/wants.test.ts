import { describe, expect, it } from "vitest";
import type { ImportJob_Serialize as ImportJob } from "@/bindings";
import { createFakeCore } from "@/api/fake";

describe("simulated wishlist", () => {
  it("merges a target already wanted and refuses a change onto another want's", async () => {
    const core = createFakeCore();
    const added = await core.addWants([{ passcode: 14558127, quantity: 1, maxPriceCents: 3_000 }]);
    expect(added.merged).toBe(1);
    const ash = (await core.listWants("fr")).find((w) => w.passcode === 14558127);
    expect([ash?.quantity, ash?.maxPriceCents]).toEqual([3, 3_000]);

    const magician = (await core.listWants("fr")).find((w) => w.passcode === 46986414);
    await expect(
      core.updateWant(ash?.id ?? "", {
        passcode: 46986414,
        setCode: "lob",
        rarity: "ULTRA_RARE",
        quantity: 1,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION",
      fields: [{ path: "setCode", code: "taken", value: magician?.id }],
    });
    await expect(core.addWants([{ passcode: 1, quantity: 0 }])).rejects.toMatchObject({
      fields: [
        { path: "wants[0].passcode", code: "unknown_card" },
        { path: "wants[0].quantity", code: "min" },
      ],
    });
  });

  it("tells a want a price update brought under its maximum", async () => {
    const core = createFakeCore({ importStep: 1 });
    const before = (await core.listWants("fr")).find((w) => w.passcode === 14558127);
    expect([before?.below, before?.newlyBelow]).toEqual([false, false]);
    const job = await core.downloadPrices();
    await new Promise<ImportJob>((resolve) => {
      void core.onImportJobUpdated(
        (update) => update.id === job.id && update.status === "COMPLETED" && resolve(update),
      );
    });
    const after = (await core.listWants("fr")).find((w) => w.passcode === 14558127);
    expect([after?.below, after?.newlyBelow]).toEqual([true, true]);
    expect(after?.price?.previousTrendCents).toBe(before?.price?.trendCents);
  });
});
