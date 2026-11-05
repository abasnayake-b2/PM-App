import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCountries } from '@/api/organisations.api';
import {
  fetchRosterDesignations,
  fetchRosterStreams,
  fetchRosterWorkTypes,
} from '@/api/rosterLookups.api';
import { fetchWorkCategories } from '@/api/lookup.api';
import { fetchEngineeringManagers, fetchTeamManagement, type TeamRosterMember } from '@/api/teamRoster.api';
import { fetchDepartments } from '@/api/users.api';
import { groupedManagerNames } from '@/utils/managementRoles';
import { ManagerNameOptGroups } from '@/components/ManagerNameOptGroups';

const EMPTY_ROWS: TeamRosterMember[] = [];

const filterSelectClass =
  'mt-1 block w-full min-w-[9rem] rounded-lg border border-border bg-bg3 px-3 py-2 text-sm';

function mergeOptions(fromLookup: string[], fromRows: (string | undefined | null)[]): string[] {
  const set = new Set<string>();
  for (const value of fromLookup) {
    const trimmed = value.trim();
    if (trimmed) set.add(trimmed);
  }
  for (const value of fromRows) {
    const trimmed = (value ?? '').trim();
    if (trimmed) set.add(trimmed);
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

function matchesFilter(actual: string | undefined | null, selected: string): boolean {
  if (!selected) return true;
  return (actual ?? '').trim().toLowerCase() === selected.trim().toLowerCase();
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
  optionLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  allLabel: string;
  optionLabel?: (value: string) => string;
}) {
  return (
    <label className="min-w-[9rem] flex-1 text-sm sm:max-w-[14rem]">
      <span className="text-text2">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={filterSelectClass}
      >
        <option value="">{allLabel}</option>
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {optionLabel ? optionLabel(opt) : opt}
          </option>
        ))}
      </select>
    </label>
  );
}

export function useRosterMemberFilters(rows: TeamRosterMember[] | undefined) {
  const [designationFilter, setDesignationFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [emFilter, setEmFilter] = useState('');
  const [workCategoryId, setWorkCategoryId] = useState('');
  const [workTypeFilter, setWorkTypeFilter] = useState('');

  const { data: designations = [] } = useQuery({
    queryKey: ['roster-designations'],
    queryFn: fetchRosterDesignations,
  });
  const { data: streams = [] } = useQuery({
    queryKey: ['roster-streams'],
    queryFn: fetchRosterStreams,
  });
  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: fetchDepartments,
  });
  const { data: countries = [] } = useQuery({
    queryKey: ['countries'],
    queryFn: () => fetchCountries(),
  });
  const { data: workTypes = [] } = useQuery({
    queryKey: ['roster-work-types'],
    queryFn: fetchRosterWorkTypes,
  });
  const { data: engineeringManagers = [] } = useQuery({
    queryKey: ['engineering-managers'],
    queryFn: fetchEngineeringManagers,
  });
  const { data: management = [] } = useQuery({
    queryKey: ['team-management'],
    queryFn: () => fetchTeamManagement(),
  });
  const { data: workCategories = [] } = useQuery({
    queryKey: ['work-categories'],
    queryFn: fetchWorkCategories,
  });

  const list = rows ?? EMPTY_ROWS;

  const options = useMemo(() => {
    const designationByName = new Map(designations.map((d) => [d.name, d] as const));
    return {
      designations: mergeOptions(
        designations.map((d) => d.name),
        list.map((row) => row.designation),
      ),
      designationLabel: (name: string) => {
        const d = designationByName.get(name);
        return d?.code ? `${d.code} — ${d.name}` : name;
      },
      teams: mergeOptions(
        streams.map((s) => s.name),
        list.map((row) => row.teamName),
      ),
      departments: mergeOptions(
        departments.map((department) => department.name),
        list.map((row) => row.departmentName),
      ),
      countries: mergeOptions(
        countries.map((c) => c.name),
        list.map((row) => row.country),
      ),
      products: mergeOptions(
        [],
        list.map((row) => row.product),
      ),
      managerGroups: groupedManagerNames(
        management,
        mergeOptions(engineeringManagers, list.map((row) => row.engineeringManagerName)),
      ),
      workTypes: mergeOptions(
        workTypes.map((w) => w.name),
        list.map((row) => row.workType),
      ),
      workCategories,
    };
  }, [list, designations, streams, departments, countries, engineeringManagers, workTypes, management, workCategories]);

  const filteredRows = useMemo(() => {
    const category = workCategories.find((item) => item.id === workCategoryId);
    const managerIds = new Set((category?.engineeringManagers ?? []).map((manager) => manager.id));
    const managerNames = new Set(
      (category?.engineeringManagers ?? []).map((manager) => manager.name.trim().toLowerCase()),
    );
    return list.filter((row) => {
      if (
        !(
          matchesFilter(row.designation, designationFilter) &&
          matchesFilter(row.teamName, teamFilter) &&
          matchesFilter(row.departmentName, departmentFilter) &&
          matchesFilter(row.country, countryFilter) &&
          matchesFilter(row.product, productFilter) &&
          matchesFilter(row.engineeringManagerName, emFilter) &&
          matchesFilter(row.workType, workTypeFilter)
        )
      ) {
        return false;
      }
      if (!workCategoryId) return true;
      if (row.engineeringManagerManagementId && managerIds.has(row.engineeringManagerManagementId)) {
        return true;
      }
      return managerNames.has((row.engineeringManagerName ?? '').trim().toLowerCase());
    });
  }, [
    list,
    designationFilter,
    teamFilter,
    departmentFilter,
    countryFilter,
    productFilter,
    emFilter,
    workTypeFilter,
    workCategoryId,
    workCategories,
  ]);

  const hasFilters = !!(
    designationFilter ||
    teamFilter ||
    departmentFilter ||
    countryFilter ||
    productFilter ||
    emFilter ||
    workCategoryId ||
    workTypeFilter
  );

  return {
    filteredRows,
    hasFilters,
    designationFilter,
    setDesignationFilter,
    teamFilter,
    setTeamFilter,
    departmentFilter,
    setDepartmentFilter,
    countryFilter,
    setCountryFilter,
    productFilter,
    setProductFilter,
    emFilter,
    setEmFilter,
    workCategoryId,
    setWorkCategoryId,
    workTypeFilter,
    setWorkTypeFilter,
    options,
  };
}

