import api from './axios';

export interface TeamManagement {
  id: string;
  roleTitle: string;
  firstName: string;
  lastName: string;
  fullName: string;
  supervisorName?: string;
  supervisorId?: string;
  supervisorFullName?: string;
  /** Relative API path when set, e.g. /team-roster/management/{id}/photo */
  profilePictureUrl?: string | null;
  status: string;
  employmentType?: string | null;
  departmentId?: string | null;
  departmentName?: string | null;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
  createdByName?: string;
  updatedByName?: string;
}

export interface TeamRosterMember {
  id: string;
  fullName: string;
  designationId?: string;
  designationCode?: string;
  designation?: string;
  streamId?: string;
  teamName?: string;
  engineeringManagerManagementId?: string;
  engineeringManagerName?: string;
  managementId?: string;
  managementRoleTitle?: string;
  workTypeId?: string;
  workType?: string;
  pmRankId?: string;
  pmRank?: string;
  deploymentEngineerRankId?: string;
  deploymentEngineerRank?: string;
  projectCategoryId?: string;
  projectCategory?: string;
  departmentId?: string;
  departmentName?: string;
  countryId?: string;
  country?: string;
  product?: string;
  email?: string;
  phone?: string;
  /** Relative API path when set, e.g. /team-roster/members/{id}/photo */
  profilePictureUrl?: string | null;
  status: string;
  employmentType?: string | null;
  skillIds?: string[];
  skillNames?: string[];
  totalYearsOfExperience?: number | null;
  experienceInDfn?: number | null;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
  createdByName?: string;
  updatedByName?: string;
}

export interface ManagementUserProvisioned {
  managementId: string;
  fullName: string;
  email: string;
  roleCode: string;
  initialPassword: string;
}

export interface TeamImportSkippedRow {
  rowNumber: number;
  name: string;
  reason: string;
}

export interface TeamImportResult {
  batchId: string;
  fileName: string;
  managementImported: number;
  membersImported: number;
  usersCreated?: number;
  provisionedUsers?: ManagementUserProvisioned[];
  notUpdated?: TeamImportSkippedRow[];
  importedByName?: string;
  importedAt?: string;
}

export interface TeamManagementPayload {
  roleTitle: string;
  firstName: string;
  lastName: string;
  supervisorName?: string;
  supervisorId?: string;
  status?: string;
  employmentType?: string;
  departmentId?: string;
}

export interface TeamRosterMemberPayload {
  fullName: string;
  designationId?: string;
  streamId?: string;
  engineeringManagerManagementId?: string;
  workTypeId?: string;
  countryId?: string;
  pmRankId?: string;
  deploymentEngineerRankId?: string;
  projectCategoryId?: string;
  /** Legacy text fallbacks when IDs are unavailable. */
  designationCode?: string;
  designation?: string;
  teamName?: string;
  engineeringManagerName?: string;
  workType?: string;
  country?: string;
  product?: string;
  email?: string;
  phone?: string;
  status?: string;
  employmentType?: string;
  skillIds?: string[];
  totalYearsOfExperience?: number | null;
  experienceInDfn?: number | null;
  /** Inclusive start date of this engineering-manager assignment (YYYY-MM-DD). */
  managerAssignmentFromDate?: string;
}

export interface ManagerAssignment {
  id: string;
  employeeId: string;
  employeeName: string;
  designationCode?: string | null;
  designation?: string | null;
  status?: string | null;
  engineeringManagerManagementId?: string | null;
  engineeringManagerName?: string | null;
  vpName?: string | null;
  fromDate: string;
  toDate?: string | null;
  source?: string | null;
}

export interface ManagerAssignmentQuery {
  asOf?: string;
  employeeId?: string;
  engineeringManagerManagementId?: string;
  search?: string;
  includeInactive?: boolean;
}

export async function fetchTeamManagement(
  search?: string,
  includeInactive = false,
): Promise<TeamManagement[]> {
  const { data } = await api.get<TeamManagement[]>('/team-roster/management', {
    params: {
      search: search || undefined,
      includeInactive: includeInactive || undefined,
    },
  });
  return data;
}

export async function createTeamManagement(payload: TeamManagementPayload): Promise<TeamManagement> {
  const { data } = await api.post<TeamManagement>('/team-roster/management', payload);
  return data;
}

export async function updateTeamManagement(
  id: string,
  payload: TeamManagementPayload,
): Promise<TeamManagement> {
  const { data } = await api.put<TeamManagement>(`/team-roster/management/${id}`, payload);
  return data;
}

export async function deleteTeamManagement(id: string): Promise<void> {
  await api.delete(`/team-roster/management/${id}`);
}

export async function purgeInactiveTeamManagement(id: string): Promise<void> {
  await api.delete(`/team-roster/management/${id}/permanent`);
}

