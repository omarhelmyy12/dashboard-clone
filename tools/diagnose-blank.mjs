// Blank page? Run this FIRST. It tells you which of two look-alike failures you have.
//
//   node tools/diagnose-blank.mjs <url>        e.g. node tools/diagnose-blank.mjs http://localhost:5175/
//
// ALWAYS PASS THE URL — read it off the page (`location.origin`) or the tab.
//
// THE NO-ARG MODE IS NOT USABLE IN THIS PROJECT. The default exists only as a guard rail: this
// project's dev server runs with `--host 0.0.0.0`, i.e. it binds ONE stack, so while the server is up
// the two loopback stacks ALWAYS differ — and a guessed address plus a split stack is, correctly,
// INDETERMINATE (exit 4). So no-arg will essentially always return INDETERMINATE here. That is the
// tool refusing to guess, not a malfunction: pass location.origin and it will adjudicate.
//
// If you test a different address than the browser uses, this tool is worthless — see SPLIT STACK.
//
// WHY THIS EXISTS
// A dead dev server and a genuine render crash (e.g. a Rules-of-Hooks violation) both present as
// "the app is blank". They are completely different problems — one is infrastructure, one is a real
// bug — and confusing them costs time in both directions:
//   * treating a dead server as a code bug  -> you hunt a phantom;
//   * treating a code bug as a dead server  -> you restart, see it "work", and SHIP THE BUG.
// This happened three times in one session (server died) and once for real (32aabe5 blanked the app
// via a Rules-of-Hooks violation). Both looked identical at a glance.
//
// THE DISCRIMINATOR (index.html decides it; all fingerprints MEASURED against real states)
// The shell carries `<title>Kozman Dashboard</title>` and `<div id="root"></div>`, and src/main.jsx
// mounts React INTO #root. Therefore, in the page AFTER A RELOAD:
//
//   SERVER DOWN   { shellLoaded: false, title: '',                 rootChildren: null }
//                 (the TAB LABEL falls back to the URL; document.title is "" — the label is browser
//                  chrome, not the DOM)
//   RENDER CRASH  { shellLoaded: true,  title: 'Kozman Dashboard', rootChildren: 0    }
//                 (this is why 32aabe5 showed the liquid-glass background but no nav: the background
//                  is CSS on <body> = shell, which loads with or without React)
//   HEALTHY       { shellLoaded: true,  title: 'Kozman Dashboard', rootChildren: 1    }
//
// ⚠️ A DEAD SERVER IS INVISIBLE UNTIL YOU RELOAD. Measured: with the server stopped, an already-open
// tab keeps rendering from memory and looks perfectly healthy. It only blanks on the NEXT reload —
// exactly how it masquerades as "my last edit broke the app".
//
// ⚠️ SPLIT STACK — why v1 of this tool was itself unreliable (Auditor catch)
// v1 hardcoded `http://localhost:5175/`. On Windows `localhost` resolves to **::1 first**
// (measured: dns.lookup('localhost', {all:true}) -> [::1, 127.0.0.1]), and vite's bind stack is NOT
// stable across runs — both observed in ONE session:
//     TCP [::1]:5175        LISTENING 23684     <- IPv6-only
//     TCP 127.0.0.1:5175    LISTENING 17328     <- IPv4-only
// and at that moment the browser could reach 127.0.0.1:5175 but NOT [::1]:5175. So a tool probing
// one stack while the browser uses the other reports "HEALTHY — debug your code" while the browser
// cannot reach the server at all: the INVERTED misdiagnosis, the most expensive kind.
// A tool that asserts on a different endpoint than the one that matters is not measuring the thing
// it claims to measure — the same error this whole diagnostic exists to prevent.
// So: this version probes BOTH stacks explicitly and reports any split instead of averaging over it.
import { execSync } from "node:child_process";

// Whether the caller TOLD us the browser's address, or we guessed. This distinction decides how much
// confidence a verdict may claim: a default is an assumption, and an assumption + a split stack is
// exactly how v1 lied. See the INDETERMINATE branch.
const explicitTarget = process.argv[2] != null;
const target = process.argv[2] || "http://localhost:5175/";
let port, hostname;
try { const u = new URL(target); port = u.port || "80"; hostname = u.hostname; }
catch { console.error(`Not a URL: ${target}`); process.exit(64); }

