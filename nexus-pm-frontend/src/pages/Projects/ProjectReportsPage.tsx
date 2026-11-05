import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, Search, X } from 'lucide-react';
import { CheckboxMultiSelect } from '@/components/CheckboxMultiSelect';
import { ProjectSlideOverPanel } from '@/components/ProjectSlideOverPanel';
import { SlideOverPanel } from '@/components/SlideOverPanel';
import { TeamRosterMemberForm } from '@/components/TeamRosterMemberForm';
import { TeamRosterMemberPanel } from '@/components/TeamRosterMemberPanel';
import { updateProject, type UpdateProjectPayload } from '@/api/projects.api';
import { fetchTeamRosterMembers, type TeamRosterMember } from '@/api/teamRoster.api';
import { useProjects } from '@/hooks/useProjects';
import { useUpdateTeamRosterMember, type TeamRosterMemberPayload } from '@/hooks/useTeamRoster';
import { usePermissions } from '@/hooks/usePermissions';
import type { Project } from '@/types';
import { P } from '@/utils/permissions';
import {
  downloadProjectManagerAssignmentExcel,
} from '@/utils/projectReportsExcelExport';

type ReportTab = 'project-manager' | 'deployment-engineer';
type AssignmentRole = 'pm' | 'de';

const TABS: { id: ReportTab; label: string }[] = [
  { id: 'project-manager', label: 'by Project Manager' },
  { id: 'deployment-engineer', label: 'by Deployment Support Engineer' },
];

function compareText(left: string, right: string) {
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right, undefined, { sensitivity: 'base' });
}

interface AssignedGroup {
  id: string;
  label: string;
  designation: string;
  rank: string;
  projects: Project[];
}

interface AssignmentPerson {
  id: string;
  name: string;
  designation?: string;
  rank?: string;
}

function peopleOnProject(project: Project, role: AssignmentRole) {
  const people = role === 'pm' ? project.projectManagers : project.deploymentSupportEngineers;
  return people ?? [];
}

function hasAssignee(project: Project, role: AssignmentRole) {
  return peopleOnProject(project, role).some((person) => person.id && person.name?.trim());
}

function buildAssignmentView(
  projects: Project[],
  people: AssignmentPerson[],
  role: AssignmentRole,
): { assigned: AssignedGroup[]; unassigned: Project[] } {
  const assigned = people.map((person) => {
    const designation = person.designation?.trim() ?? '';
    const rank = person.rank?.trim() ?? '';
    const owned = projects
      .filter((project) => peopleOnProject(project, role).some((member) => member.id === person.id))
      .sort((left, right) => compareText(left.name, right.name));
    return { id: person.id, label: person.name, designation, rank, projects: owned };
  });

  const unassigned = projects
    .filter((project) => !hasAssignee(project, role))
    .sort((left, right) => compareText(left.name, right.name));

  return { assigned, unassigned };
}

function assignmentPayload(project: Project, personIds: string[], role: AssignmentRole): UpdateProjectPayload {
  return {
    name: project.name,
    product: project.product ?? null,
    projectTypeId: project.projectTypeId ?? null,
    projectCategoryId: project.projectCategoryId ?? null,
    workCategoryId: project.workCategoryId ?? null,
    jiraProjectKey: project.jiraProjectKey ?? null,
    leadEmployeeId: project.leadEmployeeId,
    architectEmployeeId: project.architectEmployeeId ?? null,
    engineeringManagerManagementId: project.engineeringManagerManagementId ?? null,
    deliveryManagerManagementId: project.deliveryManagerManagementId ?? null,
    ...(role === 'pm'
      ? { projectManagerEmployeeIds: personIds }
      : { deploymentEngineerEmployeeIds: personIds }),
    status: project.status,
    startDate: project.startDate,
    endDate: project.endDate,
  };
}

function activeTeam(
  members: {
    id: string;
    fullName: string;
    status?: string;
    teamName?: string;
    designation?: string;
    pmRank?: string;
    deploymentEngineerRank?: string;
  }[],
  teamName: string,
  role: AssignmentRole,
) {
  return members
    .filter((member) => (member.status ?? '').toUpperCase() === 'ACTIVE')
    .filter((member) => (member.teamName ?? '').trim().toLowerCase() === teamName)
    .map((member) => {
      const rank = role === 'pm' ? member.pmRank : member.deploymentEngineerRank;
      return {
        id: member.id,
        name: member.fullName,
        designation: member.designation?.trim() ?? '',
        rank,
        plainName: member.fullName,
      };
    })
    .sort((left, right) => left.plainName.localeCompare(right.plainName, undefined, { sensitivity: 'base' }));
}

