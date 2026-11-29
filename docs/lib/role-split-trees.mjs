// Which trees the role-split suites grade.
//
// The CHANGE tree defaults to the checkout this file is in, so a suite run from a checkout grades that checkout
// (before the rebase they defaulted to a fixed folder, and a suite run from the rebased tree graded the old code).
// The BASE tree is a checkout of the DEPLOYED main. Since the role split was rebased onto new CRM rounds 5-6, that
// is 330b850 (live as 330b8502; it was a23a03c before). Its commit is checked, never assumed; a base that is not the deployed code would
// compare the change with a server that no longer runs anywhere.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEPLOYED = process.env.RSX_BASE_HEAD || "330b8502";

export function changeTree(envValue = process.env.RSX_TREE) {
  return path.resolve(envValue || path.join(HERE, "..", ".."));
}

export function headOf(tree) {
  try { return execFileSync("git", ["-C", tree, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return ""; }
}

export function baseTree(envValue = process.env.RSX_BASE) {
  const tree = path.resolve(envValue || "D:/r51-base");
  const head = headOf(tree);
  if (!head.startsWith(DEPLOYED)) {
    console.error(`BASE TREE ${tree} is at ${head || "(not a git checkout)"}, not the deployed ${DEPLOYED}. `
      + "Point RSX_BASE at a checkout of the deployed commit (or set RSX_BASE_HEAD to what is deployed).");
    process.exit(2);
  }
  return tree;
}
