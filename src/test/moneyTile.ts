import { screen } from "@testing-library/react";

/** The figure tile (`MoneyTile`) with this label. */
export const tileOf = (label: string) => screen.getByText(label, { selector: "[class*=_label_]" }).closest<HTMLElement>("[class*=_tile_]")!;
/** Its figure, as printed. */
export const tileFigure = (label: string) => tileOf(label).children[1].textContent!;
/** What its colour says: money in, money out, or neither. */
export const tileTone = (label: string) => tileOf(label).className.match(/_(income|expense)_/)?.[1];