export async function uploadTeamManagementPhoto(
  id: string,
  file: File,
): Promise<TeamManagement> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<TeamManagement>(`/team-roster/management/${id}/photo`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function deleteTeamManagementPhoto(id: string): Promise<TeamManagement> {
  const { data } = await api.delete<TeamManagement>(`/team-roster/management/${id}/photo`);
  return data;
}

export async function fetchTeamRosterMembers(
  search?: string,
  includeInactive = false,
): Promise<TeamRosterMember[]> {
  const { data } = await api.get<TeamRosterMember[]>('/team-roster/members', {
    params: {
      search: search || undefined,
      includeInactive: includeInactive || undefined,
    },
  });
  return data;
}

export async function fetchEngineeringManagers(): Promise<string[]> {
  const { data } = await api.get<string[]>('/team-roster/members/engineering-managers');
  return data;
}

export async function fetchManagerAssignments(
  query: ManagerAssignmentQuery = {},
): Promise<ManagerAssignment[]> {
  const { data } = await api.get<ManagerAssignment[]>('/team-roster/manager-assignments', {
    params: {
      asOf: query.asOf || undefined,
      employeeId: query.employeeId || undefined,
      engineeringManagerManagementId: query.engineeringManagerManagementId || undefined,
      search: query.search || undefined,
      includeInactive: query.includeInactive || undefined,
    },
  });
  return data;
}

export async function fetchMemberManagerAssignments(employeeId: string): Promise<ManagerAssignment[]> {
  const { data } = await api.get<ManagerAssignment[]>(
    `/team-roster/members/${employeeId}/manager-assignments`,
  );
  return data;
}

export async function createTeamRosterMember(
  payload: TeamRosterMemberPayload,
): Promise<TeamRosterMember> {
  const { data } = await api.post<TeamRosterMember>('/team-roster/members', payload);
  return data;
}

export async function updateTeamRosterMember(
  id: string,
  payload: TeamRosterMemberPayload,
): Promise<TeamRosterMember> {
  const { data } = await api.put<TeamRosterMember>(`/team-roster/members/${id}`, payload);
  return data;
}

export async function deleteTeamRosterMember(id: string): Promise<void> {
  await api.delete(`/team-roster/members/${id}`);
}

export async function purgeInactiveTeamRosterMember(id: string): Promise<void> {
  await api.delete(`/team-roster/members/${id}/permanent`);
}

export async function uploadTeamRosterMemberPhoto(
  id: string,
  file: File,
): Promise<TeamRosterMember> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<TeamRosterMember>(`/team-roster/members/${id}/photo`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function deleteTeamRosterMemberPhoto(id: string): Promise<TeamRosterMember> {
  const { data } = await api.delete<TeamRosterMember>(`/team-roster/members/${id}/photo`);
  return data;
}

export async function importTeamManagement(file: File): Promise<TeamImportResult> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<TeamImportResult>('/team-roster/import/management', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function importTeamMembers(file: File): Promise<TeamImportResult> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<TeamImportResult>('/team-roster/import/members', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function updateTeamMembers(file: File): Promise<TeamImportResult> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<TeamImportResult>('/team-roster/import/members/update', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function fetchLatestTeamManagementImport(): Promise<TeamImportResult | null> {
  const { data } = await api.get<TeamImportResult | null>('/team-roster/import/management/latest');
  return data;
}

export async function fetchLatestTeamMembersImport(): Promise<TeamImportResult | null> {
  const { data } = await api.get<TeamImportResult | null>('/team-roster/import/members/latest');
  return data;
}

export interface RelinkSupervisorsResult {
  totalRecords: number;
  linkedCount: number;
  unresolvedCount: number;
}

export async function relinkManagementSupervisors(): Promise<RelinkSupervisorsResult> {
  const { data } = await api.post<RelinkSupervisorsResult>('/team-roster/management/relink-supervisors');
  return data;
}

export interface PromoteEmployeeToManagementPayload {
  roleTitle: string;
  roleCode?: string;
  supervisorId?: string;
  status?: string;
}

export async function promoteEmployeeToManagement(
  employeeId: string,
  payload: PromoteEmployeeToManagementPayload,
): Promise<TeamManagement> {
  const { data } = await api.post<TeamManagement>(
    `/team-roster/members/${employeeId}/promote-to-management`,
    payload,
  );
  return data;
}

export interface DemoteManagementToEmployeePayload {
  engineeringManagerManagementId?: string;
  setEmployeeRole?: boolean;
}

export async function demoteManagementToEmployee(
  managementId: string,
  payload: DemoteManagementToEmployeePayload = {},
): Promise<TeamRosterMember> {
  const { data } = await api.post<TeamRosterMember>(
    `/team-roster/management/${managementId}/demote-to-employee`,
    payload,
  );
  return data;
}
