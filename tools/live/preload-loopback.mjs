// LOOPBACK PRELOAD for a trial boot of server/index.js on a copy of the live stores. Loaded before the app with
//   node --import <absolute path of this file> server/index.js
// (Node 20.6 or later; on Linux a plain absolute path is a valid --import specifier, on Windows pass its file:// URL).
//
// Used by docs/switch-over-runbook.md B4 and B5 (the host trial, from $TOOLS) and by tools/rehearse-switch-over.mjs
// (every server it starts), which loads THIS file, not a copy of its text.
//
// Why: server/index.js (both builds) listens with a port only, which binds every interface. A trial boot runs on a
// copy of the live stores (password hashes, token hashes, names, emails), so it must not be reachable from the
// network. This module rebinds every TCP listen to 127.0.0.1 (a listen on a pipe, a file descriptor or a handle is
// left alone) and, for each listen it rebinds, prints what server.address() reports, on stdout:
//   [loopback] listen bound to <address>:<port> (asked: port only | host <h> | no port)
// That line is the check, not this comment: B4 and B5 require exactly one, for 127.0.0.1:5199, and the rehearsal
// grades one per boot before it sends any request. The [loopback] prefix is not in the runbook's SEL, so W6's
// comparison never selects it.
//
// If http.Server does not use net.Server's listen, the rebind would not be in force: it throws at load, and node
// exits before the app runs (no listen line). It changes nothing else, and it reads and writes no file.
import net from "node:net";
import http from "node:http";

const LOOPBACK = "127.0.0.1";
const original = net.Server.prototype.listen;
const isPort = (v) => typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v));

function loopbackListen(...args) {
  let asked = null;
  if (!args.length || typeof args[0] === "function") { asked = "no port"; args.unshift(0, LOOPBACK); }
  else if (isPort(args[0])) {
    if (typeof args[1] === "string") { asked = `host ${args[1]}`; args[1] = LOOPBACK; }
    else { asked = "port only"; args.splice(1, 0, LOOPBACK); }
  } else if (args[0] && typeof args[0] === "object" && "port" in args[0] && !("path" in args[0]) && !("fd" in args[0]) && !("handle" in args[0])) {
    asked = args[0].host ? `host ${args[0].host}` : "port only";
    args[0] = { ...args[0], host: LOOPBACK };
  }
  // Registered before the listen itself, so this line comes before any 'listening' handler the app adds (its own
  // "running on http" line included).
  if (asked !== null) this.once("listening", () => {
    const a = this.address();
    process.stdout.write(`[loopback] listen bound to ${a && typeof a === "object" ? `${a.address}:${a.port}` : String(a)} (asked: ${asked})\n`);
  });
  return original.apply(this, args);
}

net.Server.prototype.listen = loopbackListen;
if (http.Server.prototype.listen !== loopbackListen) {
  throw new Error("tools/live/preload-loopback.mjs: http.Server does not use net.Server's listen; the loopback bind is not in force");
}
