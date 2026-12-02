import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Download, GanttChart, LayoutGrid, Table, Upload, Users } from 'lucide-react';
import { AllocationTimeline } from '@/components/AllocationTimeline';
import { ResourceAllocationCard } from '@/components/ResourceAllocationCard';
import { ResourceAllocationGrid } from '@/components/ResourceAllocationGrid';
import { TeamMemberPanel } from '@/components/TeamMemberPanel';
import { useCapacity, useAllocations, useUpdateAllocation } from '@/hooks/useResources';
import { capacityRestrictedToUnits, useManagerFunctionalUnits } from '@/hooks/useManagerFunctionalUnits';
import { useDepartments } from '@/hooks/useEmployees';
import { exportCapacityTimeline, importCapacityTimeline } from '@/api/resources.api';
import { fetchRosterDesignations, fetchRosterStreams } from '@/api/rosterLookups.api';
import { fetchEngineeringManagers, fetchTeamManagement } from '@/api/teamRoster.api';
import { useIssues } from '@/hooks/useIssues';
import { useAuthStore } from '@/store/useAuthStore';
import { usePermissions } from '@/hooks/usePermissions';
import { P } from '@/utils/permissions';
import { isManagerOrAboveRole, hasOrgWideVisibility, isScopedEngineeringManagerRole, isDeliveryManagerRole } from '@/utils/orgRoles';
import { fetchProjectTypes, fetchWorkCategories, type WorkCategory } from '@/api/lookup.api';
import { averageAllocatedPct, defaultDateRange, todayLocalIso } from '@/utils/allocationUi';
import type { FunctionalUnitAssignment } from '@/utils/capacityGroups';
import { directorsFromManagerReportingLine, groupedManagerNames, resolveViewerManagerName } from '@/utils/managementRoles';
import { isActiveRosterStatus } from '@/utils/rosterStatus';
import { MultiStatusFilter } from '@/components/MultiStatusFilter';
import { UtilizationChartsPage } from '@/pages/Resources/UtilizationChartsPage';
import type { Capacity } from '@/types';

type ViewMode = 'cards' | 'grid' | 'timeline';
type UtilizationSection = 'allocation' | 'monthly' | 'charts';

const UTILIZATION_SECTIONS: { id: UtilizationSection; label: string; description: string }[] = [
  { id: 'allocation', label: 'Allocation', description: 'Team allocation for the selected dates' },
  { id: 'monthly', label: 'Monthly', description: 'Allocation for each month in the range' },
  { id: 'charts', label: 'Charts', description: 'Allocated and not allocated by month' },
];

function reportsToUnit(row: Capacity, category: WorkCategory): boolean {
  const name = (row.engineeringManagerName ?? '').trim().toLowerCase();
  return (category.engineeringManagers ?? []).some((manager) => {
    if (row.engineeringManagerManagementId && manager.id === row.engineeringManagerManagementId) {
      return true;
    }
    return name.length > 0 && manager.name.trim().toLowerCase() === name;
  });
}

/** Keep engineers allocated to the unit, and engineers with no allocation on that manager's unit. */
function engineerStaysOnUnits(row: Capacity, categories: WorkCategory[], unitIds: Set<string>): boolean {
  const period = row.periodAllocations ?? row.allocations ?? [];
  if (period.some((allocation) => allocation.workCategoryId != null && unitIds.has(allocation.workCategoryId))) {
    return true;
  }
  if (period.length > 0) return false;
  return categories.some((category) => unitIds.has(category.id) && reportsToUnit(row, category));
}

