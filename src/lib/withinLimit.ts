/** What the work gives, or undefined when it fails or takes longer than `ms`. */
export async function withinLimit<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => (limit = setTimeout(() => resolve(undefined), ms)));
  try {
    return await Promise.race([work, late]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(limit);
  }
}
