import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { Pencil, Trash2, X } from 'lucide-react';
import { fetchLeaveTypes } from '@/api/resources.api';
import {
  LeaveDateField,
  collectTakenLeaveDates,
  rangeIncludesTaken,
} from '@/components/LeaveDateField';
import type { Allocation, Capacity, EmployeeLeave, Issue } from '@/types';
import { ResourceIssueAllocateForm } from '@/components/ResourceIssueAllocateForm';
import { ResourceAvatar } from '@/components/ResourceAvatar';
import { UnsavedChangesDialog } from '@/components/UnsavedChangesDialog';
import {
  useCreateAllocation,
  useCreateEmployeeLeave,
  useDeleteAllocation,
  useDeleteEmployeeLeave,
  useEmployeeLeaves,
  useUpdateAllocation,
  useUpdateEmployeeLeave,
} from '@/hooks/useResources';
import { useUnsavedCloseGuard } from '@/hooks/useUnsavedCloseGuard';
import {
  capacityPeriodView,
  formatAllocationDateRange,
  projectColor,
  roleLabel,
  allocationTargetHref,
  allocationTargetLabel,
} from '@/utils/allocationUi';
import { isOpenIssueStatus } from '@/utils/issueLifecycle';

function leaveErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const data = error.response?.data as { detail?: string } | undefined;
    return data?.detail || error.message || 'Could not save leave.';
  }
  return 'Could not save leave.';
}

function leaveDayCount(fromDate: string, toDate: string): number {
  const from = new Date(`${fromDate}T00:00:00`).getTime();
  const to = new Date(`${toDate}T00:00:00`).getTime();
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return 0;
  return Math.round((to - from) / 86_400_000) + 1;
}

function formatLeaveRange(fromDate: string, toDate: string): string {
  const format = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  return fromDate === toDate ? format(fromDate) : `${format(fromDate)} – ${format(toDate)}`;
}

interface TeamMemberPanelProps {
  row: Capacity;
  rangeFrom: string;
  rangeTo: string;
  issues: Issue[];
  issuesLoading?: boolean;
  canEdit?: boolean;
  /** System profile / roster links — managers only; hide for employee viewers. */
  showProfileLink?: boolean;
  initialEditingAllocationId?: string | null;
  onClose: () => void;
  onEditAllocationClosed?: () => void;
}

