// UID 1690 — client mirror of the server's project-owner mutation authority.
//
// The server still decides the write. This helper only prevents the Owner picker from appearing
// where the server's accountCan(assignEmployees) + callerMayEditProject gate would refuse it.
export function canEditProjectOwner({ roleKey, odooId, canAssignEmployees, projects = [], activeProject }) {
  if (!canAssignEmployees || !activeProject) return false;
  if (["admin", "ceo", "coo"].includes(String(roleKey || "").trim().toLowerCase())) return true;

  const uid = Number(odooId);
  if (!Number.isFinite(uid) || !uid) return false;
  if (Number(activeProject.userId) === uid) return true;

  // This mirrors callerAuthorityScope: the server derives manager client authority only from
  // clients of projects the caller owns, never from arbitrary visible/assigned projects.
  const ownedClientIds = new Set(
    projects
      .filter((project) => Number(project.userId) === uid)
      .map((project) => Number(project.partnerId))
      .filter((partnerId) => Number.isFinite(partnerId) && partnerId > 0)
  );
  return ownedClientIds.has(Number(activeProject.partnerId));
}
