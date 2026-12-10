/**
 * The simulated scan folder (« Photos à valider »): the photos are given, already read or still
 * being read; `retry` reads a photo again after a moment and tells the listeners, as the core's
 * `scanInboxUpdated` event does.
 */
import type { ScanInbox_Serialize as ScanInbox, ScanPhoto_Serialize as ScanPhoto } from "@/bindings";
import { CoreError } from "@/api/core";

/** Where Windows mirrors a linked phone's camera, as the core finds it. */
export const PHONE_CAMERA = "C:\\Users\\demo\\CrossDevice\\Pixel 8 Pro\\storage\\DCIM\\Camera";

const photo = (name: string, rest: Omit<ScanPhoto, "name" | "path" | "detectedAt">): ScanPhoto => ({
  name,
  path: `${PHONE_CAMERA}\\${name}`,
  detectedAt: "2026-12-10T12:29:34.000000Z",
  ...rest,
});

/** `scan-inbox`: a card read by its code, one by its name (set to choose), a photo without a card. */
export const SAMPLE_SCAN_PHOTOS: ScanPhoto[] = [
  photo("PXL_20261210_122609822.jpg", {
    status: "RECOGNIZED",
    recognition: {
      cards: [
        {
          passcode: 46986414,
          name: "Magicien Sombre",
          foundBy: "CODE",
          language: "FR",
          set: "LOB",
          number: "005",
        },
      ],
      firstEdition: true,
    },
    error: null,
  }),
  photo("PXL_20261210_122612640.jpg", {
    status: "RECOGNIZED",
    recognition: {
      cards: [
        {
          passcode: 38033121,
          name: "Magicienne des Ténèbres",
          foundBy: "NAME",
          language: "FR",
          set: null,
          number: null,
        },
        {
          passcode: 46986414,
          name: "Magicien Sombre",
          foundBy: "NAME",
          language: "FR",
          set: null,
          number: null,
        },
      ],
      firstEdition: false,
    },
    error: null,
  }),
  photo("PXL_20261210_122620111.jpg", {
    status: "RECOGNIZED",
    recognition: { cards: [], firstEdition: false },
    error: null,
  }),
  photo("PXL_20261210_122631000.jpg", { status: "READING", recognition: null, error: null }),
];

export class FakeScan {
  private photos: ScanPhoto[];
  private listeners = new Set<() => void>();

  constructor(
    private readonly dir: () => string | null,
    photos: ScanPhoto[] = [],
  ) {
    this.photos = photos;
  }

  inbox(): ScanInbox {
    const dir = this.dir();
    return { dir, suggestedDir: dir ? null : PHONE_CAMERA, photos: dir ? this.photos : [] };
  }

  /** A folder chosen again starts from its next photos. */
  reset() {
    this.photos = [];
  }

  settle(name: string) {
    if (!this.photos.some((p) => p.name === name))
      throw new CoreError({ code: "NOT_FOUND", message: "This photo is not waiting", fields: [] });
    this.photos = this.photos.filter((p) => p.name !== name);
  }

  retry(name: string) {
    if (!this.photos.some((p) => p.name === name))
      throw new CoreError({ code: "NOT_FOUND", message: "This photo is not waiting", fields: [] });
    this.photos = this.photos.map((p) =>
      p.name === name ? { ...p, status: "READING", recognition: null, error: null } : p,
    );
    setTimeout(() => {
      this.photos = this.photos.map((p) =>
        p.name === name ? { ...p, status: "RECOGNIZED", recognition: { cards: [], firstEdition: false } } : p,
      );
      for (const listener of this.listeners) listener();
    }, 300);
  }

  listen(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
