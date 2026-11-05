import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Download, GanttChart, LayoutGrid, Table, Upload, Users } from 'lucide-react';
import { AllocationTimeline } from '@/components/AllocationTimeline';
import { ResourceAllocationCard } from '@/components/ResourceAllocationCard';
import { ResourceAllocationGrid } from '@/components/ResourceAllocationGrid';
import { TeamMemberPanel } from '@/components/TeamMemberPanel';
import { useCapacity, useAllocations, useUpdateAllocation } from '@/hooks/useResources';
import { useDepartments } from '@/hooks/useEmployees';
import { exportCapacityTimeline, importCapacityTimeline } from '@/api/resources.api';
import { fetchRosterDesignations, fetchRosterStreams } from '@/api/rosterLookups.api';
import { fetchEngineeringManagers, fetchTeamManagement } from '@/api/teamRoster.api';
import { useIssues } from '@/hooks/useIssues';
import { useAuthStore } from '@/store/useAuthStore';
import { usePermissions } from '@/hooks/usePermissions';
import { P } from '@/utils/permissions';
import { isManagerOrAboveRole, hasOrgWideVisibility, isScopedEngineeringManagerRole, isDeliveryManagerRole } from '@/utils/orgRoles';
import { fetchProjectTypes, fetchWorkCategories } from '@/api/lookup.api';
import { averageAllocatedPct, defaultDateRange, todayLocalIso } from '@/utils/allocationUi';
import type { FunctionalUnitAssignment } from '@/utils/capacityGroups';
import { directorsFromManagerReportingLine, groupedManagerNames } from '@/utils/managementRoles';
import { isActiveRosterStatus } from '@/utils/rosterStatus';
import { ManagerNameOptGroups } from '@/components/ManagerNameOptGroups';
import type { Capacity } from '@/types';

type ViewMode = 'cards' | 'grid' | 'timeline';

export function ResourcesPage({ variant = 'full' }: { variant?: 'full' | 'timeline' } = {}) {
  const role = useAuthStore((s) => s.user?.role);
  const orgWideVisibility = useAuthStore((s) => s.user?.orgWideVisibility);
  const { can } = usePermissions();
  // Employees with ALLOCATIONS_VIEW see their EM team; managers see own team / org-wide.
  const showTeamCapacity = can(P.ALLOCATIONS_VIEW);
  // Employees may VIEW capacity under their EM; only managers get profile / allocate actions.
  const canEditAllocations =
    isManagerOrAboveRole(role) && (can(P.ALLOCATIONS_CREATE) || can(P.ALLOCATIONS_UPDATE));
  const showProfileLink = isManagerOrAboveRole(role);
  const locksEmFilter =
    showTeamCapacity &&
    !hasOrgWideVisibility(role, orgWideVisibility) &&
    (isScopedEngineeringManagerRole(role) || isDeliveryManagerRole(role) || isManagerOrAboveRole(role));
  const isScopedManager = showTeamCapacity && !hasOrgWideVisibility(role, orgWideVisibility);
  const userName = useAuthStore((s) => s.user?.name);

  const defaults = defaultDateRange();
  const [view, setView] = useState<ViewMode>(variant === 'timeline' ? 'timeline' : 'cards');
  const timelineOnly = variant === 'timeline';
  const [teamFilter, setTeamFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [designationFilter, setDesignationFilter] = useState('');
  const [engineeringManagerFilter, setEngineeringManagerFilter] = useState('');
  const [projectTypeId, setProjectTypeId] = useState('');
  const [workCategoryId, setWorkCategoryId] = useState('');
  const [nameSearch, setNameSearch] = useState('');
  const deferredNameSearch = useDeferredValue(nameSearch);
  const userId = useAuthStore((s) => s.user?.userId);

  useEffect(() => {
    // Only lock EM filter to the viewer's own name for EM/manager roles — not for engineers
    // (backend already scopes engineers to their EM team).
    if (locksEmFilter && userName) {
      setEngineeringManagerFilter(userName);
    }
  }, [locksEmFilter, userName]);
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
    engineeringManager: engineeringManagerFilter || undefined,
    name: deferredNameSearch.trim() || undefined,
    workCategoryId: workCategoryId || undefined,
  };

  const { data: capacity, isLoading, error } = useCapacity(capacityParams, {
    enabled: showTeamCapacity,
  });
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
  const functionalUnits = useMemo<FunctionalUnitAssignment[]>(
    () =>
      workCategories.map((category) => {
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
    [workCategories, management],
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
    return capacity
      .filter((row) => isActiveRosterStatus(row.status))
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
  }, [capacity, projectTypeId, fromDate, toDate]);

  const selectedEmployeeCapacity = useMemo(() => {
    if (!selectedRow) return null;
    return capacity?.find((row) => row.employeeId === selectedRow.employeeId) ?? selectedRow;
  }, [capacity, selectedRow]);

  async function handleExportTimeline() {
    setExportError(null);
    setExporting(true);
    try {
      await exportCapacityTimeline(capacityParams);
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
      <div className="flex flex-wrap items-end gap-4 rounded-xl border border-border bg-bg2 p-4">
        {!timelineOnly && (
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

        <label className="text-sm">
          <span className="text-text2">Manager</span>
          <select
            value={engineeringManagerFilter}
            onChange={(e) => setEngineeringManagerFilter(e.target.value)}
            disabled={locksEmFilter}
            className="mt-1 block min-w-[12rem] max-w-[18rem] rounded-lg border border-border bg-bg3 px-3 py-2 text-sm disabled:opacity-70"
          >
            <option value="">
              {isScopedManager && !locksEmFilter ? 'Your EM team' : 'All managers'}
            </option>
            <ManagerNameOptGroups groups={managerGroups} />
          </select>
        </label>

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

        <label className="text-sm">
          <span className="text-text2">Functional unit</span>
          <select
            value={workCategoryId}
            onChange={(e) => setWorkCategoryId(e.target.value)}
            className="mt-1 block min-w-[14rem] rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          >
            <option value="">All functional units</option>
            {workCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>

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
        Allocated % is the average daily load over the selected From–To dates. Available % = max(0, 100 −
        allocated).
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

      {!isLoading && !error && view === 'grid' && filteredCapacity.length > 0 && (
        <div className="mt-6">
          <ResourceAllocationGrid
            rows={filteredCapacity}
            rangeFrom={fromDate}
            rangeTo={toDate}
            workCategoryId={workCategoryId || undefined}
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
  );
}