export function RosterMemberFilterBar({
  filters,
}: {
  filters: ReturnType<typeof useRosterMemberFilters>;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <FilterSelect
        label="Designation"
        value={filters.designationFilter}
        onChange={filters.setDesignationFilter}
        options={filters.options.designations}
        allLabel="All designations"
        optionLabel={filters.options.designationLabel}
      />
      <FilterSelect
        label="Team"
        value={filters.teamFilter}
        onChange={filters.setTeamFilter}
        options={filters.options.teams}
        allLabel="All teams"
      />
      <FilterSelect
        label="Department"
        value={filters.departmentFilter}
        onChange={filters.setDepartmentFilter}
        options={filters.options.departments}
        allLabel="All departments"
      />
      <FilterSelect
        label="Country"
        value={filters.countryFilter}
        onChange={filters.setCountryFilter}
        options={filters.options.countries}
        allLabel="All countries"
      />
      <FilterSelect
        label="Product"
        value={filters.productFilter}
        onChange={filters.setProductFilter}
        options={filters.options.products}
        allLabel="All products"
      />
      <label className="min-w-[9rem] flex-1 text-sm sm:max-w-[14rem]">
        <span className="text-text2">Manager</span>
        <select
          value={filters.emFilter}
          onChange={(e) => filters.setEmFilter(e.target.value)}
          className={filterSelectClass}
        >
          <option value="">All managers</option>
          <ManagerNameOptGroups groups={filters.options.managerGroups} />
        </select>
      </label>
      <label className="min-w-[9rem] flex-1 text-sm sm:max-w-[16rem]">
        <span className="text-text2">Functional unit</span>
        <select
          value={filters.workCategoryId}
          onChange={(e) => filters.setWorkCategoryId(e.target.value)}
          className={filterSelectClass}
        >
          <option value="">All functional units</option>
          {filters.options.workCategories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </label>
      <FilterSelect
        label="NTP/GBL"
        value={filters.workTypeFilter}
        onChange={filters.setWorkTypeFilter}
        options={filters.options.workTypes}
        allLabel="All NTP/GBL"
      />
    </div>
  );
}
