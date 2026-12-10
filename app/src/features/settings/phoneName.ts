/** `…\CrossDevice\Pixel 8 Pro\storage\DCIM\Camera` → `Pixel 8 Pro`: the phone Windows named the folder after. */
export function phoneName(dir: string): string {
  const parts = dir.split(/[\\/]/);
  const index = parts.findIndex((p) => p === "CrossDevice");
  return (index >= 0 ? parts[index + 1] : undefined) ?? dir;
}
