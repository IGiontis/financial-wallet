/**
 * A phone, or the app installed on one: there a file goes through the share sheet, as a download may land nowhere the reader finds,
 * and an installed app on iOS ignores `window.print()`.
 */
export const onPhone = () =>
  typeof window !== "undefined" &&
  (!!window.matchMedia?.("(pointer: coarse)").matches || !!window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

/**
 * Hands a file over: `share`, to the share sheet where the device has one for its kind; else a download. "cancelled" when the
 * sheet was closed. Throws a NotAllowedError when the sheet wants a fresh tap: the caller then offers one.
 */
export async function deliverFile(blob: Blob, fileName: string, title: string, share = true): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = share && typeof File !== "undefined" ? new File([blob], fileName, { type: blob.type }) : undefined;
  if (file && typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (error) {
      if ((error as DOMException)?.name === "AbortError") return "cancelled";
      if ((error as DOMException)?.name === "NotAllowedError") throw error;
      // Anything else: fall through to a plain download.
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Long enough for the download to have started from it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "downloaded";
}
