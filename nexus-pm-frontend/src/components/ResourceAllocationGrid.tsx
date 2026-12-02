import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Download, X } from 'lucide-react';
import type { Allocation, Capacity } from '@/types';
import { fetchProjects } from '@/api/projects.api';
import { fetchEmployeeLeaves } from '@/api/resources.api';
import {
  allocationMonths,
  allocationTargetHref,
  availabilityLabel,
  averageAllocatedPct,
  capacityPeriodView,
  inclusiveDayCount,
} from '@/utils/allocationUi';
import {
  functionalUnitProjects,
  groupCapacityByFuManagerProject,
  splitPersonName,
  type CapacityProjectHint,
  type FunctionalUnitAssignment,
} from '@/utils/capacityGroups';
import {
  downloadAllocationGridExcel,
  type TimelineExportPerson,
} from '@/utils/allocationGridExcelExport';
import { monthlyFunctionalUnitGrid } from '@/utils/allocationCharts';
import { SlideOverPanel } from '@/components/SlideOverPanel';

interface ResourceAllocationGridProps {
  rows: Capacity[];
  rangeFrom: string;
  rangeTo: string;
  workCategoryId?: string;
  functionalUnits?: FunctionalUnitAssignment[];
  /** One allocation column per month in the From–To range, plus the range total. */
  monthly?: boolean;
  onSelect?: (row: Capacity) => void;
}

interface UnitAllocationRow {
  projectName: string;
  workTask: string;
  engineerName: string;
  percentage: number;
  projectSpan: number;
}

function unitAllocationRows(
  managers: { leaves: { employeeName: string; row: Capacity; items: Allocation[] }[] }[],
): UnitAllocationRow[] {
  const seen = new Set<string>();
  const rows: UnitAllocationRow[] = [];
  for (const manager of managers) {
    for (const leaf of manager.leaves) {
      const inactive = (leaf.row.status ?? 'ACTIVE').toUpperCase() === 'INACTIVE';
      const engineerName = inactive ? `${leaf.employeeName} (Inactive)` : leaf.employeeName;
      for (const allocation of leaf.items) {
        if (seen.has(allocation.id)) continue;
        seen.add(allocation.id);
        rows.push({
          projectName: allocation.projectName?.trim() || '—',
          workTask: allocatedWorkLabel(allocation) || '—',
          engineerName,
          percentage: allocation.percentage,
          projectSpan: 0,
        });
      }
    }
  }
  rows.sort(
    (a, b) =>
      a.projectName.localeCompare(b.projectName, undefined, { sensitivity: 'base' }) ||
      a.workTask.localeCompare(b.workTask, undefined, { sensitivity: 'base' }) ||
      a.engineerName.localeCompare(b.engineerName, undefined, { sensitivity: 'base' }),
  );
  let index = 0;
  while (index < rows.length) {
    const key = rows[index].projectName.trim().toLowerCase();
    let end = index + 1;
    while (end < rows.length && rows[end].projectName.trim().toLowerCase() === key) end += 1;
    rows[index].projectSpan = end - index;
    index = end;
  }
  return rows;
}

