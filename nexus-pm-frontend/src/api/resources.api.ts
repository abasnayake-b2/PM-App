import api from './axios';
import type { Allocation, Capacity, EmployeeLeave, TaskSummary, TimeLog, WeeklyTimeSummary } from '@/types';

export type AllocationQueryParams = {
  projectId?: string;
  issueId?: string;
  employeeId?: string;
  asOf?: string;
  from?: string;
  to?: string;
};

function allocationQueryParams(params: AllocationQueryParams): Record<string, string> {
  const clean: Record<string, string> = {};
  if (params.projectId) clean.projectId = params.projectId;
  if (params.issueId) clean.issueId = params.issueId;
  if (params.employeeId) clean.employeeId = params.employeeId;
  if (params.asOf) clean.asOf = params.asOf;
  if (params.from) clean.from = params.from;
  if (params.to) clean.to = params.to;
  return clean;
}

export async function fetchAllocations(params: AllocationQueryParams = {}): Promise<Allocation[]> {
  const { data } = await api.get<Allocation[]>('/allocations', {
    params: allocationQueryParams(params),
  });
  return data;
}

export interface CreateAllocationPayload {
  employeeId: string;
  issueId?: string;
  projectTaskId?: string;
  rdIssueTaskId?: string;
  taskTypeId?: string;
  taskCategoryId?: string;
  workCategoryId?: string;
  nonProjectTaskDescription?: string;
  nonProjectTaskModule?: string;
  roleOnProject?: string;
  percentage: number;
  fromDate: string;
  toDate: string;
  billable?: boolean;
}

export interface OverAllocationError {
  title: string;
  detail: string;
  existingTotal: number;
  totalWouldBe: number;
  breakdown: {
    allocationId: string;
    issueId?: string;
    issueTitle?: string;
    projectId?: string;
    projectName: string;
    percentage: number;
    fromDate: string;
    toDate?: string;
  }[];
}

export interface UpdateAllocationPayload {
  roleOnProject?: string;
  percentage: number;
  fromDate: string;
  toDate: string;
  billable?: boolean;
  taskTypeId?: string;
  taskCategoryId?: string;
  workCategoryId?: string;
  issueId?: string;
  projectTaskId?: string;
  rdIssueTaskId?: string;
  nonProjectTaskDescription?: string;
  nonProjectTaskModule?: string;
}

export async function createAllocation(payload: CreateAllocationPayload): Promise<Allocation> {
  const { data } = await api.post<Allocation>('/allocations', payload);
  return data;
}

export async function updateAllocation(id: string, payload: UpdateAllocationPayload): Promise<Allocation> {
  const { data } = await api.put<Allocation>(`/allocations/${id}`, payload);
  return data;
}

export async function deleteAllocation(id: string): Promise<void> {
  await api.delete(`/allocations/${id}`);
}

export async function fetchCapacity(params: {
  from?: string;
  to?: string;
  asOf?: string;
  team?: string;
  department?: string;
  designationCode?: string;
  engineeringManager?: string;
  name?: string;
  workCategoryId?: string;
} = {}): Promise<Capacity[]> {
  const { data } = await api.get<Capacity[]>('/allocations/capacity', { params });
  return data;
}

export async function importCapacityTimeline(file: File): Promise<AllocationImportResult> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<AllocationImportResult>('/allocations/capacity/timeline/import', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export interface AllocationImportResult {
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  errors: string[];
}

export async function exportCapacityTimeline(params: {
  from?: string;
  to?: string;
  asOf?: string;
  team?: string;
  department?: string;
  designationCode?: string;
  engineeringManager?: string;
  name?: string;
  workCategoryId?: string;
} = {}): Promise<void> {
  const response = await api.get<Blob>('/allocations/capacity/timeline/export', {
    params,
    responseType: 'blob',
  });

  const disposition = response.headers['content-disposition'] as string | undefined;
  const match = disposition?.match(/filename="?([^"]+)"?/i);
  const filename =
    match?.[1] ??
    `resource-utilization-timeline-${params.from ?? 'start'}-to-${params.to ?? 'end'}.xlsx`;

  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export interface RosterAllocationResource {
  employeeId: string;
  fullName: string;
  designationName?: string;
  teamName?: string;
  engineeringManagerName?: string;
}

export async function fetchRosterAllocationResources(): Promise<RosterAllocationResource[]> {
  const { data } = await api.get<RosterAllocationResource[]>('/allocations/roster-resources');
  return data;
}

export async function fetchTimeLogs(params: {
  from?: string;
  to?: string;
} = {}): Promise<TimeLog[]> {
  const { data } = await api.get<TimeLog[]>('/time-logs', { params });
  return data;
}

export async function fetchWeeklySummary(weekStart?: string): Promise<WeeklyTimeSummary> {
  const { data } = await api.get<WeeklyTimeSummary>('/time-logs/weekly-summary', {
    params: weekStart ? { weekStart } : undefined,
  });
  return data;
}

export async function fetchTasks(projectId?: string): Promise<TaskSummary[]> {
  const { data } = await api.get<TaskSummary[]>('/tasks', {
    params: projectId ? { projectId } : undefined,
  });
  return data;
}

export async function fetchEmployeeLeaves(params: {
  employeeId?: string;
  from?: string;
  to?: string;
} = {}): Promise<EmployeeLeave[]> {
  const { data } = await api.get<EmployeeLeave[]>('/employee-leaves', {
    params: {
      employeeId: params.employeeId || undefined,
      from: params.from || undefined,
      to: params.to || undefined,
    },
  });
  return data;
}

export async function fetchLeaveTypes(): Promise<{ id: string; name: string; sortOrder?: number }[]> {
  const { data } = await api.get<{ id: string; name: string; sortOrder?: number }[]>('/employee-leaves/types');
  return data;
}

export async function createEmployeeLeave(payload: {
  employeeId: string;
  fromDate: string;
  toDate: string;
  note?: string;
  leaveTypeId?: string;
}): Promise<EmployeeLeave> {
  const { data } = await api.post<EmployeeLeave>('/employee-leaves', payload);
  return data;
}

export async function updateEmployeeLeave(
  id: string,
  payload: {
    employeeId: string;
    fromDate: string;
    toDate: string;
    note?: string;
    leaveTypeId?: string;
  },
): Promise<EmployeeLeave> {
  const { data } = await api.put<EmployeeLeave>(`/employee-leaves/${id}`, payload);
  return data;
}

export async function deleteEmployeeLeave(id: string): Promise<void> {
  await api.delete(`/employee-leaves/${id}`);
}

export async function createTimeLog(payload: {
  taskId: string;
  logDate: string;
  hours: number;
  notes?: string;
}): Promise<TimeLog> {
  const { data } = await api.post<TimeLog>('/time-logs', payload);
  return data;
}
