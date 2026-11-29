import { accountHasNamedCapabilityFromRoles } from "./account-capabilities.mjs";
import { randomUUID } from "node:crypto";

const AUTHORITY_CLASSES = Object.freeze(["capability", "ownership", "public", "unbuilt"]);
const freezeStrings = (values) => Object.freeze([...values]);

const normalizeCapabilities = (value) => {
  const names = Array.isArray(value) ? value : [value];
  if (!names.length || names.some((name) => typeof name !== "string" || !name.length || name.trim() !== name)) {
    throw new TypeError("Capability policies require exact non-empty capability names.");
  }
  return freezeStrings(new Set(names));
};

function nexoraReleaseResponse(message) {
  const normalized = message.toLowerCase();
  const topic = /delayed|contract/.test(normalized) ? "delayed contracts"
    : /audit|risk|flag/.test(normalized) ? "audit risks"
      : /document|missing/.test(normalized) ? "missing documents"
        : /performance|client/.test(normalized) ? "client performance"
          : null;
  const answer = topic
    ? `I don't have live data for ${topic} yet — Nexora isn't connected to a data source.`
    : "I can help with audit risks, delayed contracts, missing documents, and client performance once I'm connected to a live data source. I have no data to report right now.";
  const bullets = Object.freeze([]);
  const sources = Object.freeze([]);
  return Object.freeze({
    id: `ai-${Date.now()}-${randomUUID()}`,
    role: "assistant",
    createdAt: new Date().toISOString(),
    intent: topic ? topic.replace(/\s+/g, "_") : "overview",
    answer,
    bullets,
    sources,
    text: `${answer}\nNone detected.`,
  });
}

