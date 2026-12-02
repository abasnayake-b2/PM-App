import ExcelJS from 'exceljs';
import type { Allocation } from '@/types';
import {
  barSpanInRange,
  dayIndex,
  daysBetween,
  groupDaysByMonth,
  packAllocationLanes,
  timelineBarLabel,
  todayLocalIso,
  type AllocationLaneSpan,
} from '@/utils/allocationUi';

const HEADER_FILL = 'D9E1F2';
const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } },
};

export interface AllocationGridExcelColumn {
  id: string;
  label: string;
  percent?: boolean;
}

export interface AllocationChartPoint {
  label: string;
  allocated: number;
  notAllocated: number;
}

export interface FunctionalUnitCountRow {
  name: string;
  allocated: number[];
  notAllocated: number[];
}

export interface FunctionalUnitCountGrid {
  months: { label: string }[];
  rows: FunctionalUnitCountRow[];
}

export interface TimelineExportLeave {
  fromDate: string;
  toDate?: string;
  label: string;
}

export interface TimelineExportPerson {
  employeeId: string;
  name: string;
  allocations: Allocation[];
  leaves: TimelineExportLeave[];
}

export interface AllocationGridExcelRow {
  values: (string | number)[];
  /** Hover text for each column. Empty entries are skipped. */
  notes?: (string | undefined)[];
  /** Short functional-unit name, used as that unit's sheet tab. */
  functionalUnitName: string;
  /** Rows this functional-unit cell should cover. 0 when an earlier row already covers it. */
  functionalUnitSpan: number;
  /** Rows this manager cell should cover. 0 when an earlier row already covers it. */
  managerSpan: number;
}

function applyBorder(cell: ExcelJS.Cell) {
  cell.border = THIN_BORDER as ExcelJS.Borders;
}

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object' && 'richText' in value) {
    return value.richText.map((part) => part.text).join('');
  }
  if (typeof value === 'object' && 'text' in value && typeof value.text === 'string') return value.text;
  return '';
}

/** Size columns from their text. Call this before the timeline, which sets its own narrow day columns. */
function fitColumnsToText(sheet: ExcelJS.Worksheet) {
  const lastColumn = sheet.columnCount;
  for (let columnIndex = 1; columnIndex <= lastColumn; columnIndex += 1) {
    let width = 8;
    sheet.getColumn(columnIndex).eachCell({ includeEmpty: false }, (cell) => {
      let text = cellText(cell.value);
      if (typeof cell.numFmt === 'string' && cell.numFmt.includes('%')) text += '%';
      for (const line of text.split('\n')) {
        width = Math.max(width, Math.min(line.length + 2, 60));
      }
    });
    sheet.getColumn(columnIndex).width = width;
  }
}