const line = (s = "") => console.log(s);
const box = (t) => { line(); line("=".repeat(t.length)); line(t); line("=".repeat(t.length)); };

const probe = async (url) => {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const body = await res.text();
    return { ok: true, status: res.status, hasRoot: /<div\s+id=["']root["']\s*>/.test(body), body };
  } catch (e) { return { ok: false, err: e.cause?.code || e.name || e.message }; }
};

// The address the browser uses, plus BOTH loopback stacks explicitly.
const asked = await probe(target);
const v4 = await probe(`http://127.0.0.1:${port}/`);
const v6 = await probe(`http://[::1]:${port}/`);

let listeners = "";
try { listeners = execSync(`netstat -ano | findstr LISTENING | findstr :${port}`, { encoding: "utf8" }).trim(); }
catch { listeners = "(no listener found on :" + port + ")"; }

const fmt = (n, r) => `  ${n.padEnd(24)} ${r.ok ? `OK ${r.status}${r.hasRoot ? " (shell ✓)" : " (NO #root!)"}` : `FAIL ${r.err}`}`;
line(`Target under test: ${target}   (hostname "${hostname}", port ${port})`);
line();
line("Reachability by stack:");
line(fmt(target, asked));
line(fmt(`http://127.0.0.1:${port}/`, v4));
line(fmt(`http://[::1]:${port}/`, v6));
line();
line("Listeners:");
line("  " + listeners.split("\n").map((s) => s.trim()).join("\n  "));

// A split is only a VERDICT when it is the cause — i.e. when the address the browser uses is the
// dead one. Vite here routinely binds one stack only (127.0.0.1-only observed as the default), so
// treating every split as an alarm would fire on every run, and a tool that always alarms is ignored
// — which recreates the very ambiguity this exists to remove. So: split-as-cause is loud;
// split-while-your-address-works is a footnote.
const split = v4.ok !== v6.ok;

if (!asked.ok && split) {
  box("VERDICT: SPLIT STACK — the browser's address is DOWN while the other stack is UP.");
  line(`  You asked about ${target} -> DOWN (${asked.err})`);
  line(`  IPv4 127.0.0.1:${port} -> ${v4.ok ? "UP" : "DOWN"}    IPv6 [::1]:${port} -> ${v6.ok ? "UP" : "DOWN"}`);
  line();
  line("  THIS IS INFRASTRUCTURE, NOT YOUR CODE — and it is the dangerous shape: a listener is alive");
  line("  on the OTHER stack, so a naive probe (or a tool that hardcodes `localhost`) reports");
  line("  \"healthy, go debug your code\" while the browser cannot reach the server at all.");
  line();
  line("  Fix: restart the dev server (preview_start \"worktree-5175\") so it re-binds, and if a stale");
  line("  process is squatting the other stack, kill it — the PID is in the Listeners block above.");
  process.exit(4);
}

// The residual hole the Auditor flagged, closed here. If the caller did NOT pass the browser's
// address, `target` is a GUESS (localhost) — and on a split stack a guess is worthless: node resolves
// ::1 first, so a stale IPv6 listener answers "200 OK" while a browser pinned to 127.0.0.1 sees
// nothing. v1 called that "healthy — debug your code". Downgrading the split to a footnote (my own
// first fix) re-opened exactly that hole for anyone who omits the argument. So: a split + a guessed
// address is INDETERMINATE, and the tool must say so instead of picking a side.
// Note the precondition: when the two stacks AGREE, the guess is safe — every address behaves alike,
// so the default stays quiet and usable. The alarm fires only when the guess can actually mislead.
if (split && !explicitTarget) {
  box("VERDICT: INDETERMINATE — you did not say which address the browser is on, and the stacks differ.");
  line(`  Probed the DEFAULT ${target} -> ${asked.ok ? "UP" : "DOWN"} (a guess, not the browser's address).`);
  line(`  IPv4 127.0.0.1:${port} -> ${v4.ok ? "UP" : "DOWN"}    IPv6 [::1]:${port} -> ${v6.ok ? "UP" : "DOWN"}`);
  line();
  line("  I cannot tell you whether this is your code or the server, because the answer depends on");
  line("  which stack the browser uses — and node and Chrome do not resolve `localhost` the same way.");
  line("  Guessing here is precisely how a stale listener on one stack gets reported as \"healthy\"");
  line("  while the browser cannot reach the server at all.");
  line();
  line("  Do this:");
  line("   1. In the page:  location.origin");
  line("   2. Re-run:       node tools/diagnose-blank.mjs <that-origin>/");
  process.exit(4);
}

if (!asked.ok) {
  box("VERDICT: SERVER DOWN — this is NOT a code bug");
  line(`  ${target} is unreachable (${asked.err}); both loopback stacks agree it is down.`);
  line();
  line("  A blank page here means nothing about your code — do NOT start debugging the app.");
  line("  Fix: restart via the Browser pane (preview_start, name \"worktree-5175\"), then reload.");
  line();
  line("  NOTE: the cause of these deaths is UNCONFIRMED. `vite build` against the served tree was");
  line("  the obvious suspect and was DISPROVEN by controlled test (server survived, same PID,");
  line("  twice). Do not 'fix' it by building elsewhere until something is actually reproduced.");
  process.exit(2);
}

if (!asked.hasRoot) {
  box(`VERDICT: SERVER UP but the shell is wrong — HTTP ${asked.status}, no #root`);
  line("  The server answered but did not return the expected index.html. Check the vite root/config.");
  process.exit(3);
}

box("VERDICT: SERVER IS HEALTHY on the address you tested — a blank page IS a real code bug.");
line(`  ${target} -> HTTP ${asked.status}, shell intact (#root ✓).`);
if (split) {
  line();
  line(`  ⚠️ Footnote, not your problem right now: the stacks differ (IPv4 ${v4.ok ? "UP" : "DOWN"}, IPv6 ${v6.ok ? "UP" : "DOWN"}).`);
  line("     The address you tested WORKS, so this verdict stands. But it only holds while the browser");
  line("     stays on that stack — Chrome and node do not resolve `localhost` identically. If the app");
  line("     blanks again, re-run with the browser's real location.origin BEFORE suspecting the code.");
}
line();
line("  The HTML shell is served correctly, so if the page is blank, React failed to mount or threw");
line("  while rendering. This is the 32aabe5 class. Do NOT restart the server and move on — a restart");
line("  will not fix it and you will ship the bug.");
line();
line("  Next steps, in order:");
line("   1. Read the browser console FIRST — in a FRESH TAB. A reload does NOT purge the MCP's");
line("      captured console buffer, so stale errors from earlier edits will mislead you.");
line("      A Rules-of-Hooks violation says: \"React has detected a change in the order of Hooks\".");
line("   2. Confirm it is a render failure, from inside the page, AFTER a reload:");
line();
line("        (() => {");
line("          const root = document.getElementById('root');");
line("          return {");
line("            origin:       location.origin,                    // re-run this tool with THIS url");
line("            shellLoaded:  !!root,                             // false => SERVER DOWN, not your code");
line("            title:        document.title,                     // ''    => SERVER DOWN (tab shows the URL)");
line("            rootChildren: root ? root.children.length : null, // 0 + shellLoaded => REACT CRASH");
line("          };");
line("        })()");
line();
line("      measured fingerprints:");
line("        SERVER DOWN  { shellLoaded: false, title: '',                 rootChildren: null }");
line("        RENDER CRASH { shellLoaded: true,  title: 'Kozman Dashboard', rootChildren: 0    }");
line("        HEALTHY      { shellLoaded: true,  title: 'Kozman Dashboard', rootChildren: 1    }");
line();
line("   3. If shellLoaded && rootChildren === 0 -> React threw. Hoist any hook above every early");
line("      return (that was 32aabe5: the actions useRef/useMemo sat below `if (loading) return`,");
line("      so the hook count changed when loading flipped and React unmounted the tree).");
line();
line("  Remember: `vite build` passing certifies NOTHING about render. Build is not the app.");
