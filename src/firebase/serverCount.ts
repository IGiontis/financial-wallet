import { getCountFromServer, type Query } from "./firestoreApi";
import { meterRead } from "../lib/readMeter";
import { withinLimit } from "../lib/withinLimit";

/** A list on screen may be waiting for it. */
const COUNT_LIMIT_MS = 3000;

/** How many documents the server counts, for a read per 1.000 of them; undefined when it does not answer in time. */
export async function countOnServer(of: Query, name: string): Promise<number | undefined> {
  const ask = async () => (await getCountFromServer(of)).data().count;
  const count = await withinLimit(ask(), COUNT_LIMIT_MS);
  if (count !== undefined) meterRead(`${name} (count)`, Math.ceil(count / 1000), false);
  return count;
}
