import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import i18n from "../../i18n";
import { ErrorBoundary } from "./ErrorBoundary";

const told = vi.hoisted(() => [] as unknown[]);
vi.mock("../../lib/errorReport", () => ({ reportAppError: (error: unknown) => void told.push(error) }));

const open = (loader: () => never) => render(<RouterProvider router={createMemoryRouter([{ path: "/", element: <p>page</p>, errorElement: <ErrorBoundary />, loader, HydrateFallback: () => null }])} />);

beforeEach(async () => {
  await i18n.changeLanguage("en");
  told.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("a page that broke", () => {
  it("says so with a way home, and the error is reported once", async () => {
    const error = new TypeError("boom");
    open(() => {
      throw error;
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("errors.genericTitle"));
    expect(screen.getByRole("link", { name: i18n.t("errors.goHome") })).toHaveAttribute("href", "/");
    expect(told).toEqual([error]);
  });
});