function sheetTabName(name: string, used: Set<string>): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, ' ').replace(/\s+/g, ' ').trim() || 'Unit';
  const base = cleaned.slice(0, 31);
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tail = ` ${suffix}`;
    candidate = `${base.slice(0, 31 - tail.length)}${tail}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function axisTop(maxValue: number): number {
  if (maxValue <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(maxValue));
  const normalized = maxValue / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

function chartPalette(): { allocated: string; notAllocated: string } {
  const style = getComputedStyle(document.documentElement);
  return {
    allocated: style.getPropertyValue('--accent').trim() || '#2563eb',
    notAllocated: style.getPropertyValue('--amber').trim() || '#d97706',
  };
}

function chartCanvas(points: AllocationChartPoint[]): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
  const width = Math.max(880, points.length * 72 + 96);
  const height = 320;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  return { canvas, context };
}

function drawLegend(
  context: CanvasRenderingContext2D,
  colors: { allocated: string; notAllocated: string },
  y: number,
) {
  const items = [
    { label: 'Allocated', color: colors.allocated },
    { label: 'Not allocated', color: colors.notAllocated },
  ];
  let x = 16;
  context.font = '13px Segoe UI, sans-serif';
  for (const item of items) {
    context.fillStyle = item.color;
    context.fillRect(x, y - 10, 12, 12);
    context.fillStyle = '#374151';
    context.fillText(item.label, x + 18, y);
    x += context.measureText(item.label).width + 48;
  }
}

function drawBarChart(points: AllocationChartPoint[]): string | null {
  const surface = chartCanvas(points);
  if (!surface) return null;
  const { canvas, context } = surface;
  const colors = chartPalette();
  context.fillStyle = '#111827';
  context.font = 'bold 18px Segoe UI, sans-serif';
  context.fillText('Allocated vs not allocated', 16, 28);
  context.font = '13px Segoe UI, sans-serif';
  context.fillStyle = '#6b7280';
  context.fillText('Allocated means at least one allocation overlaps that month. Not allocated is everyone else in this functional unit.', 16, 50);
  drawLegend(context, colors, 78);

  const plot = { left: 48, right: canvas.width - 24, top: 100, bottom: canvas.height - 46 };
  const top = axisTop(Math.max(...points.map((point) => Math.max(point.allocated, point.notAllocated))));
  context.strokeStyle = '#e5e7eb';
  context.fillStyle = '#6b7280';
  context.font = '12px Segoe UI, sans-serif';
  context.textAlign = 'right';
  for (let tick = 0; tick <= 4; tick += 1) {
    const value = Math.round((top * tick) / 4);
    const y = plot.bottom - ((plot.bottom - plot.top) * value) / top;
    context.beginPath();
    context.moveTo(plot.left, y);
    context.lineTo(plot.right, y);
    context.stroke();
    context.fillText(String(value), plot.left - 8, y + 4);
  }

  const groupWidth = (plot.right - plot.left) / points.length;
  const barWidth = Math.min(26, groupWidth * 0.28);
  context.textAlign = 'center';
  points.forEach((point, index) => {
    const center = plot.left + groupWidth * index + groupWidth / 2;
    const bars = [
      { value: point.allocated, x: center - barWidth - 3, color: colors.allocated },
      { value: point.notAllocated, x: center + 3, color: colors.notAllocated },
    ];
    for (const bar of bars) {
      const height = ((plot.bottom - plot.top) * bar.value) / top;
      context.fillStyle = bar.color;
      context.fillRect(bar.x, plot.bottom - height, barWidth, height);
      context.fillStyle = '#111827';
      context.font = 'bold 12px Segoe UI, sans-serif';
      context.fillText(String(bar.value), bar.x + barWidth / 2, plot.bottom - height - 6);
    }
    context.fillStyle = '#374151';
    context.font = '12px Segoe UI, sans-serif';
    context.fillText(point.label, center, plot.bottom + 22);
  });
  context.textAlign = 'left';
  return canvas.toDataURL('image/png').split(',')[1] ?? null;
}

function drawLineChart(points: AllocationChartPoint[]): string | null {
  const surface = chartCanvas(points);
  if (!surface) return null;
  const { canvas, context } = surface;
  const colors = chartPalette();
  context.fillStyle = '#111827';
  context.font = 'bold 18px Segoe UI, sans-serif';
  context.fillText('Monthly trend', 16, 28);
  context.font = '13px Segoe UI, sans-serif';
  context.fillStyle = '#6b7280';
  context.fillText('The same allocated and not-allocated counts across the selected months.', 16, 50);
  drawLegend(context, colors, 78);

  const plot = { left: 48, right: canvas.width - 24, top: 108, bottom: canvas.height - 46 };
  const top = axisTop(Math.max(...points.map((point) => Math.max(point.allocated, point.notAllocated))));
  context.strokeStyle = '#e5e7eb';
  context.fillStyle = '#6b7280';
  context.font = '12px Segoe UI, sans-serif';
  context.textAlign = 'right';
  for (let tick = 0; tick <= 4; tick += 1) {
    const value = Math.round((top * tick) / 4);
    const y = plot.bottom - ((plot.bottom - plot.top) * value) / top;
    context.beginPath();
    context.moveTo(plot.left, y);
    context.lineTo(plot.right, y);
    context.stroke();
    context.fillText(String(value), plot.left - 8, y + 4);
  }

  const xAt = (index: number) =>
    points.length === 1
      ? (plot.left + plot.right) / 2
      : plot.left + ((plot.right - plot.left) * index) / (points.length - 1);
  const yAt = (value: number) => plot.bottom - ((plot.bottom - plot.top) * value) / top;
  const series = [
    { color: colors.allocated, value: (point: AllocationChartPoint) => point.allocated, labelDy: -10 },
    { color: colors.notAllocated, value: (point: AllocationChartPoint) => point.notAllocated, labelDy: 16 },
  ];
  for (const line of series) {
    context.beginPath();
    context.strokeStyle = line.color;
    context.lineWidth = 2;
    points.forEach((point, index) => {
      const x = xAt(index);
      const y = yAt(line.value(point));
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();
    context.fillStyle = line.color;
    context.font = 'bold 12px Segoe UI, sans-serif';
    context.textAlign = 'center';
    points.forEach((point, index) => {
      const x = xAt(index);
      const y = yAt(line.value(point));
      context.beginPath();
      context.arc(x, y, 4.5, 0, Math.PI * 2);
      context.fill();
      context.fillText(String(line.value(point)), x, y + line.labelDy);
    });
  }
  context.fillStyle = '#374151';
  context.font = '12px Segoe UI, sans-serif';
  points.forEach((point, index) => {
    context.fillText(point.label, xAt(index), plot.bottom + 22);
  });
  context.textAlign = 'left';
  context.lineWidth = 1;
  return canvas.toDataURL('image/png').split(',')[1] ?? null;
}

function fillArgb(hex: string): ExcelJS.Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${hex.replace('#', '')}` } };
}

