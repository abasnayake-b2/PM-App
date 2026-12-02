import { useEffect, useMemo, useRef } from 'react';
import type { WorkCategory } from '@/api/lookup.api';
import type { Allocation, Capacity } from '@/types';
import { averageAllocatedPct } from '@/utils/allocationUi';

function personName(value?: string | null): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function namesKey(names: string[]): string {
  return names.map(personName).filter(Boolean).sort().join('\n');
}

/** Functional units where this person is an assigned engineering manager. */
export function managerFunctionalUnits(
  categories: WorkCategory[],
  managerName?: string | null,
): WorkCategory[] {
  const name = personName(managerName);
  if (!name) return [];
  return categories.filter((category) =>
    (category.engineeringManagers ?? []).some((manager) => personName(manager.name) === name),
  );
}

function unitsForManagers(categories: WorkCategory[], managerNames: string[]): WorkCategory[] {
  const wanted = new Set(managerNames.map(personName).filter(Boolean));
  if (wanted.size === 0) return [];
  return categories.filter((category) =>
    (category.engineeringManagers ?? []).some((manager) => wanted.has(personName(manager.name))),
  );
}

export function capacityRestrictedToUnits(
  rows: Capacity[],
  unitIds: Set<string> | null,
  rangeFrom: string,
  rangeTo: string,
): Capacity[] {
  if (!unitIds) return rows;
  return rows.map((row) => {
    const period = (row.periodAllocations ?? row.allocations ?? []).filter(
      (allocation) => allocation.workCategoryId != null && unitIds.has(allocation.workCategoryId),
    );
    const pct = averageAllocatedPct(period, rangeFrom, rangeTo);
    return {
      ...row,
      periodAllocations: period,
      allocations: period,
      totalPercentage: pct,
      availablePercentage: Math.max(0, 100 - pct),
      overAllocated: pct > 100,
    };
  });
}

export function allocationInManagerUnits(allocation: Allocation, unitIds: Set<string> | null): boolean {
  if (!unitIds) return true;
  return allocation.workCategoryId != null && unitIds.has(allocation.workCategoryId);
}

/**
 * Functional-unit choices for the selected managers.
 * No managers selected: every unit. One or more managers: the units assigned to them.
 * `unitIds` is null when nothing narrows the list.
 */
export function useManagerFunctionalUnits(
  categories: WorkCategory[],
  managerNames: string[],
  selectedIds: string[],
  onSelect: (ids: string[]) => void,
) {
  const matched = useMemo(
    () => unitsForManagers(categories, managerNames),
    [categories, managerNames],
  );
  const restricted = managerNames.length > 0 && matched.length > 0;
  const options = restricted ? matched : categories;

  const managerKey = namesKey(managerNames);
  const appliedFor = useRef<string | null>(null);

  useEffect(() => {
    if (categories.length === 0) return;
    const allowed = new Set(options.map((unit) => unit.id));
    if (appliedFor.current !== managerKey) {
      appliedFor.current = managerKey;
      if (restricted && options.length === 1) {
        onSelect([options[0].id]);
        return;
      }
    }
    const next = selectedIds.filter((id) => allowed.has(id));
    if (next.length !== selectedIds.length) onSelect(next);
  }, [categories.length, managerKey, onSelect, options, restricted, selectedIds]);

  const unitIds = useMemo(() => {
    if (selectedIds.length > 0) return new Set(selectedIds);
    if (restricted) return new Set(options.map((unit) => unit.id));
    return null;
  }, [options, restricted, selectedIds]);

  const singleId = selectedIds.length === 1 ? selectedIds[0] : '';

  return {
    options,
    unitIds,
    restricted,
    singleId,
  };
}
