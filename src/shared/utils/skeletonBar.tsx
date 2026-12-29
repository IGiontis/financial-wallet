import { Skeleton } from "../components/Skeletons";

/** A word or a figure still to come: a bar as tall as the line of the text it stands in. */
export const bar = (width: number | string) => <Skeleton width={width} />;
