import ExcelJS from 'exceljs';

const HEADER_FILL = 'D9E1F2';
const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } },
};

export interface ProjectReportExcelRow {
  groupName: string;
  groupSpan: number;
  showGroup: boolean;
  values: string[];
}

function stamp() {
  return new Date().toISOString().slice(0, 10);
}

function styleHeader(cell: ExcelJS.Cell) {
  cell.font = { bold: true };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${HEADER_FILL}` } };
  cell.alignment = { vertical: 'middle', wrapText: true };
  cell.border = THIN_BORDER as ExcelJS.Borders;
}

function styleBody(cell: ExcelJS.Cell) {
  cell.alignment = { vertical: 'top', wrapText: true };
  cell.border = THIN_BORDER as ExcelJS.Borders;
}

export async function downloadProjectReportExcel(options: {
  filename: string;
  sheetName: string;
  headers: string[];
  rows: ProjectReportExcelRow[];
}): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DFN-PlanX';
  const sheet = workbook.addWorksheet(options.sheetName.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  options.headers.forEach((_, index) => {
    sheet.getColumn(index + 1).width = index === 1 ? 28 : 36;
  });

  const headerRow = sheet.getRow(1);
  headerRow.height = 22;
  options.headers.forEach((header, index) => {
    const excelCell = headerRow.getCell(index + 1);
    excelCell.value = header;
    styleHeader(excelCell);
  });

  options.rows.forEach((row, index) => {
    const excelRowNumber = index + 2;
    const excelRow = sheet.getRow(excelRowNumber);
    if (row.showGroup) {
      const groupCell = excelRow.getCell(1);
      groupCell.value = row.groupName || '—';
      styleBody(groupCell);
      if (row.groupSpan > 1) {
        sheet.mergeCells(excelRowNumber, 1, excelRowNumber + row.groupSpan - 1, 1);
      }
    }
    row.values.forEach((value, valueIndex) => {
      const excelCell = excelRow.getCell(valueIndex + 2);
      excelCell.value = value || '—';
      styleBody(excelCell);
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${options.filename}-${stamp()}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function downloadProjectManagerAssignmentExcel(options: {
  personHeader: string;
  filename: string;
  assigned: { label: string; designation?: string; rank?: string; projects: string[] }[];
  unassigned: string[];
}): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DFN-PlanX';

  const assignedSheet = workbook.addWorksheet('Current Assigned Projects', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  assignedSheet.getColumn(1).width = 36;
  assignedSheet.getColumn(2).width = 28;
  assignedSheet.getColumn(3).width = 22;
  assignedSheet.getColumn(4).width = 32;
  const assignedHeader = assignedSheet.getRow(1);
  [options.personHeader, 'Designation', 'Rank', 'Project'].forEach((header, index) => {
    const cell = assignedHeader.getCell(index + 1);
    cell.value = header;
    styleHeader(cell);
  });
  let rowNumber = 2;
  options.assigned.forEach((group) => {
    const names = group.projects.length > 0 ? group.projects : [''];
    names.forEach((projectName, index) => {
      const excelRow = assignedSheet.getRow(rowNumber);
      if (index === 0) {
        const personCell = excelRow.getCell(1);
        personCell.value = group.label;
        styleBody(personCell);
        const designationCell = excelRow.getCell(2);
        designationCell.value = group.designation ?? '';
        styleBody(designationCell);
        const rankCell = excelRow.getCell(3);
        rankCell.value = group.rank ?? '';
        styleBody(rankCell);
        if (names.length > 1) {
          assignedSheet.mergeCells(rowNumber, 1, rowNumber + names.length - 1, 1);
          assignedSheet.mergeCells(rowNumber, 2, rowNumber + names.length - 1, 2);
          assignedSheet.mergeCells(rowNumber, 3, rowNumber + names.length - 1, 3);
        }
      }
      const projectCell = excelRow.getCell(4);
      projectCell.value = projectName;
      styleBody(projectCell);
      rowNumber += 1;
    });
  });

  const unassignedSheet = workbook.addWorksheet('Un Assigned Projects', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  unassignedSheet.getColumn(1).width = 32;
  unassignedSheet.getColumn(2).width = 36;
  const unassignedHeader = unassignedSheet.getRow(1);
  ['Project', options.personHeader].forEach((header, index) => {
    const cell = unassignedHeader.getCell(index + 1);
    cell.value = header;
    styleHeader(cell);
  });
  options.unassigned.forEach((name, index) => {
    const excelRow = unassignedSheet.getRow(index + 2);
    const projectCell = excelRow.getCell(1);
    projectCell.value = name;
    styleBody(projectCell);
    styleBody(excelRow.getCell(2));
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${options.filename}-${stamp()}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