function workTaskLabel(allocation: Allocation): string {
  const rdKey = allocation.rdIssueTaskKey?.trim();
  const rdDesc = allocation.rdIssueTaskDescription?.trim();
  if (rdKey || rdDesc) return rdKey && rdDesc ? `${rdKey} — ${rdDesc}` : rdKey || rdDesc || '';

  const taskKey = allocation.projectTaskKey?.trim();
  const taskDesc = allocation.projectTaskDescription?.trim();
  if (taskKey || taskDesc) {
    return taskKey && taskDesc ? `${taskKey} — ${taskDesc}` : taskKey || taskDesc || '';
  }

  const nonProject = allocation.nonProjectTaskDescription?.trim();
  if (nonProject) return nonProject;

  const key = allocation.issueDisplayKey?.trim();
  const title = allocation.issueTitle?.trim();
  if (key && title && !title.includes(key)) return `${key} — ${title}`;
  return title || key || '';
}

function assignmentRows(people: TimelineExportPerson[]): {
  projectName: string;
  workTask: string;
  engineerName: string;
  percentage: number;
}[] {
  const seen = new Set<string>();
  const rows: { projectName: string; workTask: string; engineerName: string; percentage: number }[] = [];
  for (const person of people) {
    for (const allocation of person.allocations) {
      if (seen.has(allocation.id)) continue;
      seen.add(allocation.id);
      rows.push({
        projectName: allocation.projectName?.trim() || '—',
        workTask: workTaskLabel(allocation) || '—',
        engineerName: person.name,
        percentage: allocation.percentage,
      });
    }
  }
  rows.sort(
    (a, b) =>
      a.projectName.localeCompare(b.projectName, undefined, { sensitivity: 'base' }) ||
      a.workTask.localeCompare(b.workTask, undefined, { sensitivity: 'base' }) ||
      a.engineerName.localeCompare(b.engineerName, undefined, { sensitivity: 'base' }),
  );
  return rows;
}

