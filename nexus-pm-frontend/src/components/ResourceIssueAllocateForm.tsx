import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Plus } from 'lucide-react';
import { fetchAllocations, type OverAllocationError } from '@/api/resources.api';
import { fetchProjects } from '@/api/projects.api';
import { fetchIssues } from '@/api/issues.api';
import { fetchEngineeringManagers, fetchTeamManagement } from '@/api/teamRoster.api';
import { fetchTaskTypes, fetchTaskCategories, fetchWorkCategories, fetchIssueStatuses } from '@/api/lookup.api';
import type { CreateAllocationPayload, UpdateAllocationPayload } from '@/hooks/useResources';
import type { Allocation, Capacity, Issue, Project } from '@/types';
import { useAuthStore } from '@/store/useAuthStore';
import { hasOrgWideVisibility } from '@/utils/orgRoles';
import { rdStatusFontColorForIssue, todayLocalIso } from '@/utils/allocationUi';
import { isNonProjectCategory } from '@/utils/taskCategory';
import { compareByPriority } from '@/utils/allocationSummary';
import { isOpenIssueStatus } from '@/utils/issueLifecycle';
import { issueDisplayKey, formatProjectTaskDisplayKey, formatTaskDisplayKey, projectTaskKeyPrefix } from '@/utils/issueUi';
import {
  useCreateIssueTask,
  useCreateProjectTask,
  useIssueTasks,
  useProjectTasks,
} from '@/hooks/useScopedTasks';
import type { TaskRecord } from '@/api/scopedTasks.api';
import { usePermissions } from '@/hooks/usePermissions';
import { P } from '@/utils/permissions';
import { MenuSelect } from '@/components/MenuSelect';

const inputClass =
  'mt-1 w-full rounded-lg border border-border bg-bg3 px-3 py-2 text-sm outline-none focus:border-accent';

const OTHER_TASK_CATEGORY_ID = 'b1000001-0000-0000-0000-000000000003';

interface ResourceIssueAllocateFormProps {
  row: Capacity;
  editingAllocation?: Allocation;
  loading?: boolean;
  submitError?: unknown;
  onCancel: () => void;
  onSubmit?: (payload: CreateAllocationPayload) => void;
  onUpdate?: (allocationId: string, payload: UpdateAllocationPayload) => void;
}

function allocationApiErrorMessage(error: unknown): string {
  if (!isAxiosError(error)) return 'Failed to save allocation.';
  const data = error.response?.data as
    | { detail?: string; errors?: Record<string, string> }
    | undefined;
  const fieldErrors = data?.errors
    ? Object.entries(data.errors)
        .map(([field, message]) => `${field}: ${message}`)
        .join('; ')
    : '';
  return fieldErrors || data?.detail || 'Failed to save allocation.';
}

function parseOverAllocationError(error: unknown): OverAllocationError | null {
  if (!isAxiosError(error) || error.response?.status !== 400) return null;
  const data = error.response.data as Record<string, unknown>;
  if (data?.title !== 'OVER_ALLOCATION') return null;
  return data as unknown as OverAllocationError;
}

function defaultPercentage(available: number): number {
  if (available <= 0) return 0;
  return Math.min(50, available);
}

function taskOptionLabel(
  task: TaskRecord,
  style: 'rd' | 'project',
  prefix?: string,
): string {
  const key =
    style === 'project'
      ? formatProjectTaskDisplayKey(prefix, task.taskNumber)
      : formatTaskDisplayKey(prefix, task.taskNumber);
  const desc = task.description?.trim();
  return desc ? `${key} — ${desc}` : key;
}

function nextTaskNumber(rows: TaskRecord[]): number {
  return rows.reduce((max, row) => Math.max(max, row.taskNumber || 0), 0) + 1;
}

