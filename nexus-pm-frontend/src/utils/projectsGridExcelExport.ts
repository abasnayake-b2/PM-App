import ExcelJS from 'exceljs';
import type { Project } from '@/types';

const HEADER_FILL = 'D9E1F2';
const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } },
};

const HEADERS = [
  '#',
  'Project',
  'Product',
  'Type',
  'Project category',
  'Functional unit',
  'Client',
  'Project Managers',
  'Delivery Manager',
  'Deployment Engineers',
  'Engineering Manager',
  'Architect',
  'VP',
  'RAG',
  'Region',
  'Country',
  'Team',
  'Status',
] as const;

function stamp() {
  return new Date().toISOString().slice(0, 10);
}

function names(people?: { name: string }[]) {
  const joined = (people ?? [])
    .map((person) => person.name?.trim())
    .filter((name): name is string => Boolean(name))
    .join(', ');
  return joined || '—';
}

function text(value?: string | number | null) {
  if (value == null) return '—';
  const trimmed = String(value).trim();
  return trimmed || '—';
}

function projectRow(project: Project, index: number): (string | number)[] {
  return [
    index + 1,
    text(project.name),
    text(project.product),
    text(project.projectTypeName),
    text(project.projectCategoryName),
    text(project.workCategoryName),
    text(project.clientName),
    names(project.projectManagers),
    text(project.deliveryManagerName),
    names(project.deploymentSupportEngineers),
    text(project.engineeringManagerName),
    text(project.architectEmployeeName),
    text(project.vpName),
    text(project.ragStatus),
    text(project.regionName),
    text(project.countryName),
    project.teamSize ?? 0,
    text(project.status),
  ];
}

export async function downloadProjectsGridExcel(projects: Project[]): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DFN-PlanX';
  const sheet = workbook.addWorksheet('Projects', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  HEADERS.forEach((_, index) => {
    sheet.getColumn(index + 1).width = index === 0 ? 6 : 24;
  });
  sheet.getColumn(2).width = 28;
  sheet.getColumn(7).width = 36;
  sheet.getColumn(9).width = 36;

  const headerRow = sheet.getRow(1);
  headerRow.height = 22;
  HEADERS.forEach((header, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = header;
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${HEADER_FILL}` } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER as ExcelJS.Borders;
  });

  projects.forEach((project, index) => {
    const excelRow = sheet.getRow(index + 2);
    projectRow(project, index).forEach((value, columnIndex) => {
      const cell = excelRow.getCell(columnIndex + 1);
      cell.value = value;
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = THIN_BORDER as ExcelJS.Borders;
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `projects-${stamp()}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