export function ProjectReportsPage() {
  const { can } = usePermissions();
  const canAssign = can(P.PROJECTS_UPDATE);
  const canEditRoster = can(P.TEAM_UPDATE) || can(P.TEAM_CREATE);
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<ReportTab>('project-manager');
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [openPersonId, setOpenPersonId] = useState<string | null>(null);
  const [editingEmployee, setEditingEmployee] = useState<TeamRosterMember | null>(null);
  const [downloading, setDownloading] = useState(false);
  const { data, isLoading, isError } = useProjects({ size: 1000 });
  const { data: rosterMembers = [] } = useQuery({
    queryKey: ['team-roster-members', 'projects-people'],
    queryFn: () => fetchTeamRosterMembers(undefined, true),
  });
  const updateEmployee = useUpdateTeamRosterMember(editingEmployee?.id ?? '');
  const openMember = rosterMembers.find((member) => member.id === openPersonId) ?? null;
  const projects = data?.content ?? [];

  const options = useMemo(
    () => ({
      projectManagers: activeTeam(rosterMembers, 'project management', 'pm'),
      deploymentEngineers: activeTeam(rosterMembers, 'deployment engineering', 'de'),
    }),
    [rosterMembers],
  );

  const role: AssignmentRole = tab === 'deployment-engineer' ? 'de' : 'pm';
  const rosterPeople = role === 'pm' ? options.projectManagers : options.deploymentEngineers;

  const assignment = useMemo(() => {
    const listed = new Set(rosterPeople.map((person) => person.id));
    const extras: AssignmentPerson[] = [];
    for (const project of projects) {
      for (const person of peopleOnProject(project, role)) {
        if (!person.id || !person.name?.trim() || listed.has(person.id)) continue;
        listed.add(person.id);
        const member = rosterMembers.find((item) => item.id === person.id);
        const rank = (role === 'pm' ? member?.pmRank : member?.deploymentEngineerRank)?.trim() ?? '';
        const plainName = member?.fullName?.trim() || person.name.trim().replace(/\([^)]*\)\s*$/, '').trim();
        extras.push({
          id: person.id,
          name: plainName,
          designation: member?.designation?.trim() ?? '',
          rank,
        });
      }
    }
    const people = [
      ...rosterPeople.map((person) => ({
        id: person.id,
        name: person.plainName,
        designation: person.designation,
        rank: person.rank,
      })),
      ...extras,
    ].sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }));
    return buildAssignmentView(projects, people, role);
  }, [projects, rosterPeople, rosterMembers, role]);

  const assignPeople = useMutation({
    mutationFn: ({ project, personIds, assignRole }: { project: Project; personIds: string[]; assignRole: AssignmentRole }) =>
      updateProject(project.id, assignmentPayload(project, personIds, assignRole)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });

  const personLabel = role === 'pm' ? 'Project Manager' : 'Deployment Support Engineer';

  const download = async () => {
    setDownloading(true);
    try {
      await downloadProjectManagerAssignmentExcel({
        personHeader: personLabel,
        filename:
          role === 'pm' ? 'report-by-project-manager' : 'report-by-deployment-support-engineer',
        assigned: assignment.assigned.map((group) => ({
          label: group.label,
          designation: group.designation,
          rank: group.rank,
          projects: group.projects.map((project) => project.name),
        })),
        unassigned: assignment.unassigned.map((project) => project.name),
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div>
      <div className="flex items-center gap-3">
        <FileSpreadsheet className="text-accent" size={28} />
        <div>
          <h1 className="text-2xl font-bold">Reports</h1>
          <p className="text-text2">
            {role === 'de'
              ? 'Assigned projects by deployment support engineer, and projects still waiting for one'
              : 'Assigned projects by project manager, and projects still waiting for one'}
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-2 border-b border-border">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={
              tab === item.id
                ? '-mb-px border-b-2 border-accent px-4 py-2 text-sm font-medium text-accent'
                : '-mb-px border-b-2 border-transparent px-4 py-2 text-sm text-text2 hover:text-text'
            }
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mt-4 flex justify-end">
        <button
          type="button"
          onClick={() => void download()}
          disabled={
            downloading ||
            isLoading ||
            assignment.assigned.length === 0 && assignment.unassigned.length === 0
          }
          className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-bg3 disabled:opacity-50"
        >
          <Download size={16} />
          {downloading ? 'Preparing…' : 'Download Excel'}
        </button>
      </div>

      {isLoading && <p className="mt-6 text-text2">Loading…</p>}
      {isError && <p className="mt-6 text-sm text-danger">Failed to load the report.</p>}

      {!isLoading && !isError && (
        <ProjectManagerAssignment
          key={tab}
          personLabel={personLabel}
          assigned={assignment.assigned}
          unassigned={assignment.unassigned}
          managers={rosterPeople}
          canAssign={canAssign}
          savingProjectId={assignPeople.isPending ? assignPeople.variables?.project.id ?? null : null}
          onOpenProject={setOpenProjectId}
          onOpenPerson={setOpenPersonId}
          onAssign={(project, personIds) => assignPeople.mutate({ project, personIds, assignRole: role })}
          onRemove={(project, personId) => {
            const remaining = peopleOnProject(project, role)
              .map((person) => person.id)
              .filter((id) => id && id !== personId);
            assignPeople.mutate({ project, personIds: remaining, assignRole: role });
          }}
        />
      )}

      {openProjectId && (
        <ProjectSlideOverPanel projectId={openProjectId} onClose={() => setOpenProjectId(null)} />
      )}

      {openPersonId && !editingEmployee && openMember && (
        <TeamRosterMemberPanel
          member={openMember}
          canEdit={canEditRoster}
          onClose={() => setOpenPersonId(null)}
          onEdit={() => setEditingEmployee(openMember)}
        />
      )}
      {openPersonId && !editingEmployee && !openMember && (
        <SlideOverPanel
          title="Employee"
          onClose={() => setOpenPersonId(null)}
          protectUnsaved={false}
        >
          <p className="text-sm text-text2">This person is not on the employee roster.</p>
        </SlideOverPanel>
      )}
      {editingEmployee && canEditRoster && (
        <SlideOverPanel
          title={`Edit ${editingEmployee.fullName}`}
          subtitle="Employee roster"
          onClose={() => setEditingEmployee(null)}
          wide
        >
          <TeamRosterMemberForm
            key={editingEmployee.id}
            initial={editingEmployee}
            loading={updateEmployee.isPending}
            onCancel={() => setEditingEmployee(null)}
            onSubmit={(payload: TeamRosterMemberPayload) => {
              updateEmployee.mutate(payload, {
                onSuccess: () => {
                  setEditingEmployee(null);
                  queryClient.invalidateQueries({ queryKey: ['projects'] });
                  queryClient.invalidateQueries({ queryKey: ['team-roster-members'] });
                },
              });
            }}
          />
        </SlideOverPanel>
      )}
    </div>
  );
}

function CollapsibleColumnHeader({
  label,
  open,
  onToggle,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
}) {
  if (!open) {
    return (
      <th className="w-7 border border-border bg-bg2 p-0 align-top">
        <button
          type="button"
          onClick={onToggle}
          className="flex min-h-[5.5rem] w-7 flex-col items-center gap-1 pt-1.5 text-text2 hover:bg-bg3 hover:text-accent"
          title={`Show ${label.toLowerCase()}`}
          aria-label={`Show ${label.toLowerCase()}`}
        >
          <ChevronRight size={14} />
          <span className="text-[10px] font-medium tracking-wide [writing-mode:vertical-rl] rotate-180">
            {label}
          </span>
        </button>
      </th>
    );
  }
  return (
    <th className="border border-border bg-bg2 px-2.5 py-1.5">
      <span className="flex items-start justify-between gap-1 normal-case">
        <span className="uppercase">{label}</span>
        <button
          type="button"
          onClick={onToggle}
          className="rounded p-0.5 text-text2 hover:bg-bg3 hover:text-accent"
          title={`Collapse ${label.toLowerCase()}`}
          aria-label={`Collapse ${label.toLowerCase()}`}
        >
          <ChevronLeft size={14} />
        </button>
      </span>
    </th>
  );
}

function ProjectManagerAssignment({
  personLabel,
  assigned,
  unassigned,
  managers,
  canAssign,
  savingProjectId,
  onOpenProject,
  onOpenPerson,
  onAssign,
  onRemove,
}: {
  personLabel: string;
  assigned: AssignedGroup[];
  unassigned: Project[];
  managers: { id: string; name: string }[];
  canAssign: boolean;
  savingProjectId: string | null;
  onOpenProject: (projectId: string) => void;
  onOpenPerson: (personId: string) => void;
  onAssign: (project: Project, managerIds: string[]) => void;
  onRemove: (project: Project, personId: string) => void;
}) {
  const [pendingByProject, setPendingByProject] = useState<Record<string, string[]>>({});
  const [nameQuery, setNameQuery] = useState('');
  const [projectQuery, setProjectQuery] = useState('');
  const [showDesignation, setShowDesignation] = useState(false);
  const [showRank, setShowRank] = useState(false);
  const pendingManagerIds = new Set(Object.values(pendingByProject).flat());
  const columnCount = 4;
  const nameNeedle = nameQuery.trim().toLowerCase();
  const projectNeedle = projectQuery.trim().toLowerCase();
  const visibleAssigned = nameNeedle
    ? assigned.filter((group) => group.label.toLowerCase().includes(nameNeedle))
    : assigned;
  const visibleUnassigned = projectNeedle
    ? unassigned.filter((project) => project.name.toLowerCase().includes(projectNeedle))
    : unassigned;

  return (
    <div className="mt-3 grid items-start gap-3 xl:grid-cols-2 xl:gap-32">
      <section className="flex h-[calc(100vh-14rem)] flex-col overflow-hidden rounded-lg border border-border">
        <h2 className="shrink-0 border-b border-border bg-bg2 px-3 py-2 text-center text-xs font-semibold">
          Current Assigned Projects
        </h2>
        <label className="relative block shrink-0 border-b border-border px-3 py-2">
          <Search
            size={14}
            className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-text2"
          />
          <input
            type="search"
            value={nameQuery}
            onChange={(event) => setNameQuery(event.target.value)}
            placeholder={`Search ${personLabel.toLowerCase()} by name`}
            className="w-full rounded-lg border border-border bg-bg2 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-accent"
          />
        </label>
        <div className="min-h-0 flex-1 overflow-y-scroll">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-[1] bg-bg2 text-[11px] font-semibold uppercase tracking-wide text-text2">
            <tr>
              <th className="border border-border bg-bg2 px-2.5 py-1.5">{personLabel}</th>
              <CollapsibleColumnHeader
                label="Designation"
                open={showDesignation}
                onToggle={() => setShowDesignation((open) => !open)}
              />
              <CollapsibleColumnHeader
                label="Rank"
                open={showRank}
                onToggle={() => setShowRank((open) => !open)}
              />
              <th className="border border-border bg-bg2 px-2.5 py-1.5">Project</th>
            </tr>
          </thead>
          <tbody>
            {visibleAssigned.map((group) => {
              const projectRows = group.projects.length > 0 ? group.projects : [null];
              const managerPending = pendingManagerIds.has(group.id) && group.projects.length > 0;
              const pendingClass = managerPending ? 'font-bold text-red-600' : 'font-medium';
              return projectRows.map((project, index) => (
                <tr key={`${group.id}-${project?.id ?? 'empty'}`}>
                  {index === 0 && (
                    <>
                      <td
                        rowSpan={projectRows.length}
                        className="border border-border px-2.5 py-1.5 align-top"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenPerson(group.id)}
                          className={`text-left ${pendingClass} hover:underline`}
                        >
                          {group.label}
                        </button>
                      </td>
                      <td
                        rowSpan={projectRows.length}
                        className={
                          showDesignation
                            ? `border border-border px-2.5 py-1.5 align-top ${pendingClass}`
                            : 'w-7 border border-border p-0'
                        }
                      >
                        {showDesignation ? group.designation : null}
                      </td>
                      <td
                        rowSpan={projectRows.length}
                        className={
                          showRank
                            ? `border border-border px-2.5 py-1.5 align-top ${pendingClass}`
                            : 'w-7 border border-border p-0'
                        }
                      >
                        {showRank ? group.rank : null}
                      </td>
                    </>
                  )}
                  <td className="border border-border px-2.5 py-1.5">
                    {project ? (
                      <span className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenProject(project.id)}
                          className={managerPending ? 'font-bold text-red-600' : 'font-medium hover:text-accent'}
                        >
                          {project.name}
                        </button>
                        {canAssign && (
                          <button
                            type="button"
                            title={`Remove from ${group.label}`}
                            aria-label={`Remove ${project.name} from ${group.label}`}
                            disabled={savingProjectId === project.id}
                            onClick={() => {
                              if (window.confirm(`Remove ${project.name} from ${group.label}?`)) {
                                onRemove(project, group.id);
                              }
                            }}
                            className="shrink-0 rounded p-0.5 text-text2 hover:bg-danger/10 hover:text-danger disabled:opacity-50"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ));
            })}
            {visibleAssigned.length === 0 && (
              <tr>
                <td colSpan={columnCount} className="border border-border px-2.5 py-6 text-center text-text2">
                  {nameNeedle
                    ? `No ${personLabel.toLowerCase()} matches this name.`
                    : 'No assigned projects.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </section>

      <section className="flex h-[calc(100vh-14rem)] flex-col overflow-hidden rounded-lg border border-border">
        <h2 className="shrink-0 border-b border-border bg-bg2 px-3 py-2 text-center text-xs font-semibold">
          Un Assigned Projects
        </h2>
        <label className="relative block shrink-0 border-b border-border px-3 py-2">
          <Search
            size={14}
            className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-text2"
          />
          <input
            type="search"
            value={projectQuery}
            onChange={(event) => setProjectQuery(event.target.value)}
            placeholder="Search project by name"
            className="w-full rounded-lg border border-border bg-bg2 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-accent"
          />
        </label>
        <div className="min-h-0 flex-1 overflow-y-scroll">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-[1] bg-bg2 text-[11px] font-semibold uppercase tracking-wide text-text2">
            <tr>
              <th className="border border-border bg-bg2 px-2.5 py-1.5">Project</th>
              <th className="border border-border bg-bg2 px-2.5 py-1.5">Select {personLabel}</th>
            </tr>
          </thead>
          <tbody>
            {visibleUnassigned.map((project) => (
              <tr key={project.id}>
                <td className="border border-border px-2.5 py-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenProject(project.id)}
                    className="font-medium hover:text-accent"
                  >
                    {project.name}
                  </button>
                </td>
                <td className="relative border border-border px-2.5 py-1 focus-within:z-20">
                  <UnassignedManagerSelect
                    personLabel={personLabel}
                    managers={managers}
                    selectedIds={pendingByProject[project.id] ?? []}
                    onSelectedIdsChange={(managerIds) =>
                      setPendingByProject((current) => ({ ...current, [project.id]: managerIds }))
                    }
                    disabled={!canAssign || savingProjectId === project.id}
                    saving={savingProjectId === project.id}
                    onAssign={(managerIds) => {
                      setPendingByProject((current) => ({ ...current, [project.id]: [] }));
                      onAssign(project, managerIds);
                    }}
                  />
                </td>
              </tr>
            ))}
            {visibleUnassigned.length === 0 && (
              <tr>
                <td colSpan={2} className="border border-border px-2.5 py-6 text-center text-text2">
                  {projectNeedle ? 'No project matches this name.' : 'No unassigned projects.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </section>
    </div>
  );
}

function UnassignedManagerSelect({
  personLabel,
  managers,
  selectedIds,
  onSelectedIdsChange,
  disabled,
  saving,
  onAssign,
}: {
  personLabel: string;
  managers: { id: string; name: string }[];
  selectedIds: string[];
  onSelectedIdsChange: (managerIds: string[]) => void;
  disabled: boolean;
  saving: boolean;
  onAssign: (managerIds: string[]) => void;
}) {
  const plural = `${personLabel.toLowerCase()}s`;
  return (
    <div className="flex items-center gap-2">
      <CheckboxMultiSelect
        hideLabel
        compact
        label={plural}
        className="min-w-0 flex-1"
        options={managers}
        selectedIds={selectedIds}
        onChange={onSelectedIdsChange}
        placeholder={saving ? 'Saving…' : `Select ${plural}…`}
        emptyMessage={`No ${plural} available`}
        disabled={disabled}
      />
      <button
        type="button"
        disabled={disabled || selectedIds.length === 0}
        onClick={() => onAssign(selectedIds)}
        className="shrink-0 rounded-md bg-accent px-2 py-1 text-xs font-medium text-white disabled:opacity-50"
      >
        Assign
      </button>
    </div>
  );
}
