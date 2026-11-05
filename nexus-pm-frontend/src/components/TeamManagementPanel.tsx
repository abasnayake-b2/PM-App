import { Pencil, Trash2, X } from 'lucide-react';
import type { TeamManagement } from '@/api/teamRoster.api';
import { ResourceAvatar } from '@/components/ResourceAvatar';

interface TeamManagementPanelProps {
  member: TeamManagement;
  canEdit?: boolean;
  onClose: () => void;
  onEdit?: () => void;
  onPermanentDelete?: () => void;
}

function DetailRow({ label, value }: { label: string; value?: string | null }) {
  const display = value?.trim() || '—';
  return (
    <div className="border-b border-border py-3 last:border-b-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-text2">{label}</dt>
      <dd className="mt-1 text-sm">{display}</dd>
    </div>
  );
}

export function TeamManagementPanel({
  member,
  canEdit,
  onClose,
  onEdit,
  onPermanentDelete,
}: TeamManagementPanelProps) {
  return (
    <>
      <button
        type="button"
        aria-label="Close panel"
        className="fixed inset-0 z-40 bg-black/50"
        onClick={onClose}
      />
      <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l glass-panel">
        <div className="flex items-start justify-between gap-3 border-b border-border p-5">
          <div className="flex min-w-0 items-center gap-3">
            <ResourceAvatar
              name={member.fullName}
              size="md"
              imageUrl={member.profilePictureUrl}
            />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold">{member.fullName}</h2>
              <p className="text-sm text-text2">{member.roleTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-text2 hover:bg-bg3 hover:text-text"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <dl className="rounded-xl border border-border bg-bg3 px-4">
            <DetailRow label="Role" value={member.roleTitle} />
            <DetailRow label="Department" value={member.departmentName} />
            <DetailRow label="First name" value={member.firstName} />
            <DetailRow label="Last name" value={member.lastName} />
            <DetailRow label="Supervisor" value={member.supervisorFullName ?? member.supervisorName} />
            <DetailRow label="Employment type" value={member.employmentType} />
            <DetailRow label="Status" value={member.status} />
            <DetailRow label="Created by" value={member.createdByName} />
            <DetailRow label="Updated by" value={member.updatedByName} />
          </dl>
        </div>

        {canEdit && (onEdit || onPermanentDelete) && (
          <div className="space-y-2 border-t border-border p-5">
            {onEdit && (
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-bg3"
              >
                <Pencil size={16} />
                Edit management record
              </button>
            )}
            {onPermanentDelete && (
              <button
                type="button"
                onClick={onPermanentDelete}
                className="inline-flex items-center gap-2 rounded-lg border border-danger/40 px-4 py-2 text-sm font-medium text-danger hover:bg-danger/10"
              >
                <Trash2 size={16} />
                Permanently delete
              </button>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
