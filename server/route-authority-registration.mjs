// UID 1620 trusted registration adapter. It installs wrappers and measures only immutable router and
// registry structure. It never invokes a capability resolver, ownership predicate, route handler, or
// business/audit/filesystem/Odoo function.
const frozen = (values) => Object.freeze([...new Set(values)]);

export function installAndMeasureRouteAuthority({ registry, routeLayers, duplicateRoutes = [] }) {
  if (!registry || typeof registry.install !== "function" || typeof registry.inspect !== "function") {
    throw new TypeError("A route-authority registry is required.");
  }
  if (!(routeLayers instanceof Map) || !Array.isArray(duplicateRoutes)) {
    throw new TypeError("Exact router layers and duplicate-route evidence are required.");
  }

  const installation = registry.install(routeLayers);
  const classByRoute = Object.create(null);
  const disagreements = [...installation.disagreements];
  const measuredKeys = new Set();
  for (const [key, layers] of routeLayers) {
    const result = registry.inspect(key, layers);
    measuredKeys.add(key);
    classByRoute[key] = result.authentic ? result.authorityClass : null;
    if (!result.authentic && !disagreements.some((row) => row.route === key)) {
      disagreements.push(Object.freeze({ route: key, reason: result.reason }));
    }
  }

  const routeKeys = new Set(installation.routeKeys);
  const declarationKeys = new Set(installation.declarationKeys);
  const installedKeys = new Set(installation.installedKeys);
  const difference = (left, right) => [...left].filter((key) => !right.has(key));
  const completeness = Object.freeze({
    routeWithoutDeclaration: frozen(difference(routeKeys, declarationKeys)),
    declarationWithoutRoute: frozen(difference(declarationKeys, routeKeys)),
    routeWithoutMeasurement: frozen(difference(routeKeys, measuredKeys)),
    measurementWithoutRoute: frozen(difference(measuredKeys, routeKeys)),
    declarationWithoutInstalledBoundary: frozen(difference(declarationKeys, installedKeys)),
    installedBoundaryWithoutDeclaration: frozen(difference(installedKeys, declarationKeys)),
  });
  const incompleteKeys = frozen([
    ...completeness.routeWithoutDeclaration,
    ...completeness.declarationWithoutRoute,
    ...completeness.routeWithoutMeasurement,
    ...completeness.measurementWithoutRoute,
    ...completeness.declarationWithoutInstalledBoundary,
    ...completeness.installedBoundaryWithoutDeclaration,
  ]);
  const duplicateDeclarationKeys = frozen(installation.duplicateDeclarations.map((row) => row.key));
  const invalidDeclarationKeys = frozen(installation.invalidDeclarations.map((row) => row.key).filter(Boolean));
  const available = Object.values(completeness).every((rows) => rows.length === 0)
    && duplicateRoutes.length === 0
    && installation.duplicateDeclarations.length === 0
    && installation.invalidDeclarations.length === 0
    && disagreements.length === 0;

  return Object.freeze({
    available,
    code: available ? "ROUTE_AUTHORITY_CLASS_READY" : "ROUTE_AUTHORITY_CLASS_MEASUREMENT_FAILED",
    globalFailure: !available,
    classByRoute: Object.freeze(classByRoute),
    measuredKeys: frozen(measuredKeys),
    completeness,
    incompleteKeys,
    disagreements: Object.freeze(disagreements),
    disagreementKeys: frozen(disagreements.map((row) => row.route)),
    duplicateDeclarations: installation.duplicateDeclarations,
    duplicateDeclarationKeys,
    invalidDeclarations: installation.invalidDeclarations,
    invalidDeclarationKeys,
    duplicateRoutes: Object.freeze([...duplicateRoutes]),
    duplicateRouteKeys: frozen(duplicateRoutes.map((row) => row.key)),
    sourceOnly: completeness.declarationWithoutRoute,
    routerOnly: completeness.routeWithoutDeclaration,
    unbuiltViolations: Object.freeze([]),
  });
}
