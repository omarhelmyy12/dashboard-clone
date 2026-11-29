// POSITIVE CONTROL for docs/r34-vacuous-row-sweep.mjs. Never executed — it is parsed.
//
// It carries one row of each kind and the sweep must sort them out UNAIDED: nothing here labels which
// is which, and the sweep is given no line numbers. A sweep that cannot find the planted row on this
// file has not demonstrated it could find one anywhere else, and a sweep that flags the sound row has
// demonstrated it would bury a real finding in noise.
//
// Both rows are written in the house style of the real harnesses — same helper, same shape of operands
// — so the discrimination has to come from the expressions, not from anything cosmetic.
let pass = 0, fail = 0;
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
}

const storeRoles = [{ key: "admin", actions: ["a", "b"] }, { key: "ceo", actions: ["a"] }];
const walked = storeRoles.map((r) => ({ key: r.key, count: (r.actions || []).length }));

// PLANTED — the two operands are the same expression, so this row is true for every possible input.
check(`every position was examined — the count asserted with the predicate`,
  { positions: storeRoles.length, examined: walked.length },
  { positions: storeRoles.length, examined: walked.length });

// SOUND — the expectation is derived from the store, the observation from the walk.
check(`every position was examined — the walk's keys compared against the store's own`,
  { keys: storeRoles.map((r) => r.key).sort() },
  { keys: walked.map((w) => w.key).sort() });
