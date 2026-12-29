/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

/** The words known in every language at once (vite.start.ts). */
declare module "virtual:names" {
  const names: Record<"en" | "el", { categories: Record<string, string>; business: { profit: string; loss: string } }>;
  export default names;
}
