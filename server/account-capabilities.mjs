import {
  accountHasCapability,
  resolveCapabilities,
  securityRankForAccount,
} from "../shared/company-role-model.mjs";

export function accountCanFromRoles(account, action, roles) {
  return accountHasCapability(account, action, roles);
}

export function hasGrantedCapabilityFromRoles(account, capability, roles) {
  return accountHasCapability(account, capability, roles);
}

export function accountHasNamedCapabilityFromRoles(account, capability, roles) {
  return capability === "resetPassword"
    ? hasGrantedCapabilityFromRoles(account, capability, roles)
    : accountCanFromRoles(account, capability, roles);
}

export { resolveCapabilities, securityRankForAccount };