function InlineNewTask({
  title,
  numberPreview,
  loading,
  error,
  onCancel,
  onCreate,
}: {
  title: string;
  numberPreview: string;
  loading?: boolean;
  error?: unknown;
  onCancel: () => void;
  onCreate: (payload: { description: string; module?: string }) => void;
}) {
  const [description, setDescription] = useState('');
  const [module, setModule] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const save = () => {
    const desc = description.trim();
    if (!desc) {
      setLocalError('Task description is required');
      return;
    }
    setLocalError(null);
    onCreate({ description: desc, module: module.trim() || undefined });
  };

  return (
    <div className="space-y-2 rounded-lg border border-accent/30 bg-bg p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-accent">{title}</p>
      <label className="block text-sm">
        <span className="text-text2">Task number</span>
        <input type="text" readOnly value={`${numberPreview} (auto)`} className={`${inputClass} bg-bg3 text-text2`} />
      </label>
      <label className="block text-sm">
        <span className="text-text2">
          Task description <span className="text-danger">*</span>
        </span>
        <textarea
          rows={2}
          value={description}
          maxLength={4000}
          className={inputClass}
          onChange={(e) => {
            setDescription(e.target.value);
            setLocalError(null);
          }}
        />
      </label>
      <label className="block text-sm">
        <span className="text-text2">Module</span>
        <input
          type="text"
          value={module}
          maxLength={120}
          className={inputClass}
          onChange={(e) => setModule(e.target.value)}
        />
      </label>
      {(localError || error != null) && (
        <p className="text-xs text-danger">{localError || allocationApiErrorMessage(error)}</p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={loading}
          onClick={save}
          className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium disabled:opacity-50"
          style={{ color: 'var(--accent-fg)' }}
        >
          {loading ? 'Saving…' : 'Create task'}
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={onCancel}
          className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-bg3 disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function issueMatchesSearch(issue: Issue, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const key = issueDisplayKey(issue).toLowerCase();
  const title = (issue.title ?? '').toLowerCase();
  const description = (issue.description ?? '').toLowerCase();
  const id = issue.id.toLowerCase();
  return key.includes(q) || title.includes(q) || description.includes(q) || id.includes(q);
}

function issueOptionFromAllocation(allocation: Allocation): Issue {
  return {
    id: allocation.issueId ?? '',
    title: allocation.issueTitle ?? allocation.issueDisplayKey ?? 'RD',
    displayKey: allocation.issueDisplayKey,
    projectId: allocation.projectId ?? '',
    issueTypeId: '',
    priorityId: '',
    statusId: '',
    statusName: allocation.issueStatusName,
    statusSequence: allocation.issueStatusSequence,
  };
}

function projectOptionFromAllocation(allocation: Allocation): Project {
  return {
    id: allocation.projectId ?? '',
    name: allocation.projectName,
    status: 'ACTIVE',
    ragStatus: 'GREEN',
    clientId: '',
    workCategoryId: allocation.workCategoryId,
    workCategoryName: allocation.workCategoryName,
  };
}

function taskOptionFromAllocation(id: string, displayKey?: string, description?: string): TaskRecord {
  return {
    id,
    taskNumber: 0,
    displayKey: displayKey ?? '',
    description: description ?? '',
  };
}

export function ResourceIssueAllocateForm({
  row,
  editingAllocation,
  loading,
  submitError,
  onCancel,
  onSubmit,
  onUpdate,
}: ResourceIssueAllocateFormProps) {
  const role = useAuthStore((s) => s.user?.role);
  const orgWideVisibility = useAuthStore((s) => s.user?.orgWideVisibility);
  const userName = useAuthStore((s) => s.user?.name);
  const isScopedManager = !hasOrgWideVisibility(role, orgWideVisibility);

  const { can } = usePermissions();
  const canAddProjectTask = can(P.PROJECTS_UPDATE);
  const canAddRdTask = can(P.ISSUES_UPDATE);

  const isEdit = !!editingAllocation;
  const defaultEm = row.engineeringManagerName?.trim() || '';
  const [engineeringManager, setEngineeringManager] = useState(
    isScopedManager && userName ? userName : defaultEm,
  );
  const [taskTypeId, setTaskTypeId] = useState(editingAllocation?.taskTypeId ?? '');
  const [taskCategoryId, setTaskCategoryId] = useState(editingAllocation?.taskCategoryId ?? '');
  const [workCategoryId, setWorkCategoryId] = useState(editingAllocation?.workCategoryId ?? '');
  const [projectId, setProjectId] = useState(editingAllocation?.projectId ?? '');
  const [issueId, setIssueId] = useState(editingAllocation?.issueId ?? '');
  const [issueSearch, setIssueSearch] = useState('');
  const [projectTaskId, setProjectTaskId] = useState(editingAllocation?.projectTaskId ?? '');
  const [rdTaskId, setRdTaskId] = useState(editingAllocation?.rdIssueTaskId ?? '');
  const [addingProjectTask, setAddingProjectTask] = useState(false);
  const [addingRdTask, setAddingRdTask] = useState(false);
  const [nonProjectTaskDescription, setNonProjectTaskDescription] = useState(
    editingAllocation?.nonProjectTaskDescription ?? '',
  );
  const [nonProjectTaskModule, setNonProjectTaskModule] = useState('');
  const [fromDate, setFromDate] = useState(editingAllocation?.fromDate ?? todayLocalIso());
  const [toDate, setToDate] = useState(editingAllocation?.toDate ?? '');
  const [percentage, setPercentage] = useState(editingAllocation?.percentage ?? 50);
  const [dismissedError, setDismissedError] = useState(false);
  const prevTaskCategoryId = useRef(taskCategoryId);
  const prevEngineeringManager = useRef(engineeringManager);
  const prevWorkCategoryId = useRef(workCategoryId);
  const prevProjectId = useRef(projectId);
  const prevIssueId = useRef(issueId);

  const { data: engineeringManagers = [] } = useQuery({
    queryKey: ['engineering-managers'],
    queryFn: fetchEngineeringManagers,
  });

  const { data: taskTypes = [], isLoading: taskTypesLoading } = useQuery({
    queryKey: ['task-types'],
    queryFn: fetchTaskTypes,
  });

  const { data: taskCategories = [], isLoading: taskCategoriesLoading } = useQuery({
    queryKey: ['task-categories'],
    queryFn: fetchTaskCategories,
  });

  const { data: workCategories = [] } = useQuery({
    queryKey: ['work-categories'],
    queryFn: fetchWorkCategories,
  });

  const { data: issueStatuses = [] } = useQuery({
    queryKey: ['issue-statuses'],
    queryFn: fetchIssueStatuses,
  });

  const { data: management = [] } = useQuery({
    queryKey: ['team-management'],
    queryFn: () => fetchTeamManagement(),
  });

  const emOptions = useMemo(() => {
    const names = new Set(engineeringManagers);
    if (defaultEm) names.add(defaultEm);
    if (isScopedManager && userName) names.add(userName);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [engineeringManagers, defaultEm, isScopedManager, userName]);

  const selectedEmManagementId = useMemo(() => {
    const selected = engineeringManager.trim().toLowerCase();
    if (!selected) return undefined;
    return management.find((m) => m.fullName.trim().toLowerCase() === selected)?.id;
  }, [management, engineeringManager]);

  const emWorkCategories = useMemo(() => {
    const selectedId = selectedEmManagementId;
    const selectedName = engineeringManager.trim().toLowerCase();
    return workCategories
      .filter((category) =>
        (category.engineeringManagers ?? []).some(
          (manager) =>
            (selectedId && manager.id === selectedId) ||
            (!!selectedName && manager.name.trim().toLowerCase() === selectedName),
        ),
      )
      .sort(compareByPriority);
  }, [workCategories, selectedEmManagementId, engineeringManager]);

  const selectedCategory = useMemo(
    () => taskCategories.find((category) => category.id === taskCategoryId) ?? null,
    [taskCategories, taskCategoryId],
  );
  const nonProject =
    taskCategoryId === OTHER_TASK_CATEGORY_ID || isNonProjectCategory(selectedCategory?.name);

  const functionalUnits = useMemo(() => {
    const units = engineeringManager ? emWorkCategories : [];
    if (workCategoryId && !units.some((category) => category.id === workCategoryId)) {
      const extra = workCategories.find((category) => category.id === workCategoryId);
      if (extra) return [extra, ...units];
      const savedName =
        editingAllocation?.workCategoryId === workCategoryId
          ? editingAllocation.workCategoryName?.trim()
          : '';
      if (savedName) {
        return [{ id: workCategoryId, name: savedName, sortOrder: -1 }, ...units];
      }
    }
    return units;
  }, [engineeringManager, emWorkCategories, workCategories, workCategoryId, editingAllocation]);

  const taskCategoryOptions = useMemo(() => {
    const options = taskCategories.map((category) => ({ value: category.id, label: category.name }));
    if (!taskCategories.some((category) => category.name.trim().toLowerCase() === 'other')) {
      options.push({ value: OTHER_TASK_CATEGORY_ID, label: 'Other' });
    }
    return options;
  }, [taskCategories]);

  const { data: projectsPage, isLoading: projectsLoading } = useQuery({
    queryKey: [
      'projects',
      'allocate',
      selectedEmManagementId ?? engineeringManager,
      workCategoryId,
    ],
    queryFn: () =>
      fetchProjects({
        size: 200,
        engineeringManagerManagementId: selectedEmManagementId,
        workCategoryId,
      }),
    enabled: !!engineeringManager && !nonProject && !!workCategoryId,
  });

  const projects = useMemo(() => {
    const content = projectsPage?.content ?? [];
    const filtered = selectedEmManagementId
      ? content
      : (() => {
          const selected = engineeringManager.trim().toLowerCase();
          if (!selected) return [];
          return content.filter(
            (project) => (project.engineeringManagerName ?? '').trim().toLowerCase() === selected,
          );
        })();
    if (
      isEdit &&
      editingAllocation?.projectId &&
      !filtered.some((project) => project.id === editingAllocation.projectId)
    ) {
      return [projectOptionFromAllocation(editingAllocation), ...filtered];
    }
    return filtered;
  }, [projectsPage, selectedEmManagementId, engineeringManager, isEdit, editingAllocation]);

  const { data: issuesPage, isLoading: issuesLoading } = useQuery({
    queryKey: ['issues', 'allocate', projectId],
    queryFn: () => fetchIssues({ projectId, size: 200 }),
    enabled: !!projectId,
  });

  const availableIssues = useMemo(() => {
    const open = (issuesPage?.content ?? []).filter((issue) => isOpenIssueStatus(issue.statusName));
    const filtered = open.filter((issue) => issueMatchesSearch(issue, issueSearch));
    if (!isEdit || !editingAllocation?.issueId) return filtered;
    if (filtered.some((issue) => issue.id === editingAllocation.issueId)) return filtered;
    const existing = (issuesPage?.content ?? []).find((issue) => issue.id === editingAllocation.issueId);
    const saved = existing ?? issueOptionFromAllocation(editingAllocation);
    if (issueMatchesSearch(saved, issueSearch)) {
      return [saved, ...filtered];
    }
    return filtered;
  }, [issuesPage, issueSearch, isEdit, editingAllocation]);

  const selectedIssue = useMemo(
    () => availableIssues.find((issue) => issue.id === issueId) ?? null,
    [availableIssues, issueId],
  );

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === projectId) ?? null,
    [projects, projectId],
  );

  const { data: projectTasks = [], isLoading: projectTasksLoading } = useProjectTasks(
    projectId || undefined,
    !!projectId && !issueId,
  );
  const { data: rdTasks = [], isLoading: rdTasksLoading } = useIssueTasks(
    issueId || undefined,
    !!issueId,
  );
  const visibleProjectTasks = useMemo(() => {
    if (
      isEdit &&
      editingAllocation?.projectTaskId &&
      !projectTasks.some((task) => task.id === editingAllocation.projectTaskId)
    ) {
      return [
        taskOptionFromAllocation(
          editingAllocation.projectTaskId,
          editingAllocation.projectTaskKey,
          editingAllocation.projectTaskDescription,
        ),
        ...projectTasks,
      ];
    }
    return projectTasks;
  }, [isEdit, editingAllocation, projectTasks]);
  const visibleRdTasks = useMemo(() => {
    if (
      isEdit &&
      editingAllocation?.rdIssueTaskId &&
      !rdTasks.some((task) => task.id === editingAllocation.rdIssueTaskId)
    ) {
      return [
        taskOptionFromAllocation(
          editingAllocation.rdIssueTaskId,
          editingAllocation.rdIssueTaskKey,
          editingAllocation.rdIssueTaskDescription,
        ),
        ...rdTasks,
      ];
    }
    return rdTasks;
  }, [isEdit, editingAllocation, rdTasks]);
  const createProjectTask = useCreateProjectTask(projectId);
  const createIssueTask = useCreateIssueTask(issueId);

  const projectTaskPrefix = projectTaskKeyPrefix(selectedProject?.name, selectedProject?.product);
  const rdTaskPrefix = selectedIssue ? issueDisplayKey(selectedIssue) : undefined;

  const { data: overlapping, isLoading: overlapLoading } = useQuery({
    queryKey: [
      'allocations',
      'overlap',
      row.employeeId,
      fromDate,
      toDate || 'ongoing',
      editingAllocation?.id ?? '',
    ],
    queryFn: () =>
      fetchAllocations({
        employeeId: row.employeeId,
        from: fromDate,
        to: toDate || undefined,
      }),
    enabled: !!row.employeeId && !!fromDate,
  });

  const existingTotal = useMemo(() => {
    const list = overlapping ?? [];
    const filtered = editingAllocation
      ? list.filter((allocation) => allocation.id !== editingAllocation.id)
      : list;
    return filtered.reduce((sum, allocation) => sum + allocation.percentage, 0);
  }, [overlapping, editingAllocation]);
  const available = Math.max(0, 100 - existingTotal);
  const overAllocation = submitError && !dismissedError ? parseOverAllocationError(submitError) : null;

  useEffect(() => {
    if (isEdit) return;
    if (isScopedManager && userName) {
      setEngineeringManager(userName);
    } else if (defaultEm) {
      setEngineeringManager(defaultEm);
    }
  }, [isEdit, isScopedManager, userName, defaultEm, row.employeeId]);

  useEffect(() => {
    if (prevTaskCategoryId.current === taskCategoryId) return;
    prevTaskCategoryId.current = taskCategoryId;
    setProjectId('');
    setIssueId('');
    setIssueSearch('');
    setProjectTaskId('');
    setRdTaskId('');
    setAddingProjectTask(false);
    setAddingRdTask(false);
    setNonProjectTaskDescription('');
    setNonProjectTaskModule('');
  }, [taskCategoryId]);

  useEffect(() => {
    if (prevEngineeringManager.current === engineeringManager) return;
    prevEngineeringManager.current = engineeringManager;
    setProjectId('');
    setIssueId('');
    setIssueSearch('');
    setProjectTaskId('');
    setRdTaskId('');
    setAddingProjectTask(false);
    setAddingRdTask(false);
    setWorkCategoryId('');
  }, [engineeringManager]);

  useEffect(() => {
    if (workCategoryId || emWorkCategories.length !== 1) return;
    setWorkCategoryId(emWorkCategories[0].id);
  }, [emWorkCategories, workCategoryId]);

  useEffect(() => {
    if (prevWorkCategoryId.current === workCategoryId) return;
    prevWorkCategoryId.current = workCategoryId;
    setProjectId('');
    setIssueId('');
    setIssueSearch('');
    setProjectTaskId('');
    setRdTaskId('');
    setAddingProjectTask(false);
    setAddingRdTask(false);
  }, [workCategoryId]);

  useEffect(() => {
    if (prevProjectId.current === projectId) return;
    prevProjectId.current = projectId;
    setIssueId('');
    setIssueSearch('');
    setProjectTaskId('');
    setRdTaskId('');
    setAddingProjectTask(false);
    setAddingRdTask(false);
  }, [projectId]);

  useEffect(() => {
    if (prevIssueId.current === issueId) return;
    prevIssueId.current = issueId;
    setRdTaskId('');
    setProjectTaskId('');
    setAddingProjectTask(false);
    setAddingRdTask(false);
  }, [issueId]);

  useEffect(() => {
    if (issuesLoading) return;
    if (isEdit && issueId === editingAllocation?.issueId) return;
    if (issueId && !availableIssues.some((issue) => issue.id === issueId)) {
      setIssueId('');
    }
  }, [availableIssues, issueId, isEdit, editingAllocation?.issueId, issuesLoading]);

  useEffect(() => {
    if (overlapLoading) return;
    setPercentage((current) => {
      if (available <= 0) return 0;
      if (current > available) return available;
      if (isEdit) return current;
      if (current < 1) return defaultPercentage(available);
      return current;
    });
  }, [fromDate, toDate, available, overlapLoading, row.employeeId, isEdit]);

  const datesInvalid = !!fromDate && !!toDate && fromDate > toDate;

  const projectLevelReady = !!projectId && !issueId && !!projectTaskId;
  const rdLevelReady = !!projectId && !!issueId;
  const nonProjectReady = nonProject && !!nonProjectTaskDescription.trim();
  const projectRelatedReady = !nonProject && (projectLevelReady || rdLevelReady);

  const canSubmit =
    !!taskTypeId &&
    !!taskCategoryId &&
    (!!workCategoryId || nonProject) &&
    (nonProjectReady || projectRelatedReady) &&
    !!toDate &&
    !datesInvalid &&
    percentage >= 1 &&
    percentage <= available &&
    !loading &&
    !overlapLoading;

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit) return;
    setDismissedError(false);
    const shared = {
      taskTypeId,
      taskCategoryId,
      ...(workCategoryId ? { workCategoryId } : {}),
      roleOnProject: row.designationName || undefined,
      percentage,
      fromDate,
      toDate,
      billable: editingAllocation?.billable ?? true,
    };
    const target = nonProject
      ? {
          nonProjectTaskDescription: nonProjectTaskDescription.trim(),
          nonProjectTaskModule: nonProjectTaskModule.trim() || undefined,
        }
      : issueId
        ? { issueId, ...(rdTaskId ? { rdIssueTaskId: rdTaskId } : {}) }
        : { projectTaskId };
    if (isEdit && editingAllocation && onUpdate) {
      onUpdate(editingAllocation.id, { ...shared, ...target });
      return;
    }
    onSubmit?.({
      employeeId: row.employeeId,
      ...shared,
      ...target,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-border bg-bg3 p-4">
      <h3 className="font-semibold">{isEdit ? 'Edit allocation' : 'Allocation'}</h3>

      {overAllocation && (
        <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm">
          <p className="font-medium text-danger">
            Over-allocation: this would reach {overAllocation.totalWouldBe}% (currently{' '}
            {overAllocation.existingTotal}% on overlapping dates).
          </p>
          <button
            type="button"
            onClick={() => setDismissedError(true)}
            className="mt-2 text-xs text-accent hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {submitError && !overAllocation && (
        <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          {isAxiosError(submitError)
            ? allocationApiErrorMessage(submitError)
            : 'Failed to save allocation.'}
        </p>
      )}

      <label className="block text-sm">
        <span className="text-text2">Engineering manager</span>
        <MenuSelect
          className={inputClass}
          value={engineeringManager}
          disabled={isScopedManager}
          required
          placeholder="Select engineering manager…"
          options={emOptions.map((name) => ({ value: name, label: name }))}
          onChange={setEngineeringManager}
        />
      </label>

      <label className="block text-sm">
        <span className="text-text2">Functional unit</span>
        <MenuSelect
          className={inputClass}
          value={workCategoryId}
          disabled={!engineeringManager}
          required={!nonProject}
          placeholder={
            !engineeringManager
              ? 'Select an engineering manager first…'
              : functionalUnits.length === 0
                ? 'No functional units for this manager…'
                : 'Select functional unit…'
          }
          options={[
            ...(nonProject ? [{ value: '', label: 'None' }] : []),
            ...functionalUnits.map((category) => ({ value: category.id, label: category.name })),
          ]}
          onChange={setWorkCategoryId}
        />
      </label>

      <label className="block text-sm">
        <span className="text-text2">Task category</span>
        <MenuSelect
          className={inputClass}
          value={taskCategoryId}
          disabled={taskCategoriesLoading}
          required
          placeholder={
            taskCategoriesLoading
              ? 'Loading task categories…'
              : taskCategoryOptions.length === 0
                ? 'No task categories configured…'
                : 'Select task category…'
          }
          options={taskCategoryOptions}
          onChange={setTaskCategoryId}
        />
      </label>

      <label className="block text-sm">
        <span className="text-text2">Task type</span>
        <MenuSelect
          className={inputClass}
          value={taskTypeId}
          disabled={taskTypesLoading}
          required
          placeholder={
            taskTypesLoading
              ? 'Loading task types…'
              : taskTypes.length === 0
                ? 'No task types configured…'
                : 'Select task type…'
          }
          options={taskTypes.map((type) => ({ value: type.id, label: type.name }))}
          onChange={setTaskTypeId}
        />
      </label>

      {nonProject ? (
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="text-text2">
              Task <span className="text-danger">*</span>
            </span>
            <textarea
              rows={3}
              required
              maxLength={4000}
              className={inputClass}
              value={nonProjectTaskDescription}
              placeholder="Describe the task…"
              onChange={(e) => setNonProjectTaskDescription(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            <span className="text-text2">Module</span>
            <input
              type="text"
              maxLength={120}
              className={inputClass}
              value={nonProjectTaskModule}
              placeholder="Optional"
              onChange={(e) => setNonProjectTaskModule(e.target.value)}
            />
          </label>
        </div>
      ) : (
        <>
      <label className="block text-sm">
        <span className="text-text2">Project</span>
        <MenuSelect
          className={inputClass}
          value={projectId}
          disabled={!engineeringManager || !workCategoryId || projectsLoading}
          required
          placeholder={
            !engineeringManager
              ? 'Select an engineering manager first…'
              : !workCategoryId
                ? 'Select a functional unit first…'
                : projectsLoading
                  ? 'Loading projects…'
                  : projects.length === 0
                    ? 'No projects in this functional unit for this manager…'
                    : 'Select project…'
          }
          options={projects.map((project) => ({ value: project.id, label: project.name }))}
          onChange={setProjectId}
        />
      </label>

      <div className="space-y-2">
        <label className="block text-sm">
          <span className="text-text2">Search RDs</span>
          <input
            type="search"
            className={inputClass}
            value={issueSearch}
            disabled={!projectId}
            placeholder="Search by description or RD number…"
            onChange={(e) => setIssueSearch(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          <span className="text-text2">RD</span>
          <MenuSelect
            className={inputClass}
            value={issueId}
            disabled={!projectId || issuesLoading}
            placeholder={
              !projectId
                ? 'Select a project first…'
                : issuesLoading
                  ? 'Loading RDs…'
                  : availableIssues.length === 0
                    ? issueSearch.trim()
                      ? 'No matching RDs…'
                      : 'No open RDs on this project…'
                    : 'None — use a project-level task'
            }
            options={[
              {
                value: '',
                label:
                  !projectId
                    ? 'Select a project first…'
                    : issuesLoading
                      ? 'Loading RDs…'
                      : availableIssues.length === 0
                        ? issueSearch.trim()
                          ? 'No matching RDs…'
                          : 'No open RDs on this project…'
                        : 'None — use a project-level task',
              },
              ...availableIssues.map((issue) => ({
                value: issue.id,
                label: `${issueDisplayKey(issue)} — ${issue.title}`,
                color: rdStatusFontColorForIssue(issue, issueStatuses),
              })),
            ]}
            onChange={setIssueId}
          />
        </label>
        {selectedIssue?.description && (
          <p className="line-clamp-3 text-xs text-text2">{selectedIssue.description}</p>
        )}
      </div>

      {!issueId && (
        <div className="space-y-2">
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1 text-sm">
              <span className="text-text2">Project task</span>
              <MenuSelect
                className={inputClass}
                value={projectTaskId}
                disabled={!projectId || projectTasksLoading}
                required={!issueId && !addingProjectTask}
                placeholder={
                  !projectId
                    ? 'Select a project first…'
                    : projectTasksLoading
                      ? 'Loading project tasks…'
                      : projectTasks.length === 0
                        ? 'No project-level tasks…'
                        : 'Select project task…'
                }
                options={visibleProjectTasks.map((task) => ({
                  value: task.id,
                  label: taskOptionLabel(task, 'project', projectTaskPrefix),
                }))}
                onChange={setProjectTaskId}
              />
            </label>
            {!!projectId && canAddProjectTask && !addingProjectTask && (
              <button
                type="button"
                onClick={() => {
                  setAddingProjectTask(true);
                  createProjectTask.reset();
                }}
                className="mb-px inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 py-2 text-xs hover:bg-bg3"
              >
                <Plus size={12} />
                New
              </button>
            )}
          </div>
          {addingProjectTask && (
            <InlineNewTask
              title="New project task"
              numberPreview={formatProjectTaskDisplayKey(
                projectTaskPrefix,
                nextTaskNumber(projectTasks),
              )}
              loading={createProjectTask.isPending}
              error={createProjectTask.error}
              onCancel={() => {
                setAddingProjectTask(false);
                createProjectTask.reset();
              }}
              onCreate={(payload) => {
                createProjectTask.mutate(payload, {
                  onSuccess: (task) => {
                    setProjectTaskId(task.id);
                    setAddingProjectTask(false);
                    createProjectTask.reset();
                  },
                });
              }}
            />
          )}
        </div>
      )}

      {!!issueId && (
        <div className="space-y-2">
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1 text-sm">
              <span className="text-text2">RD task</span>
              <MenuSelect
                className={inputClass}
                value={rdTaskId}
                disabled={rdTasksLoading}
                placeholder={
                  rdTasksLoading
                    ? 'Loading RD tasks…'
                    : rdTasks.length === 0
                      ? 'None — allocate to this RD'
                      : 'Optional — or allocate to this RD'
                }
                options={[
                  {
                    value: '',
                    label: rdTasksLoading
                      ? 'Loading RD tasks…'
                      : rdTasks.length === 0
                        ? 'None — allocate to this RD'
                        : 'Optional — or allocate to this RD',
                  },
                  ...visibleRdTasks.map((task) => ({
                    value: task.id,
                    label: taskOptionLabel(task, 'rd', rdTaskPrefix),
                  })),
                ]}
                onChange={setRdTaskId}
              />
            </label>
            {canAddRdTask && !addingRdTask && (
              <button
                type="button"
                onClick={() => {
                  setAddingRdTask(true);
                  createIssueTask.reset();
                }}
                className="mb-px inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-bg px-2.5 py-2 text-xs hover:bg-bg3"
              >
                <Plus size={12} />
                New
              </button>
            )}
          </div>
          {addingRdTask && (
            <InlineNewTask
              title="New RD task"
              numberPreview={formatTaskDisplayKey(rdTaskPrefix, nextTaskNumber(rdTasks))}
              loading={createIssueTask.isPending}
              error={createIssueTask.error}
              onCancel={() => {
                setAddingRdTask(false);
                createIssueTask.reset();
              }}
              onCreate={(payload) => {
                createIssueTask.mutate(payload, {
                  onSuccess: (task) => {
                    setRdTaskId(task.id);
                    setAddingRdTask(false);
                    createIssueTask.reset();
                  },
                });
              }}
            />
          )}
        </div>
      )}
        </>
      )}

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm">
          <span className="text-text2">Start date</span>
          <input
            type="date"
            required
            className={inputClass}
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => {
              const next = e.target.value;
              setFromDate(next);
              if (toDate && next && toDate < next) {
                setToDate(next);
              }
            }}
          />
        </label>
        <label className="block text-sm">
          <span className="text-text2">End date</span>
          <input
            type="date"
            required
            className={inputClass}
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => setToDate(e.target.value)}
          />
        </label>
      </div>
      {datesInvalid && (
        <p className="text-xs text-danger">Start date must be on or before End date.</p>
      )}

      <label className="block text-sm">
        <span className="text-text2">
          Allocation %{' '}
          {!overlapLoading && available > 0 && (
            <span className="text-text2">(max {available}%)</span>
          )}
        </span>
        <input
          type="number"
          min={available > 0 ? 1 : 0}
          max={available > 0 ? available : 0}
          required
          className={inputClass}
          value={percentage}
          disabled={overlapLoading || available <= 0}
          onChange={(e) => {
            const next = parseInt(e.target.value, 10);
            if (Number.isNaN(next)) return;
            setPercentage(Math.min(Math.max(next, 1), available));
          }}
        />
        {available <= 0 && !overlapLoading && (
          <span className="mt-0.5 block text-xs text-danger">
            No free capacity in this date range.
          </span>
        )}
      </label>

      <div className="flex gap-2 pt-1">
        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium disabled:opacity-50"
          style={{ color: 'var(--accent-fg)' }}
        >
          {loading ? 'Saving…' : isEdit ? 'Save changes' : 'Save allocation'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-bg"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