function writeAssignmentGrid(sheet: ExcelJS.Worksheet, startRow: number, people: TimelineExportPerson[]): number {
  const rows = assignmentRows(people);
  if (rows.length === 0) return startRow;
  const title = sheet.getCell(startRow, 1);
  title.value = 'Allocations';
  title.font = { bold: true, size: 14 };

  const headers = ['Project Name', 'Work task', 'Engineer Name', 'Allocated %'];
  const widths = [36, 48, 28, 14];
  const headerRow = startRow + 1;
  headers.forEach((label, index) => {
    const cell = sheet.getCell(headerRow, index + 1);
    cell.value = label;
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${HEADER_FILL}` } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    applyBorder(cell);
    const column = sheet.getColumn(index + 1);
    column.width = Math.max(column.width ?? 0, widths[index]);
  });

  const firstDataRow = headerRow + 1;
  rows.forEach((row, index) => {
    const excelRow = firstDataRow + index;
    const sameProject =
      index > 0 && row.projectName.trim().toLowerCase() === rows[index - 1].projectName.trim().toLowerCase();
    const values: (string | number | null)[] = [
      sameProject ? null : row.projectName,
      row.workTask,
      row.engineerName,
      row.percentage,
    ];
    values.forEach((value, columnIndex) => {
      const cell = sheet.getCell(excelRow, columnIndex + 1);
      cell.value = value;
      if (columnIndex === 3 && typeof value === 'number') {
        cell.numFmt = '0"%"';
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else if (columnIndex === 0) {
        cell.alignment = { vertical: 'top', wrapText: true };
        if (!sameProject) cell.font = { bold: true };
      } else {
        cell.alignment = { vertical: 'middle', wrapText: columnIndex === 1 };
      }
      applyBorder(cell);
    });
  });

  let groupStart = 0;
  for (let index = 1; index <= rows.length; index += 1) {
    const sameProject =
      index < rows.length &&
      rows[index].projectName.trim().toLowerCase() === rows[groupStart].projectName.trim().toLowerCase();
    if (sameProject) continue;
    const span = index - groupStart;
    if (span > 1) {
      const start = firstDataRow + groupStart;
      sheet.mergeCells(start, 1, start + span - 1, 1);
      for (let offset = 0; offset < span; offset += 1) {
        const cell = sheet.getCell(start + offset, 1);
        applyBorder(cell);
        if (offset === 0) {
          cell.alignment = { vertical: 'top', wrapText: true };
          cell.font = { bold: true };
        }
      }
    }
    groupStart = index;
  }
  return firstDataRow + rows.length;
}

function writeTimeline(
  sheet: ExcelJS.Worksheet,
  startRow: number,
  startColumn: number,
  rangeFrom: string,
  rangeTo: string,
  people: TimelineExportPerson[],
): number {
  const days = daysBetween(rangeFrom, rangeTo);
  if (days.length === 0 || people.length === 0) return startRow;
  const monthGroups = groupDaysByMonth(days);
  const today = todayLocalIso();
  const nameCol = startColumn;
  const firstDayCol = startColumn + 1;
  const monthRow = startRow + 1;
  const dayRow = startRow + 2;

  const title = sheet.getCell(startRow, nameCol);
  title.value = 'Timeline';
  title.font = { bold: true, size: 14 };

  sheet.mergeCells(monthRow, nameCol, dayRow, nameCol);
  const engineerHeader = sheet.getCell(monthRow, nameCol);
  engineerHeader.value = 'Engineer';
  engineerHeader.font = { bold: true };
  engineerHeader.alignment = { vertical: 'middle' };
  applyBorder(engineerHeader);
  applyBorder(sheet.getCell(dayRow, nameCol));
  const nameColumn = sheet.getColumn(nameCol);
  nameColumn.width = Math.max(nameColumn.width ?? 0, 28);

  for (const group of monthGroups) {
    const startCol = firstDayCol + group.start;
    const endCol = startCol + group.span - 1;
    if (group.span > 1) sheet.mergeCells(monthRow, startCol, monthRow, endCol);
    const cell = sheet.getCell(monthRow, startCol);
    cell.value = group.label;
    cell.font = { bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    applyBorder(cell);
  }

  days.forEach((day, index) => {
    const column = firstDayCol + index;
    const cell = sheet.getCell(dayRow, column);
    cell.value = day.dayOfMonth;
    cell.font = { size: 8 };
    cell.alignment = { horizontal: 'center' };
    if (day.key === today) cell.fill = fillArgb('#BFDBFE');
    else if (day.isWeekend) cell.fill = fillArgb('#F3F4F6');
    applyBorder(cell);
    const dayColumn = sheet.getColumn(column);
    if ((dayColumn.width ?? 0) < 3.2) dayColumn.width = 3.2;
  });

  const getSpan = (allocation: Allocation) =>
    barSpanInRange(allocation, days.length, (date) => dayIndex(date, days), rangeFrom, rangeTo);

  const paintBar = (excelRow: number, lane: AllocationLaneSpan, leave: boolean) => {
    const startCol = firstDayCol + lane.start;
    const endCol = startCol + lane.span - 1;
    if (lane.span > 1) sheet.mergeCells(excelRow, startCol, excelRow, endCol);
    const cell = sheet.getCell(excelRow, startCol);
    cell.value = leave
      ? `Leave · ${lane.allocation.projectName} · ${lane.allocation.fromDate} → ${lane.allocation.toDate ?? rangeTo}`
      : timelineBarLabel(lane.allocation, true);
    cell.font = { size: 9, color: { argb: 'FF111827' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', shrinkToFit: true };
    cell.fill = fillArgb(leave ? '#FDBA74' : '#D9E2EC');
    applyBorder(cell);
  };

  let rowCursor = dayRow + 1;
  for (const person of people) {
    const packed = packAllocationLanes(person.allocations, getSpan);
    const leaveItems: Allocation[] = person.leaves.map((leave, index) => ({
      id: `leave-${person.employeeId}-${index}`,
      employeeId: person.employeeId,
      employeeName: person.name,
      projectName: leave.label,
      percentage: 0,
      fromDate: leave.fromDate,
      toDate: leave.toDate,
      billable: false,
    }));
    const leavePacked = packAllocationLanes(leaveItems, getSpan);
    const allocationLanes = person.allocations.length > 0 ? packed.laneCount : 0;
    const leaveLanes = leavePacked.lanes.length > 0 ? leavePacked.laneCount : 0;
    const laneCount = Math.max(allocationLanes + leaveLanes, 1);

    for (let lane = 0; lane < laneCount; lane += 1) {
      const excelRow = rowCursor + lane;
      const nameCell = sheet.getCell(excelRow, nameCol);
      if (lane === 0) {
        nameCell.value = person.name;
        nameCell.font = { bold: true };
        nameCell.alignment = { vertical: 'middle', wrapText: true };
      }
      applyBorder(nameCell);
      sheet.getRow(excelRow).height = 18;
      days.forEach((day, index) => {
        if (!day.isWeekend) return;
        const cell = sheet.getCell(excelRow, firstDayCol + index);
        cell.fill = fillArgb('#F3F4F6');
      });
    }
    if (laneCount > 1) sheet.mergeCells(rowCursor, nameCol, rowCursor + laneCount - 1, nameCol);
    if (person.allocations.length > 0) {
      for (const lane of packed.lanes) paintBar(rowCursor + lane.lane, lane, false);
    }
    for (const lane of leavePacked.lanes) {
      paintBar(rowCursor + allocationLanes + lane.lane, lane, true);
    }
    rowCursor += laneCount;
  }
  return rowCursor;
}

function writeFunctionalUnitCountGrid(sheet: ExcelJS.Worksheet, grid: FunctionalUnitCountGrid): number {
  const title = sheet.getCell(1, 1);
  title.value = 'By functional unit';
  title.font = { bold: true, size: 14 };

  const monthRow = 2;
  const subRow = 3;
  const nameHeader = sheet.getCell(monthRow, 1);
  nameHeader.value = 'Functional unit';
  nameHeader.font = { bold: true };
  nameHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${HEADER_FILL}` } };
  nameHeader.alignment = { vertical: 'middle' };
  applyBorder(nameHeader);
  sheet.mergeCells(monthRow, 1, subRow, 1);
  applyBorder(sheet.getCell(subRow, 1));
  sheet.getColumn(1).width = Math.max(sheet.getColumn(1).width ?? 0, 32);

  grid.months.forEach((month, index) => {
    const startCol = 2 + index * 2;
    sheet.mergeCells(monthRow, startCol, monthRow, startCol + 1);
    const monthCell = sheet.getCell(monthRow, startCol);
    monthCell.value = month.label.toUpperCase();
    monthCell.font = { bold: true };
    monthCell.alignment = { horizontal: 'center', vertical: 'middle' };
    monthCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${HEADER_FILL}` } };
    applyBorder(monthCell);
    applyBorder(sheet.getCell(monthRow, startCol + 1));
    for (const [offset, label] of [
      [0, 'Allocated'],
      [1, 'Not allocated'],
    ] as const) {
      const cell = sheet.getCell(subRow, startCol + offset);
      cell.value = label;
      cell.font = { bold: true };
      cell.alignment = { horizontal: 'center' };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${HEADER_FILL}` } };
      applyBorder(cell);
      sheet.getColumn(startCol + offset).width = Math.max(sheet.getColumn(startCol + offset).width ?? 0, 14);
    }
  });

  grid.rows.forEach((unit, rowIndex) => {
    const excelRow = sheet.getRow(subRow + 1 + rowIndex);
    const nameCell = excelRow.getCell(1);
    nameCell.value = unit.name;
    nameCell.alignment = { vertical: 'middle' };
    applyBorder(nameCell);
    unit.allocated.forEach((allocated, index) => {
      const allocatedCell = excelRow.getCell(2 + index * 2);
      const notAllocatedCell = excelRow.getCell(3 + index * 2);
      allocatedCell.value = allocated;
      notAllocatedCell.value = unit.notAllocated[index] ?? 0;
      allocatedCell.alignment = { horizontal: 'right' };
      notAllocatedCell.alignment = { horizontal: 'right' };
      applyBorder(allocatedCell);
      applyBorder(notAllocatedCell);
    });
  });

  const totalRowIndex = subRow + 1 + grid.rows.length;
  const totalName = sheet.getCell(totalRowIndex, 1);
  totalName.value = 'Total';
  totalName.font = { bold: true };
  applyBorder(totalName);
  grid.months.forEach((_, index) => {
    const allocated = grid.rows.reduce((sum, unit) => sum + (unit.allocated[index] ?? 0), 0);
    const notAllocated = grid.rows.reduce((sum, unit) => sum + (unit.notAllocated[index] ?? 0), 0);
    const allocatedCell = sheet.getCell(totalRowIndex, 2 + index * 2);
    const notAllocatedCell = sheet.getCell(totalRowIndex, 3 + index * 2);
    allocatedCell.value = allocated;
    notAllocatedCell.value = notAllocated;
    allocatedCell.font = { bold: true };
    notAllocatedCell.font = { bold: true };
    allocatedCell.alignment = { horizontal: 'right' };
    notAllocatedCell.alignment = { horizontal: 'right' };
    applyBorder(allocatedCell);
    applyBorder(notAllocatedCell);
  });

  return totalRowIndex + 2;
}

