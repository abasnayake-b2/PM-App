import { FormEvent, useEffect, useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { SlideOverPanel } from '@/components/SlideOverPanel';
import {
  fetchAdminDepartments,
  createAdminDepartment,
  updateAdminDepartment,
  deleteAdminDepartment,
  fetchAdminStreams,
  createAdminStream,
  updateAdminStream,
  deleteAdminStream,
  fetchAdminDesignations,
  createAdminDesignation,
  updateAdminDesignation,
  deleteAdminDesignation,
  fetchAdminWorkTypes,
  createAdminWorkType,
  updateAdminWorkType,
  deleteAdminWorkType,
  fetchAdminLeaveTypes,
  createAdminLeaveType,
  updateAdminLeaveType,
  deleteAdminLeaveType,
  fetchAdminPmRanks,
  createAdminPmRank,
  updateAdminPmRank,
  deleteAdminPmRank,
  fetchAdminDeploymentEngineerRanks,
  createAdminDeploymentEngineerRank,
  updateAdminDeploymentEngineerRank,
  deleteAdminDeploymentEngineerRank,
  fetchAdminProjectCategories,
  createAdminProjectCategory,
  updateAdminProjectCategory,
  deleteAdminProjectCategory,
  fetchAdminSkills,
  createAdminSkill,
  updateAdminSkill,
  deleteAdminSkill,
  fetchAdminIssueTypes,
  createAdminIssueType,
  updateAdminIssueType,
  deleteAdminIssueType,
  fetchAdminTaskTypes,
  createAdminTaskType,
  updateAdminTaskType,
  deleteAdminTaskType,
  fetchAdminTaskCategories,
  createAdminTaskCategory,
  updateAdminTaskCategory,
  deleteAdminTaskCategory,
  fetchAdminProjectTypes,
  createAdminProjectType,
  updateAdminProjectType,
  deleteAdminProjectType,
  fetchAdminFunctionalUnitCategories,
  createAdminFunctionalUnitCategory,
  updateAdminFunctionalUnitCategory,
  deleteAdminFunctionalUnitCategory,
  fetchAdminWorkCategories,
  createAdminWorkCategory,
  updateAdminWorkCategory,
  deleteAdminWorkCategory,
  fetchAdminStatuses,
  createAdminStatus,
  updateAdminStatus,
  deleteAdminStatus,
  fetchAdminPriorities,
  createAdminPriority,
  updateAdminPriority,
  deleteAdminPriority,
  type ReferenceItem,
} from '@/api/referenceData.api';
import {
  AdminReferenceDetailPanel,
  itemSearchText,
  refDisplayName,
  refItemDepartmentId,
  refItemStreamId,
  type RefTab,
} from '@/components/AdminReferenceDetailPanel';
import { ReferenceDataExcelUpload } from '@/components/ReferenceDataExcelUpload';
import { downloadSkillsExcel, downloadWorkTypesExcel } from '@/utils/referenceLookupExcelExport';
import { fetchTeamManagement } from '@/api/teamRoster.api';
import {
  isCoeManagerTitle,
  isDeliveryManagerTitle,
  isDirectorTitle,
  isEngineeringManagerRole,
  isVpEngineeringTitle,
} from '@/utils/managementRoles';
import { usePermissions } from '@/hooks/usePermissions';
import { P } from '@/utils/permissions';

const REF_TABS: { key: RefTab; label: string; addLabel?: string }[] = [
  { key: 'departments', label: 'Departments' },
  { key: 'streams', label: 'Stream' },
  { key: 'designations', label: 'Designations' },
  { key: 'work-types', label: 'NTP/GBL' },
  { key: 'skills', label: 'Skills' },
  { key: 'leave-types', label: 'Leave types', addLabel: 'Leave type' },
  { key: 'pm-ranks', label: 'Project Manager rank', addLabel: 'Project Manager rank' },
  {
    key: 'deployment-engineer-ranks',
    label: 'Deployment Engineer rank',
    addLabel: 'Deployment Engineer rank',
  },
  { key: 'issue-types', label: 'Issue types' },
  { key: 'task-types', label: 'Task types' },
  { key: 'task-categories', label: 'Task categories', addLabel: 'Task category' },
  { key: 'project-types', label: 'Project types', addLabel: 'Project type' },
  { key: 'project-categories', label: 'Project categories', addLabel: 'Project category' },
  { key: 'functional-unit-categories', label: 'Functional unit categories', addLabel: 'Functional unit category' },
  { key: 'work-categories', label: 'Functional units', addLabel: 'Functional unit' },
  { key: 'statuses', label: 'Statuses' },
  { key: 'priorities', label: 'Priorities' },
];

const inputClass =
  'mt-1 w-full rounded-lg border border-border bg-bg3 px-3 py-2 text-sm outline-none focus:border-accent';

const cellClass = 'whitespace-nowrap px-4 py-2';

function apiErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const data = error.response?.data as { detail?: string; message?: string } | undefined;
    return data?.detail ?? data?.message ?? 'Request failed';
  }
  if (error instanceof Error) return error.message;
  return 'Request failed';
}

