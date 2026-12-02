import { FormEvent, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  LeaveDateField,
  collectTakenLeaveDates,
  rangeIncludesTaken,
} from '@/components/LeaveDateField';
import { SlideOverPanel } from '@/components/SlideOverPanel';
import { fetchLeaveTypes, fetchRosterAllocationResources } from '@/api/resources.api';
import {
  useCreateEmployeeLeave,
  useDeleteEmployeeLeave,
  useEmployeeLeaves,
  useUpdateEmployeeLeave,
} from '@/hooks/useResources';
import { usePermissions } from '@/hooks/usePermissions';
import { P } from '@/utils/permissions';
import type { EmployeeLeave } from '@/types';

function errorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const data = error.response?.data as { detail?: string } | undefined;
    return data?.detail || error.message || 'Request failed.';
  }
  return 'Request failed.';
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

export function EmployeeLeavePage() {
  const { can } = usePermissions();
  const canCreate = can(P.ALLOCATIONS_CREATE);
  const canUpdate = can(P.ALLOCATIONS_UPDATE);
  const canDelete = can(P.ALLOCATIONS_DELETE);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<EmployeeLeave | 'new' | null>(null);

  const { data: leaves = [], isLoading, error } = useEmployeeLeaves();
  const { data: employees = [] } = useQuery({
    queryKey: ['roster-allocation-resources'],
    queryFn: fetchRosterAllocationResources,
    enabled: editing != null,
  });

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return leaves;
    return leaves.filter((leave) => {
      const haystack = `${leave.employeeName} ${leave.leaveTypeName ?? ''} ${leave.note ?? ''}`.toLowerCase();
      return haystack.includes(term);
    });
  }, [leaves, search]);

  const remove = useDeleteEmployeeLeave();

  const handleDelete = (leave: EmployeeLeave) => {
    if (!window.confirm(`Delete leave for ${leave.employeeName}?`)) return;
    remove.mutate(leave.id, {
      onError: (err) => window.alert(errorMessage(err)),
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="min-w-[16rem] flex-1 text-sm">
          <span className="text-text2">Search</span>
          <div className="relative mt-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text2" size={16} />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Employee, type, or note…"
              className="w-full rounded-lg border border-border bg-bg3 py-2 pl-9 pr-3 text-sm"
            />
          </div>
        </label>
        {canCreate && (
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-bg3"
          >
            <Plus size={16} />
            Add leave
          </button>
        )}
      </div>

      {isLoading && <p className="text-text2">Loading leave…</p>}
      {error != null && <p className="text-danger">{errorMessage(error)}</p>}

      {!isLoading && error == null && (
        <div className="rounded-xl border border-border">
          <div className="max-h-[min(70vh,720px)] overflow-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-bg2 text-xs font-semibold uppercase tracking-wide text-text2 shadow-[0_1px_0_var(--border)]">
                <tr>
                  <th className="w-12 px-3 py-2 text-center">#</th>
                  <th className="px-4 py-2">Employee</th>
                  <th className="px-4 py-2">Type</th>
                  <th className="px-4 py-2">From</th>
                  <th className="px-4 py-2">To</th>
                  <th className="px-4 py-2">Note</th>
                  {(canUpdate || canDelete) && <th className="px-4 py-2">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {visible.map((leave, index) => (
                  <tr key={leave.id} className="border-t border-border">
                    <td className="px-3 py-2 text-center text-xs tabular-nums text-text2">{index + 1}</td>
                    <td className="px-4 py-2 font-medium">{leave.employeeName}</td>
                    <td className="px-4 py-2 text-text2">{leave.leaveTypeName?.trim() || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-text2">
                      {formatLeaveRange(leave.fromDate, leave.fromDate)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-text2">
                      {formatLeaveRange(leave.toDate, leave.toDate)}
                    </td>
                    <td className="px-4 py-2 text-text2">{leave.note?.trim() || '—'}</td>
                    {(canUpdate || canDelete) && (
                      <td className="px-4 py-2">
                        <div className="flex gap-2">
                          {canUpdate && (
                            <button
                              type="button"
                              onClick={() => setEditing(leave)}
                              className="rounded p-1 text-text2 hover:bg-bg3"
                              title="Edit"
                            >
                              <Pencil size={16} />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDelete(leave)}
                              disabled={remove.isPending}
                              className="rounded p-1 text-danger hover:bg-danger/10 disabled:opacity-50"
                              title="Delete"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td
                      colSpan={canUpdate || canDelete ? 7 : 6}
                      className="px-4 py-8 text-center text-text2"
                    >
                      {search ? `No leave matching "${search}".` : 'No leave recorded yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-4 py-2 text-xs text-text2">
            {visible.length} leave record{visible.length === 1 ? '' : 's'}
            {search ? ` matching "${search}"` : ''}
          </p>
        </div>
      )}

      {editing && (
        <LeaveForm
          leave={editing === 'new' ? null : editing}
          existingLeaves={leaves}
          employees={employees.map((employee) => ({
            id: employee.employeeId,
            name: employee.fullName,
          }))}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function LeaveForm({
  leave,
  existingLeaves,
  employees,
  onClose,
}: {
  leave: EmployeeLeave | null;
  existingLeaves: EmployeeLeave[];
  employees: { id: string; name: string }[];
  onClose: () => void;
}) {
  const createLeave = useCreateEmployeeLeave();
  const updateLeave = useUpdateEmployeeLeave();
  const pending = createLeave.isPending || updateLeave.isPending;
  const error = createLeave.error ?? updateLeave.error;
  const [employeeId, setEmployeeId] = useState(leave?.employeeId ?? '');
  const [fromDate, setFromDate] = useState(leave?.fromDate ?? '');
  const [toDate, setToDate] = useState(leave?.toDate ?? '');
  const [note, setNote] = useState(leave?.note ?? '');
  const [leaveTypeId, setLeaveTypeId] = useState(leave?.leaveTypeId ?? '');
  const datesOutOfOrder = Boolean(fromDate && toDate && fromDate > toDate);
  const takenDates = useMemo(
    () =>
      collectTakenLeaveDates(
        existingLeaves.filter((item) => item.employeeId === employeeId),
        leave?.id,
      ),
    [existingLeaves, employeeId, leave?.id],
  );
  const overlapsTaken = !datesOutOfOrder && rangeIncludesTaken(fromDate, toDate, takenDates);
  const selectedDays =
    fromDate && toDate && !datesOutOfOrder && !overlapsTaken ? leaveDayCount(fromDate, toDate) : 0;
  const { data: leaveTypes = [] } = useQuery({
    queryKey: ['leave-types'],
    queryFn: fetchLeaveTypes,
  });

  const options = useMemo(() => {
    const list = [...employees];
    if (leave && !list.some((employee) => employee.id === leave.employeeId)) {
      list.push({ id: leave.employeeId, name: leave.employeeName });
    }
    return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [employees, leave]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!employeeId || !fromDate || !toDate || !leaveTypeId || fromDate > toDate) return;
    if (rangeIncludesTaken(fromDate, toDate, takenDates)) return;
    const payload = {
      employeeId,
      fromDate,
      toDate,
      note: note.trim() || undefined,
      leaveTypeId,
    };
    if (leave) {
      updateLeave.mutate(
        { id: leave.id, payload },
        { onSuccess: onClose, onError: () => undefined },
      );
    } else {
      createLeave.mutate(payload, { onSuccess: onClose, onError: () => undefined });
    }
  };

  return (
    <SlideOverPanel
      title={leave ? `Edit leave for ${leave.employeeName}` : 'Add leave'}
      subtitle="Resource utilization"
      onClose={onClose}
    >
      <form className="space-y-3" onSubmit={submit}>
        <label className="block text-sm">
          <span className="text-text2">Employee</span>
          <select
            required
            value={employeeId}
            onChange={(event) => setEmployeeId(event.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          >
            <option value="">Select an employee</option>
            {options.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}
          </select>
        </label>
        <LeaveDateField
          label="From"
          value={fromDate}
          onChange={setFromDate}
          takenDates={takenDates}
          max={toDate || undefined}
          anchorEnd={toDate || undefined}
          buttonClassName="bg-bg3"
        />
        <LeaveDateField
          label="To"
          value={toDate}
          onChange={setToDate}
          takenDates={takenDates}
          min={fromDate || undefined}
          anchorStart={fromDate || undefined}
          buttonClassName="bg-bg3"
        />
        {datesOutOfOrder && (
          <p className="text-sm text-danger">From date must be on or before the To date.</p>
        )}
        {overlapsTaken && (
          <p className="text-sm text-danger">These dates include leave that is already taken.</p>
        )}
        {selectedDays > 0 && (
          <p className="text-sm text-text2">
            {selectedDays} day{selectedDays === 1 ? '' : 's'}
          </p>
        )}
        <label className="block text-sm">
          <span className="text-text2">Leave type</span>
          <select
            required
            value={leaveTypeId}
            onChange={(event) => setLeaveTypeId(event.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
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
            value={note}
            maxLength={200}
            placeholder="Optional note"
            onChange={(event) => setNote(event.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-bg3 px-3 py-2 text-sm"
          />
        </label>
        {error != null && <p className="text-sm text-danger">{errorMessage(error)}</p>}
        <div className="flex gap-2 pt-2">
          <button
            type="submit"
            disabled={pending || datesOutOfOrder || overlapsTaken || !leaveTypeId}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium disabled:opacity-50"
            style={{ color: 'var(--accent-fg)' }}
          >
            {pending ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border px-4 py-2 text-sm"
          >
            Cancel
          </button>
        </div>
      </form>
    </SlideOverPanel>
  );
}