export function createRouteAuthorityRegistry({ rolesProvider }) {
  if (typeof rolesProvider !== "function") throw new TypeError("A role-record provider is required.");

  // Registry-local identity is the authenticity boundary. Nothing capable of minting or copying this
  // identity leaves this closure, and a policy from another registry therefore cannot authenticate.
  const policyIdentity = new WeakSet();
  const policies = new Map();
  const wrappers = new WeakMap();
  const fixedUnbuiltHandlers = new WeakMap();
  const duplicateDeclarations = [];
  const invalidDeclarations = [];
  let defined = false;

  function freezePolicy(authorityClass, fields = {}) {
    const policy = Object.freeze({ authorityClass, ...fields });
    policyIdentity.add(policy);
    return policy;
  }

  const policyFactory = Object.freeze({
    capability(capabilities, error = "You do not have permission to perform this action.", ownership = null) {
      if (ownership !== null && typeof ownership !== "function") throw new TypeError("Capability ownership must be a function.");
      return freezePolicy("capability", { capabilities: normalizeCapabilities(capabilities), error, ownership });
    },
    ownership(decide) {
      if (typeof decide !== "function") throw new TypeError("Ownership policies require a decision function.");
      return freezePolicy("ownership", { decide });
    },
    public() { return freezePolicy("public"); },
    unbuilt() { return freezePolicy("unbuilt"); },
  });

  function define(entries) {
    if (defined) throw new Error("Route authority specification is already defined.");
    if (!Array.isArray(entries)) throw new TypeError("Route authority declarations must be an ordered entry list.");
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      if (!Array.isArray(entry) || entry.length !== 2) {
        invalidDeclarations.push(Object.freeze({ index, key: null, reason: "entry-shape" }));
        continue;
      }
      const [key, policy] = entry;
      if (typeof key !== "string" || !/^(POST|PUT|PATCH|DELETE) \/\S*$/.test(key)) {
        invalidDeclarations.push(Object.freeze({ index, key: typeof key === "string" ? key : null, reason: "route-key" }));
        continue;
      }
      if (!policyIdentity.has(policy)) {
        invalidDeclarations.push(Object.freeze({ index, key, reason: "foreign-or-forged-policy" }));
        continue;
      }
      if (policies.has(key)) {
        duplicateDeclarations.push(Object.freeze({ key, firstIndex: entries.findIndex((row) => row?.[0] === key), duplicateIndex: index }));
        continue;
      }
      policies.set(key, policy);
    }
    defined = true;
    return Object.freeze(Object.fromEntries([...policies].map(([key, policy]) => [key, Object.freeze({
      authorityClass: policy.authorityClass,
      capabilities: policy.capabilities || freezeStrings([]),
    })])));
  }

  function accountHoldsCapability(account, capability) {
    return accountHasNamedCapabilityFromRoles(account, capability, rolesProvider());
  }

  async function decideOwnership(decide, req, res) {
    const decision = await decide(req, res);
    if (decision === true) return true;
    if (res.headersSent || decision?.handled) return false;
    res.status(decision?.status || 403).json({ error: decision?.error || "You are not authorized to change this record." });
    return false;
  }

  function wrap(key, effectfulHandler) {
    const policy = policies.get(key);
    if (!policyIdentity.has(policy) || policy.authorityClass === "unbuilt" || typeof effectfulHandler !== "function") {
      throw new TypeError(`Cannot bind route authority for ${key}.`);
    }
    const wrapped = async function routeAuthorityBoundary(req, res, next) {
      try {
        if (policy.authorityClass === "capability") {
          if (policy.ownership && !(await decideOwnership(policy.ownership, req, res))) return;
          if (!policy.capabilities.some((capability) => accountHoldsCapability(req.account, capability))) {
            res.status(403).json({ error: policy.error });
            return;
          }
        } else if (policy.authorityClass === "ownership" && !(await decideOwnership(policy.decide, req, res))) {
          return;
        }
        return await effectfulHandler(req, res, next);
      } catch (error) {
        return next(error);
      }
    };
    wrappers.set(wrapped, policy);
    return wrapped;
  }

  function fixedUnbuiltHandler(key, response) {
    if (typeof key !== "string") throw new TypeError("A fixed unbuilt response requires an exact route key.");
    if (response?.contract === "nexora-ai-release-v1") {
      if (Object.keys(response).length !== 1) throw new TypeError("The Nexora unbuilt contract accepts no executable configuration.");
      const handler = function fixedUnbuiltRoute(req, res) {
        const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
        if (!message) {
          res.status(400).json({ error: "Message is required." });
          return;
        }
        res.status(200).json(nexoraReleaseResponse(message));
      };
      fixedUnbuiltHandlers.set(handler, key);
      return handler;
    }
    if (!response || !Number.isInteger(response.status)
        || response.status < 100 || response.status > 599
        || !Object.prototype.hasOwnProperty.call(response, "body")) {
      throw new TypeError("A fixed unbuilt response requires an exact key, status, and body.");
    }
    const frozenBody = Object.freeze(structuredClone(response.body));
    const handler = function fixedUnbuiltRoute(_req, res) {
      res.status(response.status).json(frozenBody);
    };
    fixedUnbuiltHandlers.set(handler, key);
    return handler;
  }

  function install(routeLayers) {
    if (!defined) throw new Error("Route authority specification has not been defined.");
    const routeKeys = new Set(routeLayers.keys());
    const installedKeys = new Set();
    const disagreements = [];
    const routeWithoutDeclaration = [];

    // An invalid/duplicate declaration makes the whole structure unavailable. Do not install a
    // partial set that could be mistaken for a ready authority census.
    const declarationIntegrity = duplicateDeclarations.length === 0 && invalidDeclarations.length === 0;
    if (declarationIntegrity) {
      for (const [key, layers] of routeLayers) {
        const policy = policies.get(key);
        if (!policy) { routeWithoutDeclaration.push(key); continue; }
        if (!Array.isArray(layers) || !layers.length) {
          disagreements.push(Object.freeze({ route: key, reason: "handler-missing" }));
          continue;
        }
        const layer = layers[0];
        if (policy.authorityClass === "unbuilt") {
          if (layers.length !== 1 || fixedUnbuiltHandlers.get(layer.handle) !== key) {
            disagreements.push(Object.freeze({ route: key, reason: "fixed-unbuilt-handler-required" }));
          } else {
            wrappers.set(layer.handle, policy);
            installedKeys.add(key);
          }
          continue;
        }
        layer.handle = wrap(key, layer.handle);
        installedKeys.add(key);
      }
    }

    const declarationKeys = new Set(policies.keys());
    const declarationWithoutRoute = [...declarationKeys].filter((key) => !routeKeys.has(key));
    return Object.freeze({
      total: routeKeys.size,
      declared: declarationKeys.size,
      routeKeys: freezeStrings(routeKeys),
      declarationKeys: freezeStrings(declarationKeys),
      installedKeys: freezeStrings(installedKeys),
      routeWithoutDeclaration: freezeStrings(routeWithoutDeclaration),
      declarationWithoutRoute: freezeStrings(declarationWithoutRoute),
      duplicateDeclarations: Object.freeze([...duplicateDeclarations]),
      invalidDeclarations: Object.freeze([...invalidDeclarations]),
      disagreements: Object.freeze(disagreements),
    });
  }

  function inspect(key, handlers) {
    const expected = policies.get(key);
    if (!policyIdentity.has(expected)) return Object.freeze({ authentic: false, reason: "declaration-missing" });
    if (!Array.isArray(handlers) || !handlers.length) return Object.freeze({ authentic: false, reason: "handler-missing" });
    const actual = wrappers.get(handlers[0]?.handle);
    if (actual !== expected) return Object.freeze({ authentic: false, reason: "wrapper-policy-mismatch" });
    if (expected.authorityClass === "unbuilt" && handlers.length !== 1) {
      return Object.freeze({ authentic: false, reason: "fixed-unbuilt-handler-required" });
    }
    return Object.freeze({ authentic: true, authorityClass: expected.authorityClass,
      capabilities: expected.capabilities || freezeStrings([]) });
  }

  return Object.freeze({ AUTHORITY_CLASSES, policy: policyFactory, define, install, inspect, fixedUnbuiltHandler });
}