type GridColumn = {
  key: string;
  header: string;
  render: (item: ReferenceItem) => string;
};

function gridColumns(tab: RefTab): GridColumn[] {
  switch (tab) {
    case 'departments':
      return [{ key: 'name', header: 'Name', render: (i) => i.name ?? '—' }];
    case 'streams':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        { key: 'department', header: 'Department', render: (i) => i.department?.name ?? i.departmentName ?? '—' },
      ];
    case 'designations':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        { key: 'code', header: 'Code', render: (i) => i.code ?? '—' },
        { key: 'stream', header: 'Stream', render: (i) => i.stream?.name ?? i.streamName ?? '—' },
        { key: 'department', header: 'Department', render: (i) => i.department?.name ?? i.departmentName ?? '—' },
        { key: 'management', header: 'Type', render: (i) => (i.management ? 'Management' : 'Employee') },
      ];
    case 'work-types':
    case 'leave-types':
    case 'pm-ranks':
    case 'deployment-engineer-ranks':
    case 'project-categories':
      return [{ key: 'name', header: 'Name', render: (i) => i.name ?? '—' }];
    case 'skills':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        { key: 'description', header: 'Description', render: (i) => i.description ?? '—' },
      ];
    case 'issue-types':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        { key: 'workflow', header: 'Workflow', render: (i) => i.workflowCode ?? '—' },
        { key: 'description', header: 'Description', render: (i) => i.description ?? '—' },
      ];
    case 'task-types':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        { key: 'description', header: 'Description', render: (i) => i.description ?? '—' },
      ];
    case 'task-categories':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        { key: 'description', header: 'Description', render: (i) => i.description ?? '—' },
      ];
    case 'project-types':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        { key: 'description', header: 'Description', render: (i) => i.description ?? '—' },
      ];
    case 'functional-unit-categories':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        { key: 'description', header: 'Description', render: (i) => i.description ?? '—' },
      ];
    case 'work-categories':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        {
          key: 'category',
          header: 'Category',
          render: (i) => i.functionalUnitCategoryName ?? '—',
        },
        { key: 'priority', header: 'Priority', render: (i) => (i.sortOrder != null ? String(i.sortOrder) : '—') },
        { key: 'description', header: 'Description', render: (i) => i.description ?? '—' },
        {
          key: 'managers',
          header: 'Engineering managers',
          render: (i) =>
            i.engineeringManagers?.length
              ? i.engineeringManagers.map((manager) => manager.name).join(', ')
              : '—',
        },
        {
          key: 'directors',
          header: 'Directors / VP',
          render: (i) =>
            i.directors?.length ? i.directors.map((person) => person.name).join(', ') : '—',
        },
      ];
    case 'statuses':
      return [
        { key: 'name', header: 'Name', render: (i) => i.name ?? '—' },
        { key: 'sequence', header: 'Sequence', render: (i) => String(i.sequence ?? '—') },
        { key: 'terminal', header: 'Terminal', render: (i) => (i.terminal ? 'Yes' : 'No') },
        { key: 'colour', header: 'Colour', render: (i) => i.colour ?? '—' },
      ];
    case 'priorities':
      return [
        { key: 'label', header: 'Label', render: (i) => i.label ?? '—' },
        { key: 'level', header: 'Level', render: (i) => String(i.level ?? '—') },
        { key: 'colour', header: 'Colour', render: (i) => i.colour ?? '—' },
      ];
  }
}

