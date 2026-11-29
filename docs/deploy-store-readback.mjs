// R-35 — cross-platform read-back of every top-level JSON store.
//
// This is the same check as deploy-store-readback.sh, expressed in Node so the regression harness does
// not depend on a shell being installed or on Windows resolving `bash` to a blocked system shim.
import fs from "node:fs";
import path from "node:path";

const usage = () => {
  console.error("usage: node docs/deploy-store-readback.mjs verify <DATA_DIR>");
  console.error("       node docs/deploy-store-readback.mjs compare <DATA_DIR> <BACKUP_DIR>");
  console.error("       node docs/deploy-store-readback.mjs deployed <APP_DIR> <DATA_DIR> <BACKUP_DIR>");
  process.exitCode = 2;
};

const storesIn = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
  .map((entry) => entry.name)
  .sort();

const parseStore = (file) => {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (value === null || typeof value !== "object") {
      return { ok: false, reason: `top level is ${value === null ? "null" : typeof value}, expected an object or array` };
    }
    return { ok: true, count: Array.isArray(value) ? value.length : Object.keys(value).length };
  } catch (error) {
    return { ok: false, reason: String(error.message).split("\n")[0] };
  }
};

const failLook = (message) => {
  console.error(`COULD NOT LOOK — ${message}`);
  process.exitCode = 3;
};

const verify = (dir, label = dir) => {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { failLook(`${dir} is not a directory`); return 3; }
  const names = storesIn(dir);
  if (!names.length) { failLook(`no *.json in ${dir}. An empty verification is not a clean one.`); return 3; }
  let bad = 0;
  for (const name of names) {
    const result = parseStore(path.join(dir, name));
    if (result.ok) console.log(`  ok    ${name.padEnd(28)} ${result.count} record(s)`);
    else { bad += 1; console.log(`  FAIL  ${name.padEnd(28)} ${result.reason}`); }
  }
  console.log(`  ${names.length - bad} of ${names.length} store(s) read back in ${label}`);
  return bad ? 1 : 0;
};

const compare = (src, dst) => {
  if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) { failLook(`${src} is not a directory`); return 3; }
  if (!fs.existsSync(dst) || !fs.statSync(dst).isDirectory()) { failLook(`${dst} is not a directory`); return 3; }
  const names = storesIn(src);
  if (!names.length) { failLook(`no *.json in ${src}. An empty comparison is not a clean one.`); return 3; }
  let bad = 0;
  for (const name of names) {
    const source = path.join(src, name);
    const backup = path.join(dst, name);
    if (!fs.existsSync(backup)) { bad += 1; console.log(`  FAIL  ${name.padEnd(28)} not in the rollback copy at all`); continue; }
    const left = fs.readFileSync(source);
    const right = fs.readFileSync(backup);
    if (!left.equals(right)) {
      bad += 1;
      console.log(`  FAIL  ${name.padEnd(28)} copy differs (${left.length} vs ${right.length} bytes)`);
    } else console.log(`  ok    ${name.padEnd(28)} identical in the copy`);
  }
  for (const name of storesIn(dst)) if (!names.includes(name)) console.log(`  note  ${name.padEnd(28)} in the copy but not in ${src}`);
  console.log(`  ${names.length - bad} of ${names.length} store(s) match the copy in ${dst}`);
  return bad ? 1 : 0;
};

const deployed = (appDir, dataDir, backupDir) => {
  let bad = 0;
  if (!fs.existsSync(appDir) || !fs.statSync(appDir).isDirectory()) {
    console.error(`COULD NOT LOOK — deployed app tree ${appDir} is not a directory`);
    bad = 3;
  } else {
    for (const rel of ["server/index.js", "dist/index.html"]) {
      const file = path.join(appDir, rel);
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        console.error(`  FAIL  deployed app tree missing ${rel}`);
        bad = Math.max(bad, 1);
      } else console.log(`  ok    deployed app tree has ${rel}`);
    }
  }
  const dataResult = verify(dataDir, `deployed DATA_DIR ${dataDir}`);
  const backupResult = verify(backupDir, `rollback backup ${backupDir}`);
  bad = Math.max(bad, dataResult, backupResult);

  const dataNotifications = path.join(dataDir, "notifications.json");
  const backupNotifications = path.join(backupDir, "notifications.json");
  for (const [label, file] of [["deployed notifications.json", dataNotifications], ["backup notifications.json", backupNotifications]]) {
    if (!fs.existsSync(file)) {
      console.log(`  FAIL  ${label.padEnd(28)} missing`);
      bad = Math.max(bad, 1);
      continue;
    }
    const result = parseStore(file);
    if (!result.ok || !Array.isArray(JSON.parse(fs.readFileSync(file, "utf8")))) {
      console.log(`  FAIL  ${label.padEnd(28)} ${result.ok ? "top level is not an array" : result.reason}`);
      bad = Math.max(bad, 1);
    } else console.log(`  ok    ${label.padEnd(28)} ${result.count} notification record(s) read back`);
  }
  console.log(bad ? "DEPLOYED READ-BACK: FAIL" : "DEPLOYED READ-BACK: PASS");
  return bad;
};

const [command, ...args] = process.argv.slice(2);
if (command === "verify" && args.length === 1) process.exitCode = verify(args[0]);
else if (command === "compare" && args.length === 2) process.exitCode = compare(args[0], args[1]);
else if (command === "deployed" && args.length === 3) process.exitCode = deployed(args[0], args[1], args[2]);
else usage();
