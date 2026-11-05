import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Download } from 'lucide-react';
import { RAGIndicator } from '@/components/RAGIndicator';
import { downloadProjectsGridExcel } from '@/utils/projectsGridExcelExport';
import type { Project } from '@/types';

export interface GridPerson {
  id: string;
  name: string;
  role: string;
}

function PersonButton({
  person,
  onOpen,
}: {
  person: GridPerson;
  onOpen?: (person: GridPerson) => void;
}) {
  if (!person.name.trim()) return <>—</>;
  if (!onOpen) return <>{person.name}</>;
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onOpen(person);
      }}
      className="text-left text-accent hover:underline"
    >
      {person.name}
    </button>
  );
}

function PeopleButtons({
  people,
  role,
  onOpen,
}: {
  people?: { id: string; name: string }[];
  role: string;
  onOpen?: (person: GridPerson) => void;
}) {
  const named = (people ?? []).filter((person) => person.name?.trim());
  if (named.length === 0) return <>—</>;
  return (
    <>
      {named.map((person, index) => (
        <span key={person.id}>
          {index > 0 ? ', ' : null}
          <PersonButton person={{ id: person.id, name: person.name, role }} onOpen={onOpen} />
        </span>
      ))}
    </>
  );
}

const COLUMNS = [
  { id: 'product', label: 'Product' },
  { id: 'type', label: 'Type' },
  { id: 'projectCategory', label: 'Project category' },
  { id: 'functionalUnit', label: 'Functional unit' },
  { id: 'client', label: 'Client' },
  { id: 'projectManagers', label: 'Project Managers' },
  { id: 'deliveryManager', label: 'Delivery Manager' },
  { id: 'deploymentEngineers', label: 'Deployment Engineers' },
  { id: 'engineeringManager', label: 'Engineering Manager' },
  { id: 'architect', label: 'Architect' },
  { id: 'vp', label: 'VP' },
  { id: 'rag', label: 'RAG' },
  { id: 'region', label: 'Region' },
  { id: 'team', label: 'Team' },
  { id: 'status', label: 'Status' },
] as const;

type ColumnId = (typeof COLUMNS)[number]['id'];

const STORAGE_KEY = 'projects-grid-columns';
const INTRODUCED_KEY = 'projects-grid-columns-introduced';
const ALL_COLUMN_IDS = COLUMNS.map((column) => column.id);

function loadVisibleColumns(): ColumnId[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...ALL_COLUMN_IDS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...ALL_COLUMN_IDS];
    const known = new Set<string>(ALL_COLUMN_IDS);
    const selected = parsed.filter((id): id is ColumnId => typeof id === 'string' && known.has(id));
    const introducedRaw = localStorage.getItem(INTRODUCED_KEY);
    const introduced = new Set<string>(
      introducedRaw ? (JSON.parse(introducedRaw) as string[]) : parsed.filter((id) => typeof id === 'string'),
    );
    if (!introduced.has('projectCategory') && !selected.includes('projectCategory')) {
      const typeIndex = selected.indexOf('type');
      selected.splice(typeIndex === -1 ? selected.length : typeIndex + 1, 0, 'projectCategory');
    }
    localStorage.setItem(INTRODUCED_KEY, JSON.stringify(ALL_COLUMN_IDS));
    return selected;
  } catch {
    return [...ALL_COLUMN_IDS];
  }
}

interface ProjectGridProps {
  projects: Project[];
  showManageActions?: boolean;
  onOpen?: (projectId: string) => void;
  onOpenEmployee?: (person: GridPerson) => void;
  onOpenManager?: (person: GridPerson) => void;
}