function DepartmentSelect({
  departments,
  defaultValue,
  required = true,
}: {
  departments: ReferenceItem[];
  defaultValue?: string;
  required?: boolean;
}) {
  return (
    <label className="block text-sm">
      <span className="text-text2">Department</span>
      <select
        name="departmentId"
        required={required}
        defaultValue={defaultValue ?? ''}
        className={inputClass}
      >
        <option value="" disabled>
          Select department…
        </option>
        {departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function StreamSelect({
  streams,
  defaultValue,
  required = true,
}: {
  streams: ReferenceItem[];
  defaultValue?: string;
  required?: boolean;
}) {
  return (
    <label className="block text-sm">
      <span className="text-text2">Stream</span>
      <select
        name="streamId"
        required={required}
        defaultValue={defaultValue ?? ''}
        className={inputClass}
      >
        <option value="" disabled>
          Select stream…
        </option>
        {streams.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
            {s.department?.name ?? s.departmentName ? ` (${s.department?.name ?? s.departmentName})` : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

function useRefQuery(tab: RefTab) {
  const fetchers: Record<RefTab, () => Promise<ReferenceItem[]>> = {
    departments: fetchAdminDepartments,
    streams: fetchAdminStreams,
    designations: fetchAdminDesignations,
    'work-types': fetchAdminWorkTypes,
    'leave-types': fetchAdminLeaveTypes,
    'pm-ranks': fetchAdminPmRanks,
    'deployment-engineer-ranks': fetchAdminDeploymentEngineerRanks,
    'project-categories': fetchAdminProjectCategories,
    skills: fetchAdminSkills,
    'issue-types': fetchAdminIssueTypes,
    'task-types': fetchAdminTaskTypes,
    'task-categories': fetchAdminTaskCategories,
    'project-types': fetchAdminProjectTypes,
    'functional-unit-categories': fetchAdminFunctionalUnitCategories,
    'work-categories': fetchAdminWorkCategories,
    statuses: fetchAdminStatuses,
    priorities: fetchAdminPriorities,
  };
  return useQuery({
    queryKey: ['admin-reference', tab],
    queryFn: fetchers[tab],
  });
}

function ManagementCheckboxList({
  legend,
  hint,
  inputName,
  emptyMessage,
  options,
  selectedIds,
}: {
  legend: string;
  hint: string;
  inputName: string;
  emptyMessage: string;
  options: { id: string; fullName: string; roleTitle: string }[];
  selectedIds: Set<string>;
}) {
  return (
    <fieldset className="mt-1">
      <legend className="text-sm text-text2">{legend}</legend>
      <p className="mt-1 text-xs text-text3">{hint}</p>
      <div className="mt-2 max-h-56 space-y-1 overflow-auto rounded-lg border border-border bg-bg3 p-3">
        {options.length === 0 && <p className="text-sm text-text2">{emptyMessage}</p>}
        {options.map((person) => (
          <label key={person.id} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name={inputName}
              value={person.id}
              defaultChecked={selectedIds.has(person.id)}
              className="mt-0.5"
            />
            <span>
              {person.fullName}
              <span className="text-text2"> · {person.roleTitle}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function WorkCategoryManagerFields({ initial }: { initial?: ReferenceItem }) {
  const { data: management = [] } = useQuery({
    queryKey: ['team-management'],
    queryFn: () => fetchTeamManagement(),
  });
  const active = (person: { status?: string; id: string }, selected: Set<string>) =>
    selected.has(person.id) || (person.status ?? 'ACTIVE').toUpperCase() !== 'INACTIVE';
  const byName = (a: { fullName: string }, b: { fullName: string }) =>
    a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
  const managerSelected = new Set((initial?.engineeringManagers ?? []).map((manager) => manager.id));
  const directorSelected = new Set((initial?.directors ?? []).map((person) => person.id));
  const managers = management
    .filter(
      (person) =>
        active(person, managerSelected) &&
        (isEngineeringManagerRole(person.roleTitle) ||
          isDeliveryManagerTitle(person.roleTitle) ||
          isCoeManagerTitle(person.roleTitle) ||
          managerSelected.has(person.id)),
    )
    .slice()
    .sort(byName);
  const directors = management
    .filter(
      (person) =>
        active(person, directorSelected) &&
        (isDirectorTitle(person.roleTitle) ||
          isVpEngineeringTitle(person.roleTitle) ||
          directorSelected.has(person.id)),
    )
    .slice()
    .sort(byName);

  return (
    <>
      <ManagementCheckboxList
        legend="Engineering managers"
        hint="Assigned managers own this functional unit’s projects and team when filters are applied."
        inputName="engineeringManagerManagementIds"
        emptyMessage="No engineering managers found."
        options={managers}
        selectedIds={managerSelected}
      />
      <ManagementCheckboxList
        legend="Directors / VP Engineering"
        hint="Assigned directors and VP Engineering are linked to this functional unit the same way as engineering managers."
        inputName="directorManagementIds"
        emptyMessage="No directors or VP Engineering found."
        options={directors}
        selectedIds={directorSelected}
      />
    </>
  );
}

function ReferenceFormFields({
  tab,
  initial,
  departments,
  streams,
  functionalUnitCategories,
}: {
  tab: RefTab;
  initial?: ReferenceItem;
  departments: ReferenceItem[];
  streams: ReferenceItem[];
  functionalUnitCategories: ReferenceItem[];
}) {
  return (
    <>
      {(tab === 'departments' ||
        tab === 'streams' ||
        tab === 'work-types' ||
        tab === 'leave-types' ||
        tab === 'pm-ranks' ||
        tab === 'deployment-engineer-ranks' ||
        tab === 'project-categories' ||
        tab === 'skills' ||
        tab === 'task-types' ||
        tab === 'task-categories' ||
        tab === 'project-types' ||
        tab === 'functional-unit-categories' ||
        tab === 'work-categories' ||
        tab === 'statuses') && (
        <label className="block text-sm">
          <span className="text-text2">Name</span>
          <input name="name" required defaultValue={initial?.name ?? ''} className={inputClass} />
        </label>
      )}
      {(tab === 'skills' ||
        tab === 'task-types' ||
        tab === 'task-categories' ||
        tab === 'project-types' ||
        tab === 'functional-unit-categories' ||
        tab === 'work-categories') && (
        <label className="block text-sm">
          <span className="text-text2">Description</span>
          <input
            name="description"
            defaultValue={initial?.description ?? ''}
            maxLength={500}
            className={inputClass}
          />
        </label>
      )}
      {tab === 'work-categories' && (
        <>
          <label className="block text-sm">
            <span className="text-text2">Functional unit category</span>
            <select
              name="functionalUnitCategoryId"
              defaultValue={initial?.functionalUnitCategoryId ?? ''}
              className={inputClass}
            >
              <option value="">Select category…</option>
              {functionalUnitCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-text2">Priority</span>
            <input
              name="sortOrder"
              type="number"
              min={1}
              step={1}
              defaultValue={initial?.sortOrder ?? ''}
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-text3">
              Lower number appears first. Leave blank when adding to append at the end.
            </span>
          </label>
          <WorkCategoryManagerFields initial={initial} />
        </>
      )}
      {tab === 'streams' && (
        <DepartmentSelect departments={departments} defaultValue={refItemDepartmentId(initial)} />
      )}
      {tab === 'designations' && (
        <>
          <label className="block text-sm">
            <span className="text-text2">Name</span>
            <input name="name" required defaultValue={initial?.name ?? ''} className={inputClass} />
          </label>
          <label className="block text-sm">
            <span className="text-text2">Code</span>
            <input
              name="code"
              placeholder="e.g. SE"
              defaultValue={initial?.code ?? ''}
              className={inputClass}
            />
          </label>
          {streams.length > 0 ? (
            <StreamSelect streams={streams} defaultValue={refItemStreamId(initial)} />
          ) : (
            <p className="text-sm text-text2">Add a stream first, then create designations.</p>
          )}
          <label className="block text-sm">
            <span className="text-text2">Type</span>
            <select
              name="management"
              className={inputClass}
              defaultValue={initial?.management ? 'true' : 'false'}
            >
              <option value="false">Employee</option>
              <option value="true">Management</option>
            </select>
          </label>
        </>
      )}
      {tab === 'issue-types' && (
        <>
          <label className="block text-sm">
            <span className="text-text2">Name</span>
            <input name="name" required defaultValue={initial?.name ?? ''} className={inputClass} />
          </label>
          <label className="block text-sm">
            <span className="text-text2">Workflow code</span>
            <input name="workflowCode" required defaultValue={initial?.workflowCode ?? ''} className={inputClass} />
          </label>
          <label className="block text-sm">
            <span className="text-text2">Description</span>
            <input name="description" defaultValue={initial?.description ?? ''} className={inputClass} />
          </label>
        </>
      )}
      {tab === 'statuses' && (
        <>
          <label className="block text-sm">
            <span className="text-text2">Sequence</span>
            <input name="sequence" type="number" defaultValue={initial?.sequence ?? 0} className={inputClass} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input name="terminal" type="checkbox" defaultChecked={initial?.terminal} />
            Terminal status
          </label>
          <label className="block text-sm">
            <span className="text-text2">Colour</span>
            <input name="colour" defaultValue={initial?.colour ?? ''} className={inputClass} />
          </label>
        </>
      )}
      {tab === 'priorities' && (
        <>
          <label className="block text-sm">
            <span className="text-text2">Label</span>
            <input name="label" required defaultValue={initial?.label ?? ''} className={inputClass} />
          </label>
          <label className="block text-sm">
            <span className="text-text2">Level</span>
            <input name="level" type="number" defaultValue={initial?.level ?? 1} className={inputClass} />
          </label>
          <label className="block text-sm">
            <span className="text-text2">Colour</span>
            <input name="colour" defaultValue={initial?.colour ?? ''} className={inputClass} />
          </label>
        </>
      )}
    </>
  );
}

export function AdminReferenceSection() {
  const { can } = usePermissions();
  const canImportReference = can(P.REFERENCE_CREATE);
  const [tab, setTab] = useState<RefTab>('departments');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [selected, setSelected] = useState<ReferenceItem | null>(null);
  const [dialog, setDialog] = useState<'create' | 'edit' | null>(null);
  const [editing, setEditing] = useState<ReferenceItem | null>(null);

  const qc = useQueryClient();
  const { data: items, isLoading, isError, error } = useRefQuery(tab);
  const { data: departments = [] } = useQuery({
    queryKey: ['admin-reference', 'departments'],
    queryFn: fetchAdminDepartments,
    enabled: tab === 'streams' || tab === 'designations' || dialog !== null,
  });
  const { data: streams = [] } = useQuery({
    queryKey: ['admin-reference', 'streams'],
    queryFn: fetchAdminStreams,
    enabled: tab === 'designations' || dialog !== null,
  });
  const { data: functionalUnitCategories = [] } = useQuery({
    queryKey: ['admin-reference', 'functional-unit-categories'],
    queryFn: fetchAdminFunctionalUnitCategories,
    enabled: tab === 'work-categories' || tab === 'functional-unit-categories',
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const filteredItems = useMemo(() => {
    if (!items) return [];
    const q = search.toLowerCase();
    const list = search ? items.filter((item) => itemSearchText(item).includes(q)) : [...items];
    if (
      tab === 'work-categories' ||
      tab === 'leave-types' ||
      tab === 'pm-ranks' ||
      tab === 'deployment-engineer-ranks' ||
      tab === 'project-categories'
    ) {
      list.sort(
        (a, b) =>
          (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
          (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base' }),
      );
    }
    return list;
  }, [items, search, tab]);

  const columns = gridColumns(tab);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-reference'] });
    qc.invalidateQueries({ queryKey: ['departments'] });
    qc.invalidateQueries({ queryKey: ['streams'] });
    qc.invalidateQueries({ queryKey: ['designations'] });
    qc.invalidateQueries({ queryKey: ['roster-designations'] });
    qc.invalidateQueries({ queryKey: ['task-types'] });
    qc.invalidateQueries({ queryKey: ['task-categories'] });
    qc.invalidateQueries({ queryKey: ['project-types'] });
    qc.invalidateQueries({ queryKey: ['project-categories'] });
    qc.invalidateQueries({ queryKey: ['functional-unit-categories'] });
    qc.invalidateQueries({ queryKey: ['work-categories'] });
    qc.invalidateQueries({ queryKey: ['leave-types'] });
  };

  const saveFromForm = async (fd: FormData, itemId?: string) => {
    const name = (fd.get('name') as string)?.trim();
    switch (tab) {
      case 'departments':
        return itemId ? updateAdminDepartment(itemId, name) : createAdminDepartment(name);
      case 'streams':
        return itemId
          ? updateAdminStream(itemId, name, fd.get('departmentId') as string)
          : createAdminStream(name, fd.get('departmentId') as string);
      case 'designations':
        return itemId
          ? updateAdminDesignation(
              itemId,
              name,
              fd.get('streamId') as string,
              (fd.get('code') as string) || undefined,
              fd.get('management') === 'true',
            )
          : createAdminDesignation(
              name,
              fd.get('streamId') as string,
              (fd.get('code') as string) || undefined,
              fd.get('management') === 'true',
            );
      case 'work-types':
        return itemId ? updateAdminWorkType(itemId, name) : createAdminWorkType(name);
      case 'leave-types':
        return itemId ? updateAdminLeaveType(itemId, name) : createAdminLeaveType(name);
      case 'pm-ranks':
        return itemId ? updateAdminPmRank(itemId, name) : createAdminPmRank(name);
      case 'deployment-engineer-ranks':
        return itemId
          ? updateAdminDeploymentEngineerRank(itemId, name)
          : createAdminDeploymentEngineerRank(name);
      case 'project-categories':
        return itemId ? updateAdminProjectCategory(itemId, name) : createAdminProjectCategory(name);
      case 'skills': {
        const description = ((fd.get('description') as string) || '').trim() || undefined;
        return itemId
          ? updateAdminSkill(itemId, name, description)
          : createAdminSkill(name, description);
      }
      case 'task-types': {
        const description = ((fd.get('description') as string) || '').trim() || undefined;
        return itemId
          ? updateAdminTaskType(itemId, name, description)
          : createAdminTaskType(name, description);
      }
      case 'task-categories': {
        const description = ((fd.get('description') as string) || '').trim() || undefined;
        return itemId
          ? updateAdminTaskCategory(itemId, name, description)
          : createAdminTaskCategory(name, description);
      }
      case 'project-types': {
        const description = ((fd.get('description') as string) || '').trim() || undefined;
        return itemId
          ? updateAdminProjectType(itemId, name, description)
          : createAdminProjectType(name, description);
      }
      case 'functional-unit-categories': {
        const description = ((fd.get('description') as string) || '').trim() || undefined;
        return itemId
          ? updateAdminFunctionalUnitCategory(itemId, name, description)
          : createAdminFunctionalUnitCategory(name, description);
      }
      case 'work-categories': {
        const description = ((fd.get('description') as string) || '').trim() || undefined;
        const engineeringManagerManagementIds = fd
          .getAll('engineeringManagerManagementIds')
          .map((value) => String(value));
        const directorManagementIds = fd.getAll('directorManagementIds').map((value) => String(value));
        const sortRaw = String(fd.get('sortOrder') ?? '').trim();
        const parsed = Number(sortRaw);
        const sortOrder = sortRaw === '' || Number.isNaN(parsed) ? undefined : parsed;
        const functionalUnitCategoryId =
          String(fd.get('functionalUnitCategoryId') ?? '').trim() || null;
        return itemId
          ? updateAdminWorkCategory(
              itemId,
              name,
              description,
              engineeringManagerManagementIds,
              sortOrder,
              functionalUnitCategoryId,
              directorManagementIds,
            )
          : createAdminWorkCategory(
              name,
              description,
              engineeringManagerManagementIds,
              sortOrder,
              functionalUnitCategoryId,
              directorManagementIds,
            );
      }
      case 'issue-types':
        return itemId
          ? updateAdminIssueType(itemId, {
              name,
              workflowCode: (fd.get('workflowCode') as string).trim().toUpperCase(),
              description: (fd.get('description') as string) || undefined,
            })
          : createAdminIssueType({
              name,
              workflowCode: (fd.get('workflowCode') as string).trim().toUpperCase(),
              description: (fd.get('description') as string) || undefined,
            });
      case 'statuses': {
        const payload = {
          name,
          sequence: Number(fd.get('sequence')),
          terminal: fd.get('terminal') === 'on',
          colour: (fd.get('colour') as string) || undefined,
        };
        return itemId ? updateAdminStatus(itemId, payload) : createAdminStatus(payload);
      }
      case 'priorities': {
        const payload = {
          label: (fd.get('label') as string).trim(),
          level: Number(fd.get('level')),
          slaResponseHrs: editing?.slaResponseHrs ?? 24,
          slaResolveHrs: editing?.slaResolveHrs ?? 72,
          colour: (fd.get('colour') as string) || undefined,
        };
        return itemId ? updateAdminPriority(itemId, payload) : createAdminPriority(payload);
      }
    }
  };

  const saveMut = useMutation({
    mutationFn: ({ fd, itemId }: { fd: FormData; itemId?: string }) => saveFromForm(fd, itemId),
    onSuccess: () => {
      setDialog(null);
      setEditing(null);
      setSelected(null);
      invalidate();
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      switch (tab) {
        case 'departments':
          return deleteAdminDepartment(id);
        case 'streams':
          return deleteAdminStream(id);
        case 'designations':
          return deleteAdminDesignation(id);
        case 'work-types':
          return deleteAdminWorkType(id);
        case 'leave-types':
          return deleteAdminLeaveType(id);
        case 'pm-ranks':
          return deleteAdminPmRank(id);
        case 'deployment-engineer-ranks':
          return deleteAdminDeploymentEngineerRank(id);
        case 'project-categories':
          return deleteAdminProjectCategory(id);
        case 'skills':
          return deleteAdminSkill(id);
        case 'issue-types':
          return deleteAdminIssueType(id);
        case 'task-types':
          return deleteAdminTaskType(id);
        case 'task-categories':
          return deleteAdminTaskCategory(id);
        case 'project-types':
          return deleteAdminProjectType(id);
        case 'functional-unit-categories':
          return deleteAdminFunctionalUnitCategory(id);
        case 'work-categories':
          return deleteAdminWorkCategory(id);
        case 'statuses':
          return deleteAdminStatus(id);
        case 'priorities':
          return deleteAdminPriority(id);
      }
    },
    onSuccess: (_, id) => {
      if (selected?.id === id) setSelected(null);
      invalidate();
    },
    onError: (error) => {
      window.alert(apiErrorMessage(error));
    },
  });

  const openEdit = (item: ReferenceItem) => {
    setSelected(null);
    setEditing(item);
    setDialog('edit');
  };

  const closeDialog = () => {
    setDialog(null);
    setEditing(null);
    saveMut.reset();
  };

  const handleSave = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    saveMut.mutate({ fd: new FormData(e.currentTarget), itemId: editing?.id });
  };

  const formDisabled =
    (tab === 'streams' && !departments.length) ||
    (tab === 'designations' && !streams.length);

  return (
    <div>
      <p className="text-sm text-text2">
        Manage lookup values used across the application. Changes apply immediately.
      </p>

      {canImportReference &&
        tab !== 'skills' &&
        tab !== 'work-types' &&
        tab !== 'leave-types' &&
        tab !== 'pm-ranks' &&
        tab !== 'deployment-engineer-ranks' &&
        tab !== 'project-categories' &&
        tab !== 'task-types' &&
        tab !== 'task-categories' &&
        tab !== 'project-types' &&
        tab !== 'functional-unit-categories' &&
        tab !== 'work-categories' && (
        <ReferenceDataExcelUpload onImported={invalidate} />
      )}
      {canImportReference && tab === 'skills' && (
        <ReferenceDataExcelUpload
          variant="skills"
          onImported={invalidate}
          downloading={downloadingExcel}
          onDownload={async () => {
            setDownloadingExcel(true);
            try {
              await downloadSkillsExcel(items ?? []);
            } finally {
              setDownloadingExcel(false);
            }
          }}
        />
      )}
      {canImportReference && tab === 'work-types' && (
        <ReferenceDataExcelUpload
          variant="work-types"
          onImported={invalidate}
          downloading={downloadingExcel}
          onDownload={async () => {
            setDownloadingExcel(true);
            try {
              await downloadWorkTypesExcel(items ?? []);
            } finally {
              setDownloadingExcel(false);
            }
          }}
        />
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {REF_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setTab(t.key);
              setSelected(null);
              setSearchInput('');
              setSearch('');
            }}
            className={`rounded-lg px-3 py-1.5 text-sm ${
              tab === t.key ? 'bg-accent text-[var(--accent-fg)]' : 'border border-border hover:bg-bg3'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <label className="min-w-[12rem] flex-1 text-sm">
          <span className="text-text2">Search</span>
          <div className="relative mt-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text2" size={16} />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search…"
              className="w-full rounded-lg border border-border bg-bg3 py-2 pl-9 pr-3 text-sm"
            />
          </div>
        </label>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setDialog('create');
          }}
          className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-bg3"
        >
          <Plus size={16} />
          Add {REF_TABS.find((t) => t.key === tab)?.addLabel
            ?? REF_TABS.find((t) => t.key === tab)?.label?.replace(/s$/, '')
            ?? 'item'}
        </button>
      </div>

      {isLoading && <p className="mt-4 text-text2">Loading…</p>}

      {isError && (
        <p className="mt-4 text-sm text-danger">
          Failed to load {REF_TABS.find((t) => t.key === tab)?.label?.toLowerCase() ?? 'data'}.
          {(error as Error)?.message ? ` ${(error as Error).message}` : ''}
        </p>
      )}

      {!isLoading && !isError && (
        <div className="mt-4 rounded-xl border border-border">
          <div className="max-h-[min(70vh,720px)] overflow-auto">
            <table className="w-max min-w-full text-left text-sm">
              <thead className="sticky top-0 z-10 bg-bg2 text-xs font-semibold uppercase tracking-wide text-text2 shadow-[0_1px_0_var(--border)]">
                <tr className="whitespace-nowrap">
                  <th className="w-12 px-3 py-2 text-center">#</th>
                  {columns.map((col) => (
                    <th key={col.key} className="px-4 py-2">
                      {col.header}
                    </th>
                  ))}
                  <th className="px-4 py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item, index) => (
                  <tr key={item.id} className="border-t border-border hover:bg-bg2/50">
                    <td className={`${cellClass} text-center text-xs tabular-nums text-text2`}>{index + 1}</td>
                    {columns.map((col, colIndex) => (
                      <td key={col.key} className={cellClass}>
                        {colIndex === 0 ? (
                          <button
                            type="button"
                            onClick={() => setSelected(item)}
                            className="max-w-[240px] truncate font-medium text-accent hover:underline"
                            title={col.render(item)}
                          >
                            {col.render(item)}
                          </button>
                        ) : (
                          <span className="text-text2">{col.render(item)}</span>
                        )}
                      </td>
                    ))}
                    <td className={cellClass}>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="rounded p-1 text-text2 hover:bg-bg3"
                          title="Edit"
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Delete "${refDisplayName(item)}"?`)) {
                              deleteMut.mutate(item.id);
                            }
                          }}
                          className="rounded p-1 text-danger hover:bg-danger/10"
                          title="Delete"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredItems.length === 0 && (
                  <tr>
                    <td colSpan={columns.length + 2} className="px-4 py-8 text-center text-text2">
                      {search ? `No matches for "${search}".` : 'No entries yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-4 py-2 text-xs text-text2">
            {filteredItems.length} record{filteredItems.length !== 1 ? 's' : ''}
            {search ? ` matching "${search}"` : ''}
          </p>
        </div>
      )}

      {selected && (
        <AdminReferenceDetailPanel
          tab={tab}
          item={selected}
          onClose={() => setSelected(null)}
          onEdit={() => openEdit(selected)}
        />
      )}

      {dialog && (
        <SlideOverPanel
          title={
            dialog === 'create'
              ? `Add ${REF_TABS.find((t) => t.key === tab)?.label}`
              : `Edit ${refDisplayName(editing!)}`
          }
          subtitle="Reference data"
          onClose={closeDialog}
          wide
        >
          <form onSubmit={handleSave} className="space-y-3">
            {saveMut.isError && (
              <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
                {apiErrorMessage(saveMut.error)}
              </p>
            )}
            <ReferenceFormFields
              tab={tab}
              initial={editing ?? undefined}
              departments={departments}
              streams={streams}
              functionalUnitCategories={functionalUnitCategories}
            />
            <div className="flex gap-3 pt-2">
              <button
                type="submit"
                disabled={saveMut.isPending || formDisabled}
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium disabled:opacity-50"
                style={{ color: 'var(--accent-fg)' }}
              >
                {saveMut.isPending ? 'Saving…' : 'Save'}
              </button>
              <button type="button" onClick={closeDialog} className="rounded-lg border border-border px-4 py-2 text-sm">
                Cancel
              </button>
            </div>
          </form>
        </SlideOverPanel>
      )}
    </div>
  );
}
