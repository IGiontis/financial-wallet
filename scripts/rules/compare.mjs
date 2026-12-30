// Whether `console-copy.rules` is still what the Firebase console has: copy the rules there (Firestore → Rules, select all,
// copy), then `npm run rules:compare`. A file's path may be given in place of the clipboard. Writes nothing.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const clipboard = () => {
  if (process.platform === "darwin") return execFileSync("pbpaste", { encoding: "utf8" });
  if (process.platform !== "win32") return execFileSync("xclip", ["-selection", "clipboard", "-o"], { encoding: "utf8" });
  // In base64: the console's own code page would spoil the Greek of the comments.
  const command = "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((Get-Clipboard -Raw)))";
  return Buffer.from(execFileSync("powershell", ["-NoProfile", "-Command", command], { encoding: "utf8" }), "base64").toString("utf8");
};

/** What counts: comments, blank lines and spacing do not. */
const lines = (text) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/\/\/.*$/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);

const live = lines(process.argv[2] ? readFileSync(process.argv[2], "utf8") : clipboard());
const copy = lines(readFileSync(fileURLToPath(new URL("./console-copy.rules", import.meta.url)), "utf8"));

if (!live.some((line) => line.startsWith("service cloud.firestore"))) {
  console.error("Δεν βρήκα κανόνες. Αντίγραψέ τους πρώτα από την κονσόλα: Firestore → Rules, επιλογή όλων, αντιγραφή.");
  process.exit(2);
}
if (live.join("\n") === copy.join("\n")) {
  console.log("✓ Ίδιοι: το αντίγραφο του project είναι ό,τι έχει η κονσόλα.");
  process.exit(0);
}
const at = live.findIndex((line, i) => line !== copy[i]);
const from = at === -1 ? live.length : at;
console.error(`✗ Διαφέρουν. Πρώτη διαφορά:\n  κονσόλα:   ${live[from] ?? "(τέλος)"}\n  αντίγραφο: ${copy[from] ?? "(τέλος)"}`);
process.exit(1);