export function ProjectGrid({
  projects,
  showManageActions = false,
  onOpen,
  onOpenEmployee,
  onOpenManager,
}: ProjectGridProps) {
  const [visible, setVisible] = useState<ColumnId[]>(loadVisibleColumns);
  const [downloading, setDownloading] = useState(false);
  const shown = new Set(visible);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(visible));
  }, [visible]);

  const toggle = (id: ColumnId) => {
    setVisible((current) =>
      current.includes(id) ? current.filter((columnId) => columnId !== id) : [...current, id],
    );
  };

  return (
    <div>
      <div className="mb-2 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={downloading || projects.length === 0}
          onClick={() => {
            setDownloading(true);
            void downloadProjectsGridExcel(projects).finally(() => setDownloading(false));
          }}
          className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-bg3 disabled:opacity-50"
        >
          <Download size={16} />
          {downloading ? 'Preparing…' : 'Download Excel'}
        </button>
        <ColumnPicker
          selected={shown}
          onToggle={toggle}
          onShowAll={() => setVisible([...ALL_COLUMN_IDS])}
        />
      </div>
      <div className="max-h-[calc(100vh-16rem)] overflow-auto rounded-xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 z-[1] bg-bg2 text-xs font-semibold uppercase tracking-wide text-text2">
            <tr>
              <th className="w-12 px-3 py-3">#</th>
              <th className="px-4 py-3">Project</th>
              {shown.has('product') && <th className="px-4 py-3">Product</th>}
              {shown.has('type') && <th className="px-4 py-3">Type</th>}
              {shown.has('projectCategory') && <th className="px-4 py-3">Project category</th>}
              {shown.has('functionalUnit') && <th className="px-4 py-3">Functional unit</th>}
              {shown.has('client') && <th className="px-4 py-3">Client</th>}
              {shown.has('projectManagers') && <th className="px-4 py-3">Project Managers</th>}
              {shown.has('deliveryManager') && <th className="px-4 py-3">Delivery Manager</th>}
              {shown.has('deploymentEngineers') && <th className="px-4 py-3">Deployment Engineers</th>}
              {shown.has('engineeringManager') && <th className="px-4 py-3">Engineering Manager</th>}
              {shown.has('architect') && <th className="px-4 py-3">Architect</th>}
              {shown.has('vp') && <th className="px-4 py-3">VP</th>}
              {shown.has('rag') && <th className="px-4 py-3">RAG</th>}
              {shown.has('region') && <th className="px-4 py-3">Region</th>}
              {shown.has('team') && <th className="px-4 py-3">Team</th>}
              {shown.has('status') && <th className="px-4 py-3">Status</th>}
              {showManageActions && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {projects.map((project, index) => (
              <tr key={project.id} className="border-t border-border hover:bg-bg2/50">
                <td className="px-3 py-3 tabular-nums text-text2">{index + 1}</td>
                <td className="px-4 py-3">
                  {onOpen ? (
                    <button
                      type="button"
                      onClick={() => onOpen(project.id)}
                      className="font-medium hover:text-accent"
                    >
                      {project.name}
                    </button>
                  ) : (
                    <Link to={`/projects/${project.id}`} className="font-medium hover:text-accent">
                      {project.name}
                    </Link>
                  )}
                  {project.archived && (
                    <span className="ml-2 rounded bg-bg3 px-1.5 py-0.5 text-xs text-text2">Archived</span>
                  )}
                </td>
                {shown.has('product') && <td className="px-4 py-3 text-text2">{project.product ?? '—'}</td>}
                {shown.has('type') && (
                  <td className="px-4 py-3 text-text2">{project.projectTypeName ?? '—'}</td>
                )}
                {shown.has('projectCategory') && (
                  <td className="px-4 py-3 text-text2">{project.projectCategoryName ?? '—'}</td>
                )}
                {shown.has('functionalUnit') && (
                  <td className="px-4 py-3 text-text2">{project.workCategoryName ?? '—'}</td>
                )}
                {shown.has('client') && (
                  <td className="px-4 py-3 text-text2">{project.clientName ?? '—'}</td>
                )}
                {shown.has('projectManagers') && (
                  <td className="px-4 py-3 text-text2">
                    <PeopleButtons
                      people={project.projectManagers}
                      role="Project Manager"
                      onOpen={onOpenEmployee}
                    />
                  </td>
                )}
                {shown.has('deliveryManager') && (
                  <td className="px-4 py-3 text-text2">
                    <PersonButton
                      person={{
                        id: project.deliveryManagerManagementId ?? '',
                        name: project.deliveryManagerName ?? '',
                        role: 'Delivery Manager',
                      }}
                      onOpen={project.deliveryManagerManagementId ? onOpenManager : undefined}
                    />
                  </td>
                )}
                {shown.has('deploymentEngineers') && (
                  <td className="px-4 py-3 text-text2">
                    <PeopleButtons
                      people={project.deploymentSupportEngineers}
                      role="Deployment Engineer"
                      onOpen={onOpenEmployee}
                    />
                  </td>
                )}
                {shown.has('engineeringManager') && (
                  <td className="px-4 py-3 text-text2">
                    <PersonButton
                      person={{
                        id: project.engineeringManagerManagementId ?? '',
                        name: project.engineeringManagerName ?? '',
                        role: 'Engineering Manager',
                      }}
                      onOpen={project.engineeringManagerManagementId ? onOpenManager : undefined}
                    />
                  </td>
                )}
                {shown.has('architect') && (
                  <td className="px-4 py-3 text-text2">
                    <PersonButton
                      person={{
                        id: project.architectEmployeeId ?? '',
                        name: project.architectEmployeeName ?? '',
                        role: 'Architect',
                      }}
                      onOpen={project.architectEmployeeId ? onOpenEmployee : undefined}
                    />
                  </td>
                )}
                {shown.has('vp') && (
                  <td className="px-4 py-3 text-text2">
                    <PersonButton
                      person={{
                        id: project.vpManagementId ?? '',
                        name: project.vpName ?? '',
                        role: 'VP',
                      }}
                      onOpen={project.vpManagementId ? onOpenManager : undefined}
                    />
                  </td>
                )}
                {shown.has('rag') && (
                  <td className="px-4 py-3">
                    <RAGIndicator status={project.ragStatus} />
                  </td>
                )}
                {shown.has('region') && (
                  <td className="px-4 py-3 text-text2">{project.regionName ?? '—'}</td>
                )}
                {shown.has('team') && (
                  <td className="px-4 py-3 tabular-nums text-text2">{project.teamSize ?? 0}</td>
                )}
                {shown.has('status') && <td className="px-4 py-3 text-text2">{project.status}</td>}
                {showManageActions && (
                  <td className="px-4 py-3 text-right">
                    {onOpen ? (
                      <button
                        type="button"
                        onClick={() => onOpen(project.id)}
                        className="text-sm font-medium text-accent hover:underline"
                      >
                        Manage
                      </button>
                    ) : (
                      <Link
                        to={`/projects/${project.id}`}
                        className="text-sm font-medium text-accent hover:underline"
                      >
                        Manage
                      </Link>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ColumnPicker({
  selected,
  onToggle,
  onShowAll,
}: {
  selected: Set<ColumnId>;
  onToggle: (id: ColumnId) => void;
  onShowAll: () => void;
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

  const countLabel = selected.size === COLUMNS.length ? 'All columns' : `${selected.size} columns`;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex items-center gap-2 rounded-lg border border-border bg-bg2 px-3 py-1.5 text-sm text-text2 hover:bg-bg3 hover:text-text"
      >
        Columns
        <span className="text-xs">{countLabel}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-64 rounded-lg border border-border bg-bg2 p-2 shadow-lg">
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-border px-2 pb-2">
            <span className="text-xs font-medium uppercase tracking-wide text-text2">Show columns</span>
            <button type="button" onClick={onShowAll} className="text-xs text-accent hover:underline">
              Show all
            </button>
          </div>
          {COLUMNS.map((column) => (
            <label
              key={column.id}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-bg3"
            >
              <input
                type="checkbox"
                checked={selected.has(column.id)}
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
