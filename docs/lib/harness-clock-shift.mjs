// A clock-shift PRELOAD for harnesses that boot server/index.js: `node --import <this file's URL> server/index.js`
// with HARNESS_NOW=<ISO instant> in the child's environment. Without HARNESS_NOW it does nothing.
//
// It replaces globalThis.Date, before the server's first import, with a Proxy of the real Date whose wall clock
// starts at HARNESS_NOW and runs forward at the real rate: `new Date()`, `Date.now()` and `Date()` read the
// shifted instant; `new Date(anything)`, Date.UTC and Date.parse are the real ones; `x instanceof Date` and
// Date.prototype are unchanged. Timers (setTimeout/setInterval) run on the real monotonic clock, so a job
// scheduled "at 09:00 local" is scheduled that far from the shifted now. Used by docs/auto-monthly-october-cycle.mjs
// with TZ=UTC. It prints one line so the harness can prove the shift took.
const target = process.env.HARNESS_NOW;
if (target) {
  const RealDate = globalThis.Date;
  const at = RealDate.parse(target);
  if (!Number.isFinite(at)) throw new Error(`[harness-clock] HARNESS_NOW is not an instant: ${JSON.stringify(target)}`);
  const offset = at - RealDate.now();
  const shiftedNow = () => RealDate.now() + offset;
  const ShiftedDate = new Proxy(RealDate, {
    construct(real, args, newTarget) { return Reflect.construct(real, args.length ? args : [shiftedNow()], newTarget); },
    apply() { return new RealDate(shiftedNow()).toString(); },
    get(real, prop) { return prop === "now" ? shiftedNow : Reflect.get(real, prop, real); },
  });
  globalThis.Date = ShiftedDate;
  console.log(`[harness-clock] now=${new ShiftedDate().toISOString()} (shifted ${offset >= 0 ? "+" : ""}${offset} ms; TZ=${process.env.TZ || "(unset)"})`);
}