function UnitAllocationTable({ rows }: { rows: UnitAllocationRow[] }) {
  if (rows.length === 0) {
    return <p className="px-3 py-2 text-xs text-text3">No allocations</p>;
  }
  return (
    <table className="w-max border-collapse text-left text-xs whitespace-nowrap">
      <thead className="bg-bg2 text-[10px] font-semibold uppercase tracking-wide text-text2">
        <tr>
          <th className="border-b border-r border-border px-2 py-1.5">Project Name</th>
          <th className="border-b border-r border-border px-2 py-1.5">Work task</th>
          <th className="border-b border-r border-border px-2 py-1.5">Engineer Name</th>
          <th className="border-b border-border px-2 py-1.5 text-right">Allocated %</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={`${row.projectName}:${row.workTask}:${row.engineerName}:${index}`} className="border-t border-border">
            {row.projectSpan > 0 && (
              <td
                rowSpan={row.projectSpan}
                className="border-r border-border px-2 py-1 align-top font-semibold"
              >
                {row.projectName}
              </td>
            )}
            <td className="border-r border-border px-2 py-1">{row.workTask}</td>
            <td className="border-r border-border px-2 py-1">{row.engineerName}</td>
            <td className="px-2 py-1 text-right tabular-nums">{row.percentage}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function allocationTone(inactive: boolean, percentage: number): string {
  if (inactive || percentage === 0) return 'text-text3';
  if (percentage > 100) return 'text-danger';
  if (percentage >= 90) return 'text-warning';
  return 'text-text';
}

interface GridColumn {
  id: string;
  label: string;
  title?: string;
}

const IDENTITY_COLUMNS: GridColumn[] = [
  { id: 'functionalUnit', label: 'Functional unit' },
  { id: 'manager', label: 'Manager' },
  { id: 'index', label: '#' },
  { id: 'engineer', label: 'Engineer' },
  { id: 'designation', label: 'Designation' },
  { id: 'vp', label: 'VP' },
];

function hiddenStorageKey(monthly: boolean): string {
  return monthly ? 'resource-monthly-hidden-columns' : 'resource-utilization-hidden-columns';
}

interface AllocationBreakdown {
  employeeName: string;
  heading: string;
  from: string;
  to: string;
  allocations: Allocation[];
  top: number;
  left: number;
  above: boolean;
}

/** The task, RD, or epic this allocation is against. */
function allocatedWorkLabel(allocation: Allocation): string {
  const rdKey = allocation.rdIssueTaskKey?.trim();
  const rdDesc = allocation.rdIssueTaskDescription?.trim();
  if (rdKey || rdDesc) return rdKey && rdDesc ? `${rdKey} — ${rdDesc}` : rdKey || rdDesc || '';

  const taskKey = allocation.projectTaskKey?.trim();
  const taskDesc = allocation.projectTaskDescription?.trim();
  if (taskKey || taskDesc) {
    return taskKey && taskDesc ? `${taskKey} — ${taskDesc}` : taskKey || taskDesc || '';
  }

  const nonProject = allocation.nonProjectTaskDescription?.trim();
  if (nonProject) return nonProject;

  const key = allocation.issueDisplayKey?.trim();
  const title = allocation.issueTitle?.trim();
  if (key && title && !title.includes(key)) return `${key} — ${title}`;
  return title || key || '';
}

function formatDay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function allocationDuration(allocation: Allocation): string {
  const from = formatDay(allocation.fromDate);
  const to = allocation.toDate ? formatDay(allocation.toDate) : 'ongoing';
  return `${from} → ${to}`;
}

function allocationNote(allocations: Allocation[], from: string, to: string): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const allocation of allocationsInWindow(allocations, from, to)) {
    const label = allocatedWorkLabel(allocation);
    const key = `${label}|${allocation.fromDate}|${allocation.toDate ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`${label}\n${allocationDuration(allocation)}`);
  }
  return lines.join('\n\n');
}

function allocationsInWindow(allocations: Allocation[], from: string, to: string): Allocation[] {
  return allocations
    .filter((allocation) => {
      const start = allocation.fromDate > from ? allocation.fromDate : from;
      const end = allocation.toDate && allocation.toDate < to ? allocation.toDate : to;
      return inclusiveDayCount(start, end) > 0 && allocatedWorkLabel(allocation).length > 0;
    })
    .sort(
      (a, b) =>
        allocatedWorkLabel(a).localeCompare(allocatedWorkLabel(b)) ||
        a.fromDate.localeCompare(b.fromDate),
    );
}

function loadHiddenColumns(storageKey: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    return [];
  }
}

export function ResourceAllocationGrid({
  rows,
  rangeFrom,
  rangeTo,
  workCategoryId,
  functionalUnits = [],
  monthly = false,
  onSelect,
}: ResourceAllocationGridProps) {
  const cellClass = 'whitespace-nowrap px-4 py-2';
  const storageKey = hiddenStorageKey(monthly);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>(() => loadHiddenColumns(storageKey));
  const [unitPanel, setUnitPanel] = useState<{ name: string; rows: UnitAllocationRow[] } | null>(null);
  const [breakdown, setBreakdown] = useState<AllocationBreakdown | null>(null);
  const [downloading, setDownloading] = useState(false);

  const openBreakdown = (
    rect: DOMRect,
    detail: Omit<AllocationBreakdown, 'top' | 'left' | 'above'>,
  ) => {
    const width = 340;
    const margin = 8;
    let left = rect.right - width;
    if (left < margin) left = margin;
    if (left + width > window.innerWidth - margin) left = window.innerWidth - margin - width;
    const spaceBelow = window.innerHeight - rect.bottom;
    const above = spaceBelow < 260 && rect.top > spaceBelow;
    const top = above ? rect.top - 6 : rect.bottom + 6;
    setBreakdown({ ...detail, top, left, above });
  };
  const { data: projectsPage } = useQuery({
    queryKey: ['projects', 'utilization-hints', workCategoryId ?? 'all'],
    queryFn: () =>
      fetchProjects({
        size: 500,
        workCategoryId: workCategoryId || undefined,
      }),
  });
  const projectHints = useMemo<CapacityProjectHint[]>(
    () =>
      (projectsPage?.content ?? [])
        .filter((project) => project.workCategoryName?.trim())
        .map((project) => ({
          projectId: project.id,
          projectName: project.name,
          manager: project.engineeringManagerName?.trim() || 'Unassigned',
          functionalUnit: project.workCategoryName!.trim(),
        })),
    [projectsPage],
  );
  const groups = groupCapacityByFuManagerProject(rows, projectHints, functionalUnits);
  const months = useMemo(
    () => (monthly ? allocationMonths(rangeFrom, rangeTo) : []),
    [monthly, rangeFrom, rangeTo],
  );
  const columns = useMemo<GridColumn[]>(() => {
    if (monthly) {
      return [
        ...IDENTITY_COLUMNS,
        ...months.map((month) => ({
          id: `month:${month.key}`,
          label: month.label,
          title: `${month.from} to ${month.to}`,
        })),
        { id: 'total', label: 'Total' },
      ];
    }
    return [
      ...IDENTITY_COLUMNS,
      { id: 'allocated', label: 'Allocated' },
      { id: 'available', label: 'Available' },
      { id: 'status', label: 'Status' },
    ];
  }, [monthly, months]);
  const hidden = useMemo(() => new Set(hiddenColumns), [hiddenColumns]);
  const shown = (id: string) => !hidden.has(id);
  const visibleCount = columns.filter((column) => shown(column.id)).length;

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(hiddenColumns));
  }, [hiddenColumns, storageKey]);

  const toggleColumn = (id: string) => {
    setHiddenColumns((current) =>
      current.includes(id) ? current.filter((columnId) => columnId !== id) : [...current, id],
    );
  };

  const downloadExcel = async () => {
    const visibleColumns = columns.filter((column) => shown(column.id));
    if (visibleColumns.length === 0) return;
    const exportRows: {
      values: (string | number)[];
      notes: (string | undefined)[];
      functionalUnitName: string;
      functionalUnitSpan: number;
      managerSpan: number;
    }[] = [];
    const timelineByUnit = new Map<string, TimelineExportPerson[]>();
    let rowNumber = 0;
    for (const fu of groups) {
      const fuProjects = functionalUnitProjects(fu.functionalUnit, projectHints);
      const unitLabel = fuProjects.length
        ? `${fu.functionalUnit}\n(${fuProjects.join(', ')})`
        : fu.functionalUnit;
      const managers = fu.managers
        .map((manager) => {
          const byId = new Map<string, (typeof manager.projects)[0]['leaves'][0]>();
          for (const project of manager.projects) {
            for (const leaf of project.leaves) {
              const existing = byId.get(leaf.employeeId);
              if (existing) existing.items.push(...leaf.items);
              else byId.set(leaf.employeeId, { ...leaf, items: [...leaf.items] });
            }
          }
          return {
            manager: manager.manager,
            leaves: [...byId.values()].sort((a, b) =>
              a.employeeName.localeCompare(b.employeeName, undefined, { sensitivity: 'base' }),
            ),
          };
        })
        .filter((manager) => manager.leaves.length > 0);
      const fuRowSpan = managers.reduce((sum, manager) => sum + manager.leaves.length, 0);
      let fuStarted = false;
      for (const manager of managers) {
        const { firstName, lastName } = splitPersonName(manager.manager);
        const managerLabel = [firstName, lastName, `(${manager.leaves.length})`].filter(Boolean).join('\n');
        let managerStarted = false;
        for (const leaf of manager.leaves) {
          const row = leaf.row;
          const scoped = { ...row, allocations: leaf.items, periodAllocations: leaf.items };
          const { totalPercentage, availablePercentage } = capacityPeriodView(scoped, rangeFrom, rangeTo);
          const inactive = (row.status ?? 'ACTIVE').toUpperCase() === 'INACTIVE';
          rowNumber += 1;
          const byId = new Map<string, string | number>();
          const noteById = new Map<string, string>();
          byId.set('functionalUnit', unitLabel);
          byId.set('manager', managerLabel);
          byId.set('index', rowNumber);
          byId.set('engineer', inactive ? `${row.employeeName} (Inactive)` : row.employeeName);
          byId.set('designation', row.designationName ?? '—');
          byId.set('vp', row.vpName ?? '—');
          if (monthly) {
            for (const month of months) {
              byId.set(`month:${month.key}`, averageAllocatedPct(leaf.items, month.from, month.to));
              noteById.set(`month:${month.key}`, allocationNote(leaf.items, month.from, month.to));
            }
            byId.set('total', totalPercentage);
            noteById.set('total', allocationNote(leaf.items, rangeFrom, rangeTo));
          } else {
            byId.set('allocated', totalPercentage);
            noteById.set('allocated', allocationNote(leaf.items, rangeFrom, rangeTo));
            byId.set('available', availablePercentage);
            byId.set(
              'status',
              inactive
                ? 'Inactive'
                : row.benchStatus === 'BENCH' && totalPercentage === 0
                  ? 'On bench'
                  : availabilityLabel(totalPercentage),
            );
          }
          exportRows.push({
            values: visibleColumns.map((column) => byId.get(column.id) ?? ''),
            notes: visibleColumns.map((column) => noteById.get(column.id) || undefined),
            functionalUnitName: fu.functionalUnit,
            functionalUnitSpan: fuStarted ? 0 : fuRowSpan,
            managerSpan: managerStarted ? 0 : manager.leaves.length,
          });
          if (!managerStarted) {
            const unitKey = fu.functionalUnit.trim().toLowerCase();
            const people = timelineByUnit.get(unitKey) ?? [];
            for (const member of manager.leaves) {
              people.push({
                employeeId: member.row.employeeId,
                name:
                  (member.row.status ?? 'ACTIVE').toUpperCase() === 'INACTIVE'
                    ? `${member.row.employeeName} (Inactive)`
                    : member.row.employeeName,
                allocations: member.items,
                leaves: [],
              });
            }
            timelineByUnit.set(unitKey, people);
          }
          fuStarted = true;
          managerStarted = true;
        }
      }
    }
    const chartGrid = monthlyFunctionalUnitGrid(
      rows,
      rangeFrom,
      rangeTo,
      functionalUnits.map((unit) => ({ name: unit.name, managers: unit.managers })),
    );
    const chartsByUnit = new Map(
      chartGrid.rows.map((unit) => [
        unit.name.trim().toLowerCase(),
        chartGrid.months.map((month, index) => ({
          label: month.label,
          allocated: unit.cells[index]?.allocatedPeople.length ?? 0,
          notAllocated: unit.cells[index]?.notAllocatedPeople.length ?? 0,
        })),
      ]),
    );
    setDownloading(true);
    try {
      const leaveRows = await fetchEmployeeLeaves({ from: rangeFrom, to: rangeTo }).catch(() => []);
      const leavesByEmployee = new Map<string, { fromDate: string; toDate: string; label: string }[]>();
      for (const leave of leaveRows) {
        const list = leavesByEmployee.get(leave.employeeId) ?? [];
        list.push({
          fromDate: leave.fromDate,
          toDate: leave.toDate,
          label: leave.leaveTypeName?.trim() || leave.note?.trim() || 'Leave',
        });
        leavesByEmployee.set(leave.employeeId, list);
      }
      for (const people of timelineByUnit.values()) {
        for (const person of people) {
          person.leaves = leavesByEmployee.get(person.employeeId) ?? [];
        }
      }
      await downloadAllocationGridExcel({
        monthly,
        chartsByUnit,
        timelineByUnit,
        rangeFrom,
        rangeTo,
        functionalUnitCounts: monthly
          ? {
              months: chartGrid.months.map((month) => ({ label: month.label })),
              rows: chartGrid.rows.map((unit) => ({
                name: unit.name,
                allocated: unit.cells.map((cell) => cell.allocatedPeople.length),
                notAllocated: unit.cells.map((cell) => cell.notAllocatedPeople.length),
              })),
            }
          : undefined,
        columns: visibleColumns.map((column) => ({
          id: column.id,
          label: column.label,
          percent: column.id === 'allocated' || column.id === 'available' || column.id === 'total' || column.id.startsWith('month:'),
        })),
        rows: exportRows,
      });
    } finally {
      setDownloading(false);
    }
  };

  let index = 0;

  return (
    <div className="rounded-xl border border-border">
      <div className="flex items-center justify-end gap-2 border-b border-border px-3 py-1.5">
        <button
          type="button"
          onClick={() => void downloadExcel()}
          disabled={downloading || visibleCount === 0 || rows.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 text-sm text-text2 hover:bg-bg3 hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download size={14} />
          {downloading ? 'Downloading…' : 'Download Excel'}
        </button>
        <ColumnPicker
          columns={columns}
          hidden={hidden}
          visibleCount={visibleCount}
          onToggle={toggleColumn}
          onShowAll={() => setHiddenColumns([])}
          onHideAll={() => setHiddenColumns(columns.map((column) => column.id))}
        />
      </div>
      <div className="max-h-[min(70vh,720px)] overflow-auto">
        <table className="w-max min-w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 bg-bg2 text-xs font-semibold uppercase tracking-wide text-text2 shadow-[0_1px_0_var(--border)]">
            <tr className="whitespace-nowrap">
              {shown('functionalUnit') && (
                <th className="sticky left-0 z-20 min-w-[16rem] border-b border-r border-border bg-bg2 px-4 py-2">
                  Functional unit
                </th>
              )}
              {shown('manager') && (
                <th className="min-w-[10rem] border-b border-r border-border px-4 py-2">Manager</th>
              )}
              {shown('index') && (
                <th className="w-12 border-b border-border px-3 py-2 text-center">#</th>
              )}
              {shown('engineer') && <th className="border-b border-border px-4 py-2">Engineer</th>}
              {shown('designation') && (
                <th className="min-w-[14rem] border-b border-border px-4 py-2">Designation</th>
              )}
              {shown('vp') && <th className="border-b border-border px-4 py-2">VP</th>}
              {monthly ? (
                <>
                  {months.map((month) =>
                    shown(`month:${month.key}`) ? (
                      <th
                        key={month.key}
                        title={`${month.from} to ${month.to}`}
                        className="min-w-[5.5rem] border-b border-border px-3 py-2 text-right"
                      >
                        {month.label}
                      </th>
                    ) : null,
                  )}
                  {shown('total') && (
                    <th className="min-w-[5.5rem] border-b border-border px-3 py-2 text-right">Total</th>
                  )}
                </>
              ) : (
                <>
                  {shown('allocated') && (
                    <th className="border-b border-border px-4 py-2 text-right">Allocated</th>
                  )}
                  {shown('available') && (
                    <th className="border-b border-border px-4 py-2 text-right">Available</th>
                  )}
                  {shown('status') && <th className="border-b border-border px-4 py-2">Status</th>}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {groups.flatMap((fu) => {
              const fuProjects = functionalUnitProjects(fu.functionalUnit, projectHints);
              const managers = fu.managers
                .map((manager) => {
                  const byId = new Map<string, (typeof manager.projects)[0]['leaves'][0]>();
                  for (const project of manager.projects) {
                    for (const leaf of project.leaves) {
                      const existing = byId.get(leaf.employeeId);
                      if (existing) {
                        existing.items.push(...leaf.items);
                      } else {
                        byId.set(leaf.employeeId, { ...leaf, items: [...leaf.items] });
                      }
                    }
                  }
                  return {
                    manager: manager.manager,
                    leaves: [...byId.values()].sort((a, b) =>
                      a.employeeName.localeCompare(b.employeeName, undefined, { sensitivity: 'base' }),
                    ),
                  };
                })
                .filter((manager) => manager.leaves.length > 0);
              const fuRowSpan = managers.reduce((sum, manager) => sum + manager.leaves.length, 0);
              if (fuRowSpan === 0) return [];
              const allocationRows = unitAllocationRows(managers);
              let fuStarted = false;
              return managers.flatMap((manager) => {
                let managerStarted = false;
                const { firstName, lastName } = splitPersonName(manager.manager);
                return manager.leaves.map((leaf) => {
                  const row = leaf.row;
                  const scoped = {
                    ...row,
                    allocations: leaf.items,
                    periodAllocations: leaf.items,
                  };
                  const { totalPercentage, availablePercentage, overAllocated } = capacityPeriodView(
                    scoped,
                    rangeFrom,
                    rangeTo,
                  );
                  const inactive = (row.status ?? 'ACTIVE').toUpperCase() === 'INACTIVE';
                  index += 1;
                  const n = index;
                  const showFu = !fuStarted;
                  const showManager = !managerStarted;
                  fuStarted = true;
                  managerStarted = true;
                  return (
                    <tr
                      key={`${fu.functionalUnit}:${manager.manager}:${row.employeeId}`}
                      className={`border-t border-border hover:bg-bg2/50 ${
                        inactive ? 'bg-bg2/40 text-text3' : 'bg-bg'
                      }`}
                    >
                      {shown('functionalUnit') && showFu && (
                        <td
                          rowSpan={fuRowSpan}
                          className="sticky left-0 z-[1] min-w-[16rem] max-w-[22rem] border-r border-border bg-bg px-4 py-2 align-top font-semibold"
                        >
                          <div>
                            <button
                              type="button"
                              onClick={() => setUnitPanel({ name: fu.functionalUnit, rows: allocationRows })}
                              className="text-left text-accent hover:underline"
                            >
                              {fu.functionalUnit}
                            </button>
                            {fuProjects.length > 0 && (
                              <p className="mt-0.5 text-xs font-medium text-text2">({fuProjects.join(', ')})</p>
                            )}
                          </div>
                        </td>
                      )}
                      {shown('manager') && showManager && (
                        <td
                          rowSpan={manager.leaves.length}
                          className="min-w-[10rem] border-r border-border px-4 py-2 align-top font-semibold"
                        >
                          <div>
                            <p>{firstName}</p>
                            {lastName ? <p>{lastName}</p> : null}
                            <p className="mt-0.5 text-xs font-medium text-text2">({manager.leaves.length})</p>
                          </div>
                        </td>
                      )}
                      {shown('index') && (
                        <td className={`${cellClass} text-center text-xs tabular-nums text-text2`}>{n}</td>
                      )}
                      {shown('engineer') && (
                        <td className={cellClass}>
                          <button
                            type="button"
                            onClick={() => onSelect?.(row)}
                            className={`max-w-[220px] truncate font-medium hover:underline ${
                              inactive ? 'text-text3' : 'text-accent'
                            }`}
                            title={row.employeeName}
                          >
                            {row.employeeName}
                            {inactive ? ' (Inactive)' : ''}
                          </button>
                        </td>
                      )}
                      {shown('designation') && (
                        <td className={`${cellClass} text-text2`}>{row.designationName ?? '—'}</td>
                      )}
                      {shown('vp') && <td className={`${cellClass} text-text2`}>{row.vpName ?? '—'}</td>}
                      {monthly ? (
                        <>
                          {months.map((month) => {
                            if (!shown(`month:${month.key}`)) return null;
                            const monthPercentage = averageAllocatedPct(leaf.items, month.from, month.to);
                            return (
                              <td key={month.key} className="px-3 py-2 text-right">
                                <PercentButton
                                  percentage={monthPercentage}
                                  className={allocationTone(inactive, monthPercentage)}
                                  onOpen={(rect) =>
                                    openBreakdown(rect, {
                                      employeeName: row.employeeName,
                                      heading: month.label,
                                      from: month.from,
                                      to: month.to,
                                      allocations: leaf.items,
                                    })
                                  }
                                />
                              </td>
                            );
                          })}
                          {shown('total') && (
                            <td className="px-3 py-2 text-right">
                              <PercentButton
                                percentage={totalPercentage}
                                className={allocationTone(inactive, totalPercentage)}
                                onOpen={(rect) =>
                                  openBreakdown(rect, {
                                    employeeName: row.employeeName,
                                    heading: 'Total',
                                    from: rangeFrom,
                                    to: rangeTo,
                                    allocations: leaf.items,
                                  })
                                }
                              />
                            </td>
                          )}
                        </>
                      ) : (
                        <>
                          {shown('allocated') && (
                            <td className={`${cellClass} text-right`}>
                              <PercentButton
                                percentage={totalPercentage}
                                className={
                                  inactive
                                    ? 'text-text3'
                                    : overAllocated
                                      ? 'text-danger'
                                      : totalPercentage >= 90
                                        ? 'text-warning'
                                        : 'text-text'
                                }
                                onOpen={(rect) =>
                                  openBreakdown(rect, {
                                    employeeName: row.employeeName,
                                    heading: 'Allocated',
                                    from: rangeFrom,
                                    to: rangeTo,
                                    allocations: leaf.items,
                                  })
                                }
                              />
                            </td>
                          )}
                          {shown('available') && (
                            <td className={`${cellClass} text-right`}>
                              <PercentButton
                                percentage={availablePercentage}
                                className={inactive ? 'text-text3' : 'text-accent'}
                                onOpen={(rect) =>
                                  openBreakdown(rect, {
                                    employeeName: row.employeeName,
                                    heading: 'Available',
                                    from: rangeFrom,
                                    to: rangeTo,
                                    allocations: leaf.items,
                                  })
                                }
                              />
                            </td>
                          )}
                          {shown('status') && (
                            <td className={`${cellClass} text-text2`}>
                              {inactive
                                ? 'Inactive'
                                : row.benchStatus === 'BENCH' && totalPercentage === 0
                                  ? 'On bench'
                                  : availabilityLabel(totalPercentage)}
                            </td>
                          )}
                        </>
                      )}
                    </tr>
                  );
                });
              });
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-2 text-xs text-text2">
        {visibleCount === 0
          ? 'Select at least one column.'
          : `${rows.length} team member${rows.length !== 1 ? 's' : ''}`}
      </p>
      {breakdown &&
        createPortal(
          <AllocationBreakdownPopover breakdown={breakdown} onClose={() => setBreakdown(null)} />,
          document.body,
        )}
      {unitPanel && (
        <SlideOverPanel
          title={unitPanel.name}
          subtitle="Allocations"
          size="half"
          protectUnsaved={false}
          onClose={() => setUnitPanel(null)}
        >
          <div className="overflow-x-auto rounded-lg border border-border">
            <UnitAllocationTable rows={unitPanel.rows} />
          </div>
        </SlideOverPanel>
      )}
    </div>
  );
}

function PercentButton({
  percentage,
  className,
  onOpen,
}: {
  percentage: number;
  className: string;
  onOpen: (rect: DOMRect) => void;
}) {
  return (
    <button
      type="button"
      title="Show allocations"
      onClick={(event) => onOpen(event.currentTarget.getBoundingClientRect())}
      className={`font-semibold tabular-nums hover:underline ${className}`}
    >
      {percentage}%
    </button>
  );
}

function AllocationBreakdownPopover({
  breakdown,
  onClose,
}: {
  breakdown: AllocationBreakdown;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const items = useMemo(() => {
    const seen = new Set<string>();
    return allocationsInWindow(breakdown.allocations, breakdown.from, breakdown.to).filter((allocation) => {
      const label = `${allocatedWorkLabel(allocation)}|${allocation.fromDate}|${allocation.toDate ?? ''}`;
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    });
  }, [breakdown]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      className="fixed z-50 w-[340px] max-h-[min(24rem,70vh)] overflow-auto rounded-xl border border-border bg-bg2 p-3 text-sm shadow-lg"
      style={{
        top: breakdown.top,
        left: breakdown.left,
        transform: breakdown.above ? 'translateY(-100%)' : undefined,
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{breakdown.employeeName}</p>
          <p className="text-xs text-text2">{breakdown.heading}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-text2 hover:bg-bg3 hover:text-text"
          aria-label="Close"
        >
          <X size={14} />
        </button>
      </div>
      {items.length === 0 ? (
        <p className="mt-3 text-text2">Nothing allocated in this month.</p>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {items.map((allocation) => {
            const href = allocationTargetHref(allocation);
            const title = allocatedWorkLabel(allocation);
            return (
              <li key={allocation.id}>
                {href ? (
                  <Link to={href} className="font-medium hover:text-accent" onClick={onClose}>
                    {title}
                  </Link>
                ) : (
                  <p className="font-medium">{title}</p>
                )}
                <p className="text-xs text-text2">{allocationDuration(allocation)}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ColumnPicker({
  columns,
  hidden,
  visibleCount,
  onToggle,
  onShowAll,
  onHideAll,
}: {
  columns: GridColumn[];
  hidden: Set<string>;
  visibleCount: number;
  onToggle: (id: string) => void;
  onShowAll: () => void;
  onHideAll: () => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const countLabel = visibleCount === columns.length ? 'All columns' : `${visibleCount} columns`;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex items-center gap-2 rounded-lg border border-border bg-bg px-3 py-1.5 text-sm text-text2 hover:bg-bg3 hover:text-text"
      >
        Columns
        <span className="text-xs">{countLabel}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 max-h-80 w-64 overflow-auto rounded-lg border border-border bg-bg2 p-2 shadow-lg">
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-border px-2 pb-2">
            <span className="text-xs font-medium uppercase tracking-wide text-text2">Show columns</span>
            <span className="flex gap-2">
              <button type="button" onClick={onShowAll} className="text-xs text-accent hover:underline">
                All
              </button>
              <button type="button" onClick={onHideAll} className="text-xs text-accent hover:underline">
                None
              </button>
            </span>
          </div>
          {columns.map((column) => (
            <label
              key={column.id}
              title={column.title}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-bg3"
            >
              <input
                type="checkbox"
                checked={!hidden.has(column.id)}
                onChange={() => onToggle(column.id)}
              />
              <span>{column.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
