import { scopeTypes, type CategoryScope } from "../../shared/utils/categoryNames";

// Turning an income category into an expense one would file its records under the opposite of what they are, so a one-sided
// category can only be widened. «Both» is two documents with the same name, one per type (`groupCategories`): widening
// creates the missing half and leaves the existing one, and its records, as they were.

/** Scopes a category already in `current` may be changed to. */
export function allowedScopes(current: CategoryScope): CategoryScope[] {
  return current === "both" ? ["both"] : [current, "both"];
}

export const canChangeScope = (current: CategoryScope, next: CategoryScope): boolean => allowedScopes(current).includes(next);

/**
 * The types a change needs a new document for; empty when nothing is widened. Throws for a change that is not allowed, so
 * nobody can skip the check.
 */
export function typesToAdd(current: CategoryScope, next: CategoryScope): ("income" | "expense")[] {
  if (!canChangeScope(current, next)) throw new Error(`A ${current} category cannot become ${next}.`);
  const have = new Set(scopeTypes(current));
  return scopeTypes(next).filter((type): type is "income" | "expense" => !have.has(type));
}