export function TeamMemberPanel({
  row,
  rangeFrom,
  rangeTo,
  issues,
  issuesLoading,
  canEdit = false,
  showProfileLink = false,
  initialEditingAllocationId = null,
  onClose,
  onEditAllocationClosed,
}: TeamMemberPanelProps) {
  const [editingAllocation, setEditingAllocation] = useState<Allocation | null>(null);
  const [allocating, setAllocating] = useState(false);
  const [panelTab, setPanelTab] = useState<'allocations' | 'leave'>('allocations');
  const [addingLeave, setAddingLeave] = useState(false);
  const [editingLeaveId, setEditingLeaveId] = useState<string | null>(null);
  const [leaveFrom, setLeaveFrom] = useState('');
  const [leaveTo, setLeaveTo] = useState('');
  const [leaveNote, setLeaveNote] = useState('');
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const { data: leaveTypes = [] } = useQuery({
    queryKey: ['leave-types'],
    queryFn: fetchLeaveTypes,
    enabled: panelTab === 'leave',
  });
  const createAllocation = useCreateAllocation();
  const updateAllocation = useUpdateAllocation();
  const deleteAllocation = useDeleteAllocation();
  const { data: leaves = [] } = useEmployeeLeaves(
    { employeeId: row.employeeId },
    { enabled: Boolean(row.employeeId) },
  );
  const createLeave = useCreateEmployeeLeave();
  const updateLeave = useUpdateEmployeeLeave();
  const deleteLeave = useDeleteEmployeeLeave();
  const leaveFormOpen = addingLeave || editingLeaveId != null;
  const leaveSummary = useMemo(() => {
    const byName = new Map<string, { name: string; days: number; sort: number }>();
    leaveTypes.forEach((type, index) => {
      byName.set(type.name, {
        name: type.name,
        days: 0,
        sort: type.sortOrder ?? index,
      });
    });
    for (const leave of leaves) {
      const name = leave.leaveTypeName?.trim() || 'No type';
      const row = byName.get(name) ?? { name, days: 0, sort: 1000 };
      row.days += leaveDayCount(leave.fromDate, leave.toDate);
      byName.set(name, row);
    }
    const rows = [...byName.values()]
      .filter((row) => row.name !== 'No type' || row.days > 0)
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    const total = rows.reduce((sum, row) => ({ days: sum.days + row.days }), { days: 0 });
    return { rows, total };
  }, [leaveTypes, leaves]);
  const leaveDatesOutOfOrder = Boolean(leaveFrom && leaveTo && leaveFrom > leaveTo);
  const takenLeaveDates = useMemo(
    () => collectTakenLeaveDates(leaves, editingLeaveId),
    [leaves, editingLeaveId],
  );
  const leaveOverlapsTaken =
    !leaveDatesOutOfOrder && rangeIncludesTaken(leaveFrom, leaveTo, takenLeaveDates);
  const selectedLeaveDays =
    leaveFrom && leaveTo && !leaveDatesOutOfOrder && !leaveOverlapsTaken
      ? leaveDayCount(leaveFrom, leaveTo)
      : 0;
  const formOpen = allocating || editingAllocation != null || leaveFormOpen;
  const unsaved = useUnsavedCloseGuard(formOpen);
  const { setDirty, confirmOpen, keepEditing, requestClose: guardClose } = unsaved;
  const inactive = (row.status ?? 'ACTIVE').toUpperCase() === 'INACTIVE';
  const canMutateAllocations = canEdit && !inactive;

  useEffect(() => {
    if (!formOpen) setDirty(false);
  }, [formOpen, setDirty]);

  const { allocations } = capacityPeriodView(
    row,
    rangeFrom,
    rangeTo,
  );

  useEffect(() => {
    setAllocating(false);
    setPanelTab('allocations');
    setAddingLeave(false);
    setEditingLeaveId(null);
    setLeaveFrom('');
    setLeaveTo('');
    setLeaveNote('');
    setLeaveTypeId('');
    createLeave.reset();
    updateLeave.reset();
  }, [row.employeeId]);

  useEffect(() => {
    if (!initialEditingAllocationId || !canMutateAllocations) {
      setEditingAllocation(null);
      return;
    }
    const allocation = allocations.find((item) => item.id === initialEditingAllocationId) ?? null;
    setEditingAllocation(allocation);
    if (allocation) setAllocating(false);
  }, [initialEditingAllocationId, allocations, canMutateAllocations, row.employeeId]);

  const openIssues = issues.filter((i) => isOpenIssueStatus(i.statusName));

  const handleRemoveAllocation = (allocation: Allocation) => {
    if (!window.confirm(`Remove ${row.employeeName} from "${allocationTargetLabel(allocation)}"?`)) return;
    deleteAllocation.mutate(allocation.id, {
      onSuccess: () => {
        if (editingAllocation?.id === allocation.id) {
          setEditingAllocation(null);
        }
      },
    });
  };

  const requestClose = useCallback(() => {
    guardClose(onClose);
  }, [guardClose, onClose]);

  const openLeaveEditor = (leave: EmployeeLeave) => {
    setPanelTab('leave');
    setAddingLeave(false);
    setEditingLeaveId(leave.id);
    setLeaveFrom(leave.fromDate);
    setLeaveTo(leave.toDate);
    setLeaveNote(leave.note ?? '');
    setLeaveTypeId(leave.leaveTypeId ?? '');
    createLeave.reset();
    updateLeave.reset();
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (confirmOpen) {
        keepEditing();
        return;
      }
      requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmOpen, keepEditing, requestClose]);

  return (
    <>
      <button
        type="button"
        aria-label="Close panel"
        className="fixed inset-0 z-40 bg-black/50"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            requestClose();
          }
        }}
      />
      <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l glass-panel">
        <div className="flex items-start justify-between gap-3 border-b border-border p-5">
          <div className="flex items-center gap-3">
            <ResourceAvatar name={row.employeeName} size="md" imageUrl={row.profilePictureUrl} />
            <div>
              <h2 className="text-lg font-bold">{row.employeeName}</h2>
              <p className="text-sm text-text2">{roleLabel(row)}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="rounded-lg p-1.5 text-text2 hover:bg-bg3 hover:text-text"
          >
            <X size={20} />
          </button>
        </div>

        <nav className="flex gap-6 border-b border-border px-5">
          {(
            [
              { key: 'allocations' as const, label: 'Allocations' },
              { key: 'leave' as const, label: 'Leave' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setPanelTab(tab.key)}
              className={`border-b-2 py-3 text-sm font-medium transition ${
                panelTab === tab.key
                  ? 'border-accent text-accent'
                  : 'border-transparent text-text2 hover:text-text'
              }`}
            >
              {tab.label}
              {tab.key === 'leave' && (
                <span className="ml-1.5 tabular-nums text-text2">({leaves.length})</span>
              )}
            </button>
          ))}
        </nav>

        <div
          ref={unsaved.contentRef}
          className={`flex-1 overflow-y-auto p-5 ${inactive ? 'opacity-80' : ''}`}
          onInputCapture={unsaved.markDirtyFromEvent}
          onChangeCapture={unsaved.markDirtyFromEvent}
        >
          {inactive && (
            <p className="mb-4 rounded-lg border border-border bg-bg3 px-3 py-2 text-sm text-text2">
              This employee is inactive. Existing allocations are retained; new allocations are not allowed.
            </p>
          )}

          {panelTab === 'allocations' && canMutateAllocations && allocating && !editingAllocation && (
            <div>
              <ResourceIssueAllocateForm
                row={row}
                loading={createAllocation.isPending}
                submitError={createAllocation.error}
                onCancel={() => {
                  setAllocating(false);
                  createAllocation.reset();
                }}
                onSubmit={(payload) => {
                  createAllocation.mutate(payload, {
                    onSuccess: () => {
                      setAllocating(false);
                      createAllocation.reset();
                    },
                  });
                }}
              />
            </div>
          )}

          {panelTab === 'allocations' && (
          <section className={allocating ? 'mt-6' : ''}>
            <h3 className="text-sm font-semibold">Allocations</h3>
            {canMutateAllocations && editingAllocation && (
              <div className="mt-3">
                <ResourceIssueAllocateForm
                  key={editingAllocation.id}
                  row={row}
                  editingAllocation={editingAllocation}
                  loading={updateAllocation.isPending}
                  submitError={updateAllocation.error}
                  onCancel={() => {
                    setEditingAllocation(null);
                    updateAllocation.reset();
                    onEditAllocationClosed?.();
                  }}
                  onUpdate={(allocationId, payload) => {
                    updateAllocation.mutate(
                      { id: allocationId, payload },
                      {
                        onSuccess: () => {
                          setEditingAllocation(null);
                          updateAllocation.reset();
                          onEditAllocationClosed?.();
                        },
                      },
                    );
                  }}
                />
              </div>
            )}

            {allocations.length === 0 ? (
              <p className="mt-2 text-sm text-text2">No allocations in this period.</p>
            ) : (
              <ul className="mt-3 space-y-4">
                {allocations.map((allocation) =>
                  editingAllocation?.id === allocation.id ? null : (
                    <li key={allocation.id}>
                      <div className="flex items-start justify-between gap-3 text-sm">
                        {allocationTargetHref(allocation) ? (
                          <Link to={allocationTargetHref(allocation)!} className="font-medium hover:text-accent">
                            {allocationTargetLabel(allocation)}
                          </Link>
                        ) : (
                          <span className="font-medium">{allocationTargetLabel(allocation)}</span>
                        )}
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="text-text2">{allocation.percentage}%</span>
                          {canMutateAllocations && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  updateAllocation.reset();
                                  setAllocating(false);
                                  setEditingAllocation(allocation);
                                }}
                                disabled={updateAllocation.isPending || deleteAllocation.isPending}
                                className="rounded-lg p-1 text-text2 hover:bg-bg3 hover:text-accent disabled:opacity-50"
                                title="Edit allocation"
                              >
                                <Pencil size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveAllocation(allocation)}
                                disabled={updateAllocation.isPending || deleteAllocation.isPending}
                                className="rounded-lg p-1 text-text2 hover:bg-danger/10 hover:text-danger disabled:opacity-50"
                                title="Remove allocation"
                              >
                                <Trash2 size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-text2">{allocation.projectName}</p>
                      {allocation.taskCategoryName && (
                        <p className="text-xs text-text2">{allocation.taskCategoryName}</p>
                      )}
                      {allocation.taskTypeName && (
                        <p className="text-xs text-text2">{allocation.taskTypeName}</p>
                      )}
                      {allocation.roleOnProject && (
                        <p className="text-xs text-text2">{allocation.roleOnProject}</p>
                      )}
                      <p className="text-xs text-text2">{formatAllocationDateRange(allocation)}</p>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-bg3">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(allocation.percentage, 100)}%`,
                            backgroundColor: projectColor(allocation.projectId, allocation.projectName),
                          }}
                        />
                      </div>
                    </li>
                  ),
                )}
              </ul>
            )}
          </section>
          )}

          {panelTab === 'allocations' && (
          <section className="mt-6">
            <h3 className="text-sm font-semibold">Active issues assigned</h3>
            {issuesLoading && <p className="mt-2 text-sm text-text2">Loading…</p>}
            {!issuesLoading && openIssues.length === 0 && (
              <p className="mt-2 text-sm text-text2">No open issues assigned.</p>
            )}
            <ul className="mt-3 space-y-2">
              {openIssues.slice(0, 5).map((issue) => (
                <li key={issue.id}>
                  <Link
                    to={`/issues/${issue.id}`}
                    className="block rounded-lg border border-border bg-bg3 px-3 py-2 text-sm hover:border-accent/40"
                  >
                    <p className="font-medium">{issue.title}</p>
                    <p className="text-xs text-text2">{issue.statusName}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          )}

          {panelTab === 'leave' && (
          <section>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">Leave</h3>
              {canMutateAllocations && !leaveFormOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingLeaveId(null);
                    setLeaveFrom('');
                    setLeaveTo('');
                    setLeaveNote('');
                    setLeaveTypeId('');
                    setAddingLeave(true);
                    createLeave.reset();
                    updateLeave.reset();
                  }}
                  className="text-sm font-medium text-accent hover:underline"
                >
                  Add leave
                </button>
              )}
            </div>
            {leaveSummary.rows.length > 0 && (
              <div className="mt-3 overflow-hidden rounded-lg border border-border">
                <div className="grid grid-cols-[1fr_4.5rem] bg-bg3 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-text2">
                  <span>Type</span>
                  <span className="text-right">Days</span>
                </div>
                {leaveSummary.rows.map((summary) => (
                  <div
                    key={summary.name}
                    className="grid grid-cols-[1fr_4.5rem] border-t border-border px-3 py-2 text-sm"
                  >
                    <span>{summary.name}</span>
                    <span className="text-right tabular-nums">{summary.days}</span>
                  </div>
                ))}
                <div className="grid grid-cols-[1fr_4.5rem] border-t border-border px-3 py-2 text-sm font-semibold">
                  <span>Total</span>
                  <span className="text-right tabular-nums">{leaveSummary.total.days}</span>
                </div>
              </div>
            )}
            {canMutateAllocations && leaveFormOpen && (
              <form
                className="mt-3 space-y-3 rounded-lg border border-border bg-bg3 p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!row.employeeId || !leaveFrom || !leaveTo || !leaveTypeId) return;
                  if (leaveFrom > leaveTo || rangeIncludesTaken(leaveFrom, leaveTo, takenLeaveDates)) return;
                  const payload = {
                    employeeId: row.employeeId,
                    fromDate: leaveFrom,
                    toDate: leaveTo,
                    note: leaveNote.trim() || undefined,
                    leaveTypeId,
                  };
                  const onSuccess = () => {
                    setAddingLeave(false);
                    setEditingLeaveId(null);
                    setLeaveFrom('');
                    setLeaveTo('');
                    setLeaveNote('');
                    setLeaveTypeId('');
                    createLeave.reset();
                    updateLeave.reset();
                  };
                  if (editingLeaveId) {
                    updateLeave.mutate({ id: editingLeaveId, payload }, { onSuccess });
                  } else {
                    createLeave.mutate(payload, { onSuccess });
                  }
                }}
              >
                <LeaveDateField
                  label="From"
                  value={leaveFrom}
                  onChange={setLeaveFrom}
                  takenDates={takenLeaveDates}
                  max={leaveTo || undefined}
                  anchorEnd={leaveTo || undefined}
                />
                <LeaveDateField
                  label="To"
                  value={leaveTo}
                  onChange={setLeaveTo}
                  takenDates={takenLeaveDates}
                  min={leaveFrom || undefined}
                  anchorStart={leaveFrom || undefined}
                />
                {leaveDatesOutOfOrder && (
                  <p className="text-sm text-danger">From date must be on or before the To date.</p>
                )}
                {leaveOverlapsTaken && (
                  <p className="text-sm text-danger">These dates include leave that is already taken.</p>
                )}
                {selectedLeaveDays > 0 && (
                  <p className="text-sm text-text2">
                    {selectedLeaveDays} day{selectedLeaveDays === 1 ? '' : 's'}
                  </p>
                )}
                <label className="block text-sm">
                  <span className="text-text2">Leave type</span>
                  <select
                    required
                    value={leaveTypeId}
                    onChange={(event) => setLeaveTypeId(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm"
                  >
                    <option value="" disabled>
                      Select leave type
                    </option>
                    {leaveTypes.map((type) => (
                      <option key={type.id} value={type.id}>
                        {type.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-text2">Note</span>
                  <input
                    type="text"
                    value={leaveNote}
                    maxLength={200}
                    placeholder="Optional note"
                    onChange={(event) => setLeaveNote(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm"
                  />
                </label>
                {(createLeave.error ?? updateLeave.error) != null && (
                  <p className="text-sm text-danger">
                    {leaveErrorMessage(createLeave.error ?? updateLeave.error)}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={
                      createLeave.isPending ||
                      updateLeave.isPending ||
                      leaveDatesOutOfOrder ||
                      leaveOverlapsTaken ||
                      !leaveTypeId
                    }
                    className="rounded-lg bg-accent px-3 py-2 text-sm font-medium disabled:opacity-50"
                    style={{ color: 'var(--accent-fg)' }}
                  >
                    {createLeave.isPending || updateLeave.isPending ? 'Saving…' : 'Save leave'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingLeave(false);
                      setEditingLeaveId(null);
                      createLeave.reset();
                      updateLeave.reset();
                    }}
                    className="rounded-lg border border-border px-3 py-2 text-sm"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {leaves.length === 0 ? (
              <p className="mt-2 text-sm text-text2">No leave recorded.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {leaves.map((leave) =>
                  editingLeaveId === leave.id ? null : (
                  <li
                    key={leave.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-medium">
                        {leave.leaveTypeName?.trim() || leave.note?.trim() || 'Leave'}
                      </p>
                      {leave.leaveTypeName?.trim() && leave.note?.trim() && (
                        <p className="text-xs text-text2">{leave.note.trim()}</p>
                      )}
                      <p className="text-xs text-text2">{formatLeaveRange(leave.fromDate, leave.toDate)}</p>
                    </div>
                    {canMutateAllocations && (
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={() => openLeaveEditor(leave)}
                          className="rounded-lg p-1 text-text2 hover:bg-bg hover:text-accent"
                          title="Edit leave"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!window.confirm(`Remove this leave for ${row.employeeName}?`)) return;
                            deleteLeave.mutate(leave.id);
                          }}
                          disabled={deleteLeave.isPending}
                          className="rounded-lg p-1 text-text2 hover:bg-danger/10 hover:text-danger disabled:opacity-50"
                          title="Remove leave"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </li>
                  ),
                )}
              </ul>
            )}
          </section>
          )}
        </div>

        {(showProfileLink || canEdit) && (
          <div className="flex flex-wrap gap-2 border-t border-border p-5">
            {showProfileLink &&
              (row.employeeId ? (
                <Link
                  to={`/resources/${row.employeeId}`}
                  className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-bg3"
                >
                  User profile
                </Link>
              ) : (
                <Link
                  to="/team/employees"
                  className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-bg3"
                >
                  Employee roster
                </Link>
              ))}
            {canMutateAllocations && panelTab === 'allocations' && (
              <button
                type="button"
                onClick={() => {
                  setEditingAllocation(null);
                  onEditAllocationClosed?.();
                  createAllocation.reset();
                  setAllocating(true);
                }}
                disabled={allocating}
                className="ml-auto rounded-lg bg-accent px-4 py-2 text-sm font-medium disabled:opacity-50"
                style={{ color: 'var(--accent-fg)' }}
              >
                Allocate
              </button>
            )}
          </div>
        )}
      </aside>

      <UnsavedChangesDialog
        open={unsaved.confirmOpen}
        saving={unsaved.saving}
        onSave={() => void unsaved.save()}
        onKeepChanging={unsaved.keepEditing}
        onCancel={unsaved.discard}
      />
    </>
  );
}
