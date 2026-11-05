import { SlideOverPanel } from '@/components/SlideOverPanel';
import { ProjectDetailPage } from '@/pages/ProjectDetail/ProjectDetailPage';
import { useProject } from '@/hooks/useProjects';

interface ProjectSlideOverPanelProps {
  projectId: string;
  onClose: () => void;
}

export function ProjectSlideOverPanel({ projectId, onClose }: ProjectSlideOverPanelProps) {
  const { data: project } = useProject(projectId);

  const subtitle = [
    project?.clientName,
    project?.projectTypeName,
    project?.workCategoryName,
    project?.product && `Product: ${project.product}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <SlideOverPanel
      title={project?.name ?? 'Project'}
      subtitle={subtitle || undefined}
      onClose={onClose}
      size="half"
      accent
    >
      <ProjectDetailPage projectId={projectId} embedded />
    </SlideOverPanel>
  );
}
