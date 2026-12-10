import { describe, expect, it } from "vitest";
import { router } from "./router";

// A page that fails to load (a deploy landed, or the dev server went away) must
// end on our own error screen, which offers a reload — never on the router's
// built-in English «Hey developer» page. That only holds for routes under an
// errorElement, so every branch at the top has one.
describe("router error screens", () => {
  it("every top-level route has our error screen", () => {
    const missing = router.routes.filter((route) => !route.errorElement).map((route) => route.path ?? `(layout #${route.id})`);
    expect(missing).toEqual([]);
  });
});