function countsForUnit(grid: FunctionalUnitCountGrid | undefined, unitName: string): FunctionalUnitCountGrid | undefined {
  if (!grid || grid.months.length === 0) return undefined;
  const key = unitName.trim().toLowerCase();
  const rows = grid.rows.filter((row) => row.name.trim().toLowerCase() === key);
  if (rows.length === 0) return undefined;
  return { months: grid.months, rows };
}

function writeGridSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: AllocationGridExcelColumn[],
  rows: AllocationGridExcelRow[],
  charts?: AllocationChartPoint[],
  timeline?: { from: string; to: string; people: TimelineExportPerson[] },
  headerRowIndex = 1,
  existingSheet?: ExcelJS.Worksheet,
) {
  const sheet = existingSheet ?? workbook.addWorksheet(name);
  const headerRow = sheet.getRow(headerRowIndex);
  headerRow.height = 22;
  columns.forEach((column, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = column.label;
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${HEADER_FILL}` } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    applyBorder(cell);
    sheet.getColumn(index + 1).width =
      column.id === 'functionalUnit'
        ? 36
        : column.id === 'manager'
          ? 22
          : column.id === 'engineer' || column.id === 'designation'
            ? 28
            : column.percent
              ? 14
              : 18;
  });

  const functionalUnitColumn = columns.findIndex((column) => column.id === 'functionalUnit') + 1;
  const managerColumn = columns.findIndex((column) => column.id === 'manager') + 1;

  rows.forEach((row, rowIndex) => {
    const excelRow = sheet.getRow(headerRowIndex + 1 + rowIndex);
    columns.forEach((column, columnIndex) => {
      const cell = excelRow.getCell(columnIndex + 1);
      const value = row.values[columnIndex];
      const coveredByMerge =
        (column.id === 'functionalUnit' && row.functionalUnitSpan === 0) ||
        (column.id === 'manager' && row.managerSpan === 0);
      cell.value = coveredByMerge ? null : (value ?? '');
      if (column.percent && typeof value === 'number') {
        cell.numFmt = '0"%"';
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        const note = row.notes?.[columnIndex]?.trim();
        if (note) cell.note = note;
      } else if (column.id === 'index') {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (column.id === 'functionalUnit' || column.id === 'manager') {
        cell.alignment = { vertical: 'top', wrapText: true };
        if (!coveredByMerge) cell.font = { bold: true };
      } else {
        cell.alignment = { vertical: 'middle', wrapText: true };
      }
      applyBorder(cell);
    });
  });

  const mergeColumn = (columnIndex: number, spanAt: (row: AllocationGridExcelRow) => number) => {
    if (columnIndex <= 0) return;
    rows.forEach((row, rowIndex) => {
      const span = spanAt(row);
      if (span <= 1) return;
      const start = headerRowIndex + 1 + rowIndex;
      sheet.mergeCells(start, columnIndex, start + span - 1, columnIndex);
      for (let offset = 0; offset < span; offset += 1) {
        const cell = sheet.getCell(start + offset, columnIndex);
        applyBorder(cell);
        if (offset === 0) {
          cell.alignment = { vertical: 'top', wrapText: true };
          cell.font = { bold: true };
        }
      }
    });
  };
  mergeColumn(functionalUnitColumn, (row) => row.functionalUnitSpan);
  mergeColumn(managerColumn, (row) => row.managerSpan);
  sheet.views = [{ state: 'frozen', ySplit: headerRowIndex > 1 ? 3 : 1, xSplit: 0 }];

  let contentEnd = headerRowIndex + rows.length;
  if (charts && charts.length > 0) {
    const bar = drawBarChart(charts);
    const line = drawLineChart(charts);
    const width = Math.max(720, charts.length * 64);
    const anchor = headerRowIndex + rows.length + 1;
    if (bar) {
      const imageId = workbook.addImage({ base64: bar, extension: 'png' });
      sheet.addImage(imageId, { tl: { col: 0, row: anchor }, ext: { width, height: 280 } });
    }
    if (line) {
      const imageId = workbook.addImage({ base64: line, extension: 'png' });
      sheet.addImage(imageId, { tl: { col: 0, row: anchor + 16 }, ext: { width, height: 280 } });
    }
    contentEnd = Math.max(contentEnd, anchor + 32);
  }

  if (timeline && timeline.people.length > 0) {
    const blockStart = Math.max(contentEnd + 2, headerRowIndex + rows.length + (charts && charts.length > 0 ? 36 : 3));
    const afterAllocations = writeAssignmentGrid(sheet, blockStart, timeline.people);
    fitColumnsToText(sheet);
    const timelineStart = afterAllocations + (afterAllocations > blockStart ? 2 : 0);
    writeTimeline(sheet, timelineStart, 1, timeline.from, timeline.to, timeline.people);
  } else {
    fitColumnsToText(sheet);
  }
}

function unitSheets(rows: AllocationGridExcelRow[]): AllocationGridExcelRow[][] {
  const groups: AllocationGridExcelRow[][] = [];
  let index = 0;
  while (index < rows.length) {
    const span = Math.max(rows[index].functionalUnitSpan, 1);
    groups.push(rows.slice(index, index + span));
    index += span;
  }
  return groups;
}

export async function downloadAllocationGridExcel(options: {
  monthly: boolean;
  columns: AllocationGridExcelColumn[];
  rows: AllocationGridExcelRow[];
  chartsByUnit?: Map<string, AllocationChartPoint[]>;
  timelineByUnit?: Map<string, TimelineExportPerson[]>;
  rangeFrom?: string;
  rangeTo?: string;
  functionalUnitCounts?: FunctionalUnitCountGrid;
}): Promise<void> {
  const { monthly, columns, rows, chartsByUnit, timelineByUnit, rangeFrom, rangeTo, functionalUnitCounts } = options;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DFN-PlanX';
  const usedNames = new Set<string>();
  const summaryName = sheetTabName(monthly ? 'Summary' : 'Utilization', usedNames);
  const summarySheet = workbook.addWorksheet(summaryName);
  const summaryHeaderRow =
    functionalUnitCounts && functionalUnitCounts.months.length > 0
      ? writeFunctionalUnitCountGrid(summarySheet, functionalUnitCounts)
      : 1;
  writeGridSheet(
    workbook,
    summaryName,
    columns,
    rows,
    undefined,
    undefined,
    summaryHeaderRow,
    summarySheet,
  );

  const indexColumn = columns.findIndex((column) => column.id === 'index');
  for (const group of unitSheets(rows)) {
    const sheetRows = group.map((row, rowIndex) => {
      const values = [...row.values];
      if (indexColumn >= 0) values[indexColumn] = rowIndex + 1;
      return {
        ...row,
        values,
        functionalUnitSpan: rowIndex === 0 ? group.length : 0,
      };
    });
    const chartKey = (group[0]?.functionalUnitName || '').trim().toLowerCase();
    const people = timelineByUnit?.get(chartKey) ?? [];
    const sheetName = sheetTabName(group[0]?.functionalUnitName || 'Unit', usedNames);
    const unitSheet = workbook.addWorksheet(sheetName);
    const unitCounts = countsForUnit(functionalUnitCounts, group[0]?.functionalUnitName || '');
    const unitHeaderRow = unitCounts ? writeFunctionalUnitCountGrid(unitSheet, unitCounts) : 1;
    writeGridSheet(
      workbook,
      sheetName,
      columns,
      sheetRows,
      chartsByUnit?.get(chartKey),
      rangeFrom && rangeTo ? { from: rangeFrom, to: rangeTo, people } : undefined,
      unitHeaderRow,
      unitSheet,
    );
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const duration = rangeFrom && rangeTo ? `${rangeFrom} to ${rangeTo}` : 'all';
  link.download = `Resource Allocation-${duration}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