export function ResourcesPage({ variant = 'full' }: { variant?: 'full' | 'timeline' | 'monthly' } = {}) {
  const role = useAuthStore((s) => s.user?.role);
  const orgWideVisibility = useAuthStore((s) => s.user?.orgWideVisibility);
  const { can } = usePermissions();
  // Employees with ALLOCATIONS_VIEW see their EM team; managers see own team / org-wide.
  const showTeamCapacity = can(P.ALLOCATIONS_VIEW);
  // Employees may VIEW capacity under their EM; only managers get profile / allocate actions.
  const canEditAllocations =
    isManagerOrAboveRole(role) && (can(P.ALLOCATIONS_CREATE) || can(P.ALLOCATIONS_UPDATE));
  const showProfileLink = isManagerOrAboveRole(role);
  const pinOwnTeam =
    showTeamCapacity &&
    (isScopedEngineeringManagerRole(role) ||
      isDeliveryManagerRole(role) ||
      (isManagerOrAboveRole(role) && !hasOrgWideVisibility(role, orgWideVisibility)));
  const locksEmFilter = pinOwnTeam;
  const userName = useAuthStore((s) => s.user?.name);

  const defaults = defaultDateRange();
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionParam = searchParams.get('section');
  const section: UtilizationSection =
    variant === 'full' && (sectionParam === 'monthly' || sectionParam === 'charts') ? sectionParam : 'allocation';
  const [view, setView] = useState<ViewMode>(variant === 'timeline' ? 'timeline' : 'grid');
  const timelineOnly = variant === 'timeline';
  const monthlyOnly = variant === 'monthly' || section === 'monthly';
  const setSection = (next: UtilizationSection) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'allocation') params.delete('section');
    else params.set('section', next);
    setSearchParams(params, { replace: true });
  };
  const [teamFilter, setTeamFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [designationFilter, setDesignationFilter] = useState('');
  const [vpFilter, setVpFilter] = useState<string[]>([]);
  const [engineeringManagerFilter, setEngineeringManagerFilter] = useState<string[]>([]);
  const [projectTypeId, setProjectTypeId] = useState('');
  const [workCategoryIds, setWorkCategoryIds] = useState<string[]>([]);
  const [nameSearch, setNameSearch] = useState('');
  const deferredNameSearch = useDeferredValue(nameSearch);
  const userId = useAuthStore((s) => s.user?.userId);

  const [fromDate, setFromDate] = useState(defaults.from);
  const [toDate, setToDate] = useState(defaults.to);
  const [selectedRow, setSelectedRow] = useState<Capacity | null>(null);
  const [panelEditAllocationId, setPanelEditAllocationId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const importInputRef = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [dragSaveError, setDragSaveError] = useState<string | null>(null);
  const updateAllocation = useUpdateAllocation();

  const capacityParams = {
    from: fromDate,
    to: toDate,
    asOf: todayLocalIso(),
    team: teamFilter || undefined,
    department: departmentFilter || undefined,
    designationCode: designationFilter || undefined,
    name: deferredNameSearch.trim() || undefined,
  };

  const { data: capacity, isLoading, error } = useCapacity(capacityParams, {
    enabled: showTeamCapacity,
  });
  const vpOptions = useMemo(() => {
    const names = new Set<string>();
    for (const row of capacity ?? []) {
      const name = row.vpName?.trim();
      if (name) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [capacity]);
  const { data: departments = [] } = useDepartments(showTeamCapacity);
  const { data: streams = [] } = useQuery({
    queryKey: ['roster-streams'],
    queryFn: fetchRosterStreams,
    enabled: showTeamCapacity,
  });
  const { data: designations = [] } = useQuery({
    queryKey: ['roster-designations'],
    queryFn: fetchRosterDesignations,
    enabled: showTeamCapacity,
  });
  const { data: engineeringManagers = [] } = useQuery({
    queryKey: ['engineering-managers'],
    queryFn: fetchEngineeringManagers,
    enabled: showTeamCapacity,
  });
  const { data: management = [] } = useQuery({
    queryKey: ['team-management'],
    queryFn: () => fetchTeamManagement(),
    enabled: showTeamCapacity,
  });
  const { data: projectTypes = [] } = useQuery({
    queryKey: ['project-types'],
    queryFn: fetchProjectTypes,
    enabled: showTeamCapacity,
  });
  const { data: workCategories = [] } = useQuery({
    queryKey: ['work-categories'],
    queryFn: fetchWorkCategories,
    enabled: showTeamCapacity,
  });
  const managerGroups = useMemo(
    () => groupedManagerNames(management, engineeringManagers),
    [management, engineeringManagers],
  );
  const viewerManagerName = useMemo(() => {
    if (!locksEmFilter || !userName) return '';
    return resolveViewerManagerName(
      [
        ...managerGroups.engineering,
        ...managerGroups.delivery,
        ...managerGroups.coe,
        ...managerGroups.other,
        ...management.map((person) => person.fullName),
      ],
      userName,
    );
  }, [locksEmFilter, userName, managerGroups, management]);

  const appliedManagerDefault = useRef(false);
  useEffect(() => {
    if (appliedManagerDefault.current || !viewerManagerName) return;
    appliedManagerDefault.current = true;
    setEngineeringManagerFilter([viewerManagerName]);
  }, [viewerManagerName]);
  const managerUnits = useManagerFunctionalUnits(
    workCategories,
    engineeringManagerFilter,
    workCategoryIds,
    setWorkCategoryIds,
  );
  const timelineUnitOptions = workCategoryIds.length
    ? managerUnits.options.filter((category) => workCategoryIds.includes(category.id))
    : managerUnits.options;
  const functionalUnits = useMemo<FunctionalUnitAssignment[]>(
    () =>
      timelineUnitOptions.map((category) => {
        const managers = (category.engineeringManagers ?? []).map((manager) => ({
          id: manager.id,
          name: manager.name,
        }));
        const assignedDirectors = (category.directors ?? []).map((director) => ({
          id: director.id,
          name: director.name,
        }));
        const directors =
          assignedDirectors.length > 0
            ? assignedDirectors
            : directorsFromManagerReportingLine(managers, management).map((director) => ({
                id: director.id,
                name: director.name,
              }));
        return { name: category.name, managers, directors };
      }),
    [timelineUnitOptions, management],
  );
  const linkedEmployeeId = selectedRow?.employeeId;
  const { data: assignedIssues, isLoading: assignedIssuesLoading } = useIssues(
    { assignedToId: linkedEmployeeId },
    { enabled: !!linkedEmployeeId },
  );
  const { data: myAllocations, isLoading: myLoading } = useAllocations(
    { employeeId: userId },
    { enabled: !!userId },
  );

  const filteredCapacity = useMemo(() => {
    if (!capacity) return [];
    const sortKey = (value?: string) => (value?.trim() ? value.trim().toLowerCase() : '\uffff');
    const scopeIds = managerUnits.unitIds;
    const scopeCategories = timelineUnitOptions.length > 0 ? timelineUnitOptions : managerUnits.options;
    const selectedManagers = new Set(
      engineeringManagerFilter.map((name) => name.trim().toLowerCase()).filter(Boolean),
    );
    const active = capacity.filter((row) => {
      if (!isActiveRosterStatus(row.status)) return false;
      if (vpFilter.length > 0 && !vpFilter.includes((row.vpName ?? '').trim())) return false;
      if (
        selectedManagers.size > 0 &&
        !selectedManagers.has((row.engineeringManagerName ?? '').trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
    const visible = scopeIds
      ? active.filter((row) => engineerStaysOnUnits(row, scopeCategories, scopeIds))
      : active;
    const scoped = capacityRestrictedToUnits(visible, scopeIds, fromDate, toDate);
    return scoped
      .sort(
        (a, b) =>
          sortKey(a.engineeringManagerName).localeCompare(sortKey(b.engineeringManagerName)) ||
          a.employeeName.localeCompare(b.employeeName),
      )
      .map((row) => {
        if (!projectTypeId) return row;
        const period = (row.periodAllocations ?? row.allocations ?? []).filter(
          (allocation) => !projectTypeId || allocation.projectTypeId === projectTypeId,
        );
        const pct = averageAllocatedPct(period, fromDate, toDate);
        return {
          ...row,
          periodAllocations: period,
          allocations: period,
          totalPercentage: pct,
          availablePercentage: Math.max(0, 100 - pct),
          overAllocated: pct > 100,
        };
      });
  }, [capacity, vpFilter, engineeringManagerFilter, timelineUnitOptions, managerUnits.unitIds, managerUnits.options, projectTypeId, fromDate, toDate]);

  const selectedEmployeeCapacity = useMemo(() => {
    if (!selectedRow) return null;
    return capacity?.find((row) => row.employeeId === selectedRow.employeeId) ?? selectedRow;
  }, [capacity, selectedRow]);

  async function handleExportTimeline() {
    setExportError(null);
    setExporting(true);
    try {
      await exportCapacityTimeline({
        ...capacityParams,
        engineeringManager: engineeringManagerFilter.length === 1 ? engineeringManagerFilter[0] : undefined,
        workCategoryId: workCategoryIds.length === 1 ? workCategoryIds[0] : undefined,
      });
    } catch {
      setExportError('Failed to export timeline Excel.');
    } finally {
      setExporting(false);
    }
  }

  async function handleImportTimeline(file: File) {
    setExportError(null);
    setImportMessage(null);
    setImportErrors([]);
    setImporting(true);
    try {
      const result = await importCapacityTimeline(file);
        const updated = result.updated ?? 0;
        const created = result.created ?? 0;
        const unchanged = result.unchanged ?? 0;
        const changed = updated + created;
        setImportMessage(
          changed === 0 && unchanged === 0
            ? 'No utilization values were updated.'
            : `Replaced existing allocations with the file. Wrote ${created} and removed ${updated}.`,
        );
      setImportErrors(result.errors ?? []);
      if (updated > 0 || created > 0) {
        await queryClient.invalidateQueries({ queryKey: ['capacity'] });
        await queryClient.invalidateQueries({ queryKey: ['allocations'] });
      }
    } catch (error) {
      const data = isAxiosError(error)
        ? (error.response?.data as { detail?: string; message?: string } | undefined)
        : undefined;
      setExportError(data?.detail || data?.message || 'Failed to import the utilization Excel.');
    } finally {
      setImporting(false);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  }

  if (!showTeamCapacity) {
    return (
      <div>
        <div className="flex items-center gap-3">
          <Users className="text-accent" size={28} />
          <div>
            <h1 className="text-2xl font-bold">Your allocations</h1>
            <p className="text-text2">Projects you are currently assigned to</p>
          </div>
        </div>
        {myLoading && <p className="mt-6 text-text2">Loading…</p>}
        {!myLoading && (!myAllocations || myAllocations.length === 0) && (
          <p className="mt-6 text-text2">No active allocations.</p>
        )}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {myAllocations?.map((a) => (
            <div key={a.id} className="card p-4">
              <h3 className="font-medium">{a.issueTitle}</h3>
              <p className="text-sm text-text2">{a.projectName}</p>
              <p className="text-xs text-text2">{a.roleOnProject ?? 'Team member'}</p>
              <p className="mt-2 text-xs text-text2">
                {a.percentage}% · {a.fromDate}
                {a.toDate ? ` → ${a.toDate}` : ' → ongoing'}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full">
      {!timelineOnly && variant === 'full' && (
        <div className="card mb-4 flex flex-wrap items-center gap-2 px-3 py-3">
          {UTILIZATION_SECTIONS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`rounded-lg border px-3 py-2 text-left transition ${
                section === tab.id
                  ? 'border-accent/40 bg-accent-muted text-accent'
                  : 'border-border bg-bg2 text-text2 hover:text-text'
              }`}
            >
              <div className="text-sm font-semibold">{tab.label}</div>
              <div className="text-xs">{tab.description}</div>
            </button>
          ))}
        </div>
      )}
      {section === 'charts' ? (
        <UtilizationChartsPage />
      ) : (
      <div>
      <div className="relative z-30 flex flex-wrap items-end gap-4 rounded-xl border border-border bg-bg2 p-4">
        {!timelineOnly && !monthlyOnly && (
        <div className="flex rounded-lg border border-border p-0.5">
          <button
            type="button"
            onClick={() => setView('cards')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${
              view === 'cards' ? 'bg-bg3 text-accent' : 'text-text2 hover:text-text'
            }`}
          >
            <LayoutGrid size={14} />
            Cards
          </button>
          <button
            type="button"
            onClick={() => setView('grid')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${
              view === 'grid' ? 'bg-bg3 text-accent' : 'text-text2 hover:text-text'
            }`}
          >
            <Table size={14} />
            Grid
          </button>
          <button
            type="button"
            onClick={() => setView('timeline')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${
              view === 'timeline' ? 'bg-bg3 text-accent' : 'text-text2 hover:text-text'
            }`}
          >
            <GanttChart size={14} />
            Timeline
          </button>
        </div>
        )}

        <label className="text-sm">
          <span className="text-text2">Designation</span>
          <select
            value={designationFilter}
            onChange={(e) => setDesignationFilter(e.target.value)}
            className="mt-1 block min-w-[8rem] rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          >
            <option value="">All designations</option>
            {designations
              .filter((d) => d.code)
              .map((d) => (
                <option key={d.id} value={d.code}>
                  {d.code} — {d.name}
                </option>
              ))}
          </select>
        </label>

        <label className="text-sm">
          <span className="text-text2">Name</span>
          <input
            type="search"
            value={nameSearch}
            onChange={(e) => setNameSearch(e.target.value)}
            placeholder="Type a name…"
            className="mt-1 block min-w-[10rem] rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          />
        </label>

        <label className="text-sm">
          <span className="text-text2">Department</span>
          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="mt-1 block min-w-[10rem] rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm">
          <span className="text-text2">Team</span>
          <select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="mt-1 block rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          >
            <option value="">All teams</option>
            {streams.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </label>

        <MultiStatusFilter
          fieldLabel="VP"
          allLabel="All VPs"
          menuLabel="VPs"
          noun="VP"
          plural="VPs"
          className="z-30"
          statuses={vpOptions.map((name) => ({ id: name, name }))}
          selectedIds={vpFilter}
          onChange={setVpFilter}
        />

        <MultiStatusFilter
          fieldLabel="Manager"
          allLabel="All managers"
          menuLabel="Managers"
          noun="manager"
          plural="managers"
          className="z-30"
          statuses={[
            ...managerGroups.engineering,
            ...managerGroups.delivery,
            ...managerGroups.coe,
            ...managerGroups.other,
          ].map((name) => ({ id: name, name }))}
          selectedIds={engineeringManagerFilter}
          onChange={setEngineeringManagerFilter}
        />

        <label className="text-sm">
          <span className="text-text2">Project type</span>
          <select
            value={projectTypeId}
            onChange={(e) => setProjectTypeId(e.target.value)}
            className="mt-1 block min-w-[10rem] rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          >
            <option value="">All project types</option>
            {projectTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
        </label>

        <MultiStatusFilter
          fieldLabel="Functional unit"
          allLabel={managerUnits.restricted ? 'My functional units' : 'All functional units'}
          menuLabel="Functional units"
          noun="functional unit"
          plural="functional units"
          className="z-30"
          statuses={managerUnits.options.map((category) => ({ id: category.id, name: category.name }))}
          selectedIds={workCategoryIds}
          onChange={setWorkCategoryIds}
        />

        <label className="text-sm">
          <span className="text-text2">From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="mt-1 block rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm">
          <span className="text-text2">To</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="mt-1 block rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          />
        </label>

        <span className="ml-auto text-sm text-text2">
          {filteredCapacity.length} team member{filteredCapacity.length !== 1 ? 's' : ''}
        </span>

        {(timelineOnly || view === 'timeline') && (
          <>
            {can(P.ALLOCATIONS_UPDATE) && (
              <>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void handleImportTimeline(file);
                  }}
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  disabled={importing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg3 px-3 py-2 text-sm font-medium text-text hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Upload size={14} />
                  {importing ? 'Importing…' : 'Import Excel'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleExportTimeline}
              disabled={exporting || isLoading || filteredCapacity.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg3 px-3 py-2 text-sm font-medium text-text hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={14} />
              {exporting ? 'Exporting…' : 'Export Excel'}
            </button>
          </>
        )}
      </div>

      <p className="mt-2 text-xs text-text3">
        {monthlyOnly
          ? 'Each month is the average daily allocation for the days of that month inside the selected From–To range. Total is the average across the whole range.'
          : 'Allocated % is the average daily load over the selected From–To dates. Available % = max(0, 100 − allocated).'}
      </p>

      {exportError && <p className="mt-3 text-sm text-danger">{exportError}</p>}
      {importMessage && <p className="mt-3 text-sm text-text">{importMessage}</p>}
      {importErrors.length > 0 && (
        <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-danger">
          {importErrors.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}

      {isLoading && <p className="mt-6 text-text2">Loading allocation data…</p>}
      {error && <p className="mt-6 text-danger">Failed to load capacity data.</p>}

      {!isLoading && !error && filteredCapacity.length === 0 && (
        <p className="mt-6 text-text2">
          No employees in the roster. Upload a Team Excel file under Team → Employees first.
        </p>
      )}

      {!isLoading && !error && view === 'cards' && filteredCapacity.length > 0 && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filteredCapacity.map((row) => (
            <ResourceAllocationCard
              key={row.employeeId}
              row={row}
              rangeFrom={fromDate}
              rangeTo={toDate}
              onSelect={(row) => {
                setPanelEditAllocationId(null);
                setSelectedRow(row);
              }}
            />
          ))}
        </div>
      )}

      {!isLoading && !error && (monthlyOnly || view === 'grid') && filteredCapacity.length > 0 && (
        <div className="mt-6">
          <ResourceAllocationGrid
            rows={filteredCapacity}
            rangeFrom={fromDate}
            rangeTo={toDate}
            monthly={monthlyOnly}
            workCategoryId={workCategoryIds.length === 1 ? workCategoryIds[0] : undefined}
            functionalUnits={functionalUnits}
            onSelect={(row) => {
              setPanelEditAllocationId(null);
              setSelectedRow(row);
            }}
          />
        </div>
      )}

      {selectedEmployeeCapacity && (
        <TeamMemberPanel
          row={selectedEmployeeCapacity}
          rangeFrom={fromDate}
          rangeTo={toDate}
          issues={assignedIssues?.content ?? []}
          issuesLoading={assignedIssuesLoading}
          canEdit={canEditAllocations}
          showProfileLink={showProfileLink}
          initialEditingAllocationId={panelEditAllocationId}
          onClose={() => {
            setSelectedRow(null);
            setPanelEditAllocationId(null);
          }}
          onEditAllocationClosed={() => setPanelEditAllocationId(null)}
        />
      )}

      {!isLoading && !error && view === 'timeline' && filteredCapacity.length > 0 && (
        <div className="mt-6 min-w-0 max-w-full">
          {dragSaveError && (
            <p className="mb-3 text-sm text-danger">{dragSaveError}</p>
          )}
          <AllocationTimeline
            rows={filteredCapacity}
            from={fromDate}
            to={toDate}
            functionalUnits={functionalUnits}
            canEdit={canEditAllocations}
            datesSaving={updateAllocation.isPending}
            onRowSelect={(row) => {
              setPanelEditAllocationId(null);
              setSelectedRow(row);
            }}
            onAllocationEdit={(row, allocation) => {
              setSelectedRow(row);
              setPanelEditAllocationId(allocation.id);
            }}
            onAllocationDatesChange={(_row, allocation, next) => {
              setDragSaveError(null);
              updateAllocation.mutate(
                {
                  id: allocation.id,
                  payload: {
                    roleOnProject: allocation.roleOnProject,
                    percentage: allocation.percentage,
                    fromDate: next.fromDate,
                    toDate: next.toDate,
                    billable: allocation.billable,
                  },
                },
                {
                  onError: (err) => {
                    const message = isAxiosError(err)
                      ? (err.response?.data as { message?: string } | undefined)?.message ??
                        err.message
                      : err instanceof Error
                        ? err.message
                        : 'Failed to update allocation dates';
                    setDragSaveError(message);
                  },
                },
              );
            }}
          />
        </div>
      )}
      </div>
      )}
    </div>
  );
}
