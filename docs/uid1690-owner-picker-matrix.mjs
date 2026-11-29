import assert from "node:assert/strict";
import { canEditProjectOwner } from "../src/lib/projectOwnerAccess.js";

// UID 1690: independent model of the server route:
// accountCan(assignEmployees) AND callerMayEditProject. The client helper is tested separately.
const capabilityRoles = new Set(["admin", "ceo", "coo", "manager"]);
const firmWideRoles = new Set(["admin", "ceo", "coo"]);

function serverMayEditProject({ roleKey, odooId, activeProject, projects }) {
  if (firmWideRoles.has(roleKey)) return true;
  const uid = Number(odooId);
  if (!Number.isFinite(uid) || !uid) return false;
  if (Number(activeProject.userId) === uid) return true;
  const ownedClientIds = new Set(
    projects.filter((project) => Number(project.userId) === uid).map((project) => Number(project.partnerId))
  );
  return ownedClientIds.has(Number(activeProject.partnerId));
}

function serverAuthorized(row) {
  return capabilityRoles.has(row.roleKey) && serverMayEditProject({ ...row, projects: fixtures });
}

const ownedAcme = { id: 101, userId: 7, partnerId: 501 };
const sameClientForeign = { id: 102, userId: 8, partnerId: 501 };
const foreignClient = { id: 103, userId: 8, partnerId: 502 };
const fixtures = [ownedAcme, sameClientForeign, foreignClient];
const rows = [
  { name: "owner manager", roleKey: "manager", odooId: 7, activeProject: ownedAcme, visible: true },
  { name: "manager over owned client's visible foreign project", roleKey: "manager", odooId: 7, activeProject: sameClientForeign, visible: true },
  { name: "manager visible foreign client", roleKey: "manager", odooId: 7, activeProject: foreignClient, visible: true },
  { name: "manager non-visible project", roleKey: "manager", odooId: 7, activeProject: foreignClient, visible: false },
  { name: "admin foreign project", roleKey: "admin", odooId: 99, activeProject: foreignClient, visible: true },
  { name: "ceo foreign project", roleKey: "ceo", odooId: 99, activeProject: foreignClient, visible: true },
  { name: "coo foreign project", roleKey: "coo", odooId: 99, activeProject: foreignClient, visible: true },
  { name: "employee owning project without capability", roleKey: "employee", odooId: 7, activeProject: ownedAcme, visible: true },
];

let passed = 0;
for (const row of rows) {
  const server = row.visible && serverAuthorized(row);
  const client = row.visible && canEditProjectOwner({
    roleKey: row.roleKey,
    odooId: row.odooId,
    canAssignEmployees: capabilityRoles.has(row.roleKey),
    projects: fixtures,
    activeProject: row.activeProject,
  });
  assert.equal(client, server, `${row.name}: client/server owner-picker decision diverged`);
  passed += 1;
}

// Explicit regression: the old client gate showed this visible, different-client project to a manager.
assert.equal(
  canEditProjectOwner({ roleKey: "manager", odooId: 7, canAssignEmployees: true, projects: fixtures, activeProject: foreignClient }),
  false,
  "manager must not see Owner picker for a visible project outside authority"
);
const oldCapabilityOnlyGate = true; // manager held assignEmployees, regardless of project authority
assert.notEqual(
  oldCapabilityOnlyGate,
  serverAuthorized({ roleKey: "manager", odooId: 7, activeProject: foreignClient, projects: fixtures }),
  "old capability-only gate must disagree on a visible foreign-client project"
);
assert.equal(serverAuthorized({ roleKey: "manager", odooId: 7, activeProject: foreignClient, projects: fixtures }), false);

console.log(`UID 1690 owner-picker matrix: ${passed}/${rows.length} rows pass; client/server invariant holds`);
