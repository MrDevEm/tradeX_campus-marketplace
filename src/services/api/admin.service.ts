import { isApiConfigured } from '../../config/env.ts';
import type {
  AdminStudent,
  AdminSummary,
  AuditLogEntry,
  ModerationReport,
  UserStatus,
  VerificationQueueItem,
} from '../../types/marketplace.ts';
import { apiRequest } from './client.ts';
import { API_ENDPOINTS } from './endpoints.ts';

const INITIAL_VERIFICATIONS: VerificationQueueItem[] = [];
const INITIAL_STUDENTS: AdminStudent[] = [];
const INITIAL_REPORTS: ModerationReport[] = [];
const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [];

let localVerifications = [...INITIAL_VERIFICATIONS];
let localStudents = [...INITIAL_STUDENTS];
let localReports = [...INITIAL_REPORTS];
let localAuditLogs = [...INITIAL_AUDIT_LOGS];

function getFormattedNow(): string {
  const d = new Date();
  return (
    String(d.getHours()).padStart(2, '0') +
    ':' +
    String(d.getMinutes()).padStart(2, '0')
  );
}

export const adminService = {
  async fetchSummary(): Promise<AdminSummary> {
    if (!isApiConfigured()) {
      const pendingVerifs = localVerifications.filter(
        (v) => v.status === 'PENDING_APPROVAL'
      ).length;
      const openReps = localReports.filter((r) => r.status === 'OPEN').length;
      const verified = localStudents.filter(
        (s) => s.status === 'APPROVED'
      ).length;
      return {
        pendingVerificationsCount: pendingVerifs,
        openReportsCount: openReps,
        verifiedStudentsCount: verified,
        totalListingsCount: 18,
      };
    }
    return apiRequest<AdminSummary>(API_ENDPOINTS.admin.summary);
  },

  async fetchVerifications(): Promise<VerificationQueueItem[]> {
    if (!isApiConfigured()) {
      return [...localVerifications];
    }
    return apiRequest<VerificationQueueItem[]>(
      API_ENDPOINTS.admin.verifications
    );
  },

  async approveVerification(id: string): Promise<boolean> {
    if (!isApiConfigured()) {
      const item = localVerifications.find((v) => v.id === id);
      if (!item) return false;
      item.status = 'APPROVED';

      const student = localStudents.find((s) => s.id === item.userId);
      if (student) student.status = 'APPROVED';

      localAuditLogs.unshift({
        id: 'aud-' + Date.now(),
        timestamp: 'Today, ' + getFormattedNow(),
        actorName: 'Campus Admin (You)',
        action: 'VERIFICATION_APPROVED',
        targetType: 'STUDENT',
        targetName: `${item.studentName} (${item.studentId})`,
        notes: 'Official student ID verified by campus reviewer.',
      });
      return true;
    }

    await apiRequest<void>(API_ENDPOINTS.admin.approveVerification(id), {
      method: 'POST',
    });
    return true;
  },

  async rejectVerification(id: string, reason: string): Promise<boolean> {
    if (!isApiConfigured()) {
      const item = localVerifications.find((v) => v.id === id);
      if (!item) return false;
      item.status = 'REJECTED';
      item.rejectionReason = reason;

      const student = localStudents.find((s) => s.id === item.userId);
      if (student) {
        student.status = 'REJECTED';
      }

      localAuditLogs.unshift({
        id: 'aud-' + Date.now(),
        timestamp: 'Today, ' + getFormattedNow(),
        actorName: 'Campus Admin (You)',
        action: 'VERIFICATION_REJECTED',
        targetType: 'STUDENT',
        targetName: `${item.studentName} (${item.studentId})`,
        notes: `Reason: ${reason}`,
      });
      return true;
    }

    await apiRequest<void>(API_ENDPOINTS.admin.rejectVerification(id), {
      method: 'POST',
      body: { reason },
    });
    return true;
  },

  async fetchStudents(): Promise<AdminStudent[]> {
    if (!isApiConfigured()) {
      return [...localStudents];
    }
    const raw = await apiRequest<
      Array<
        AdminStudent & {
          createdAt?: string;
          studentProfile?: { studentId?: string; department?: string; academicYear?: string } | null;
        }
      >
    >(API_ENDPOINTS.admin.students);
    return (raw || []).map((s) => ({
      ...s,
      studentId: s.studentId || s.studentProfile?.studentId || 'Google Auth',
      department: s.department || s.studentProfile?.department || 'General Studies',
      academicYear: s.academicYear || s.studentProfile?.academicYear || 'Student',
      joinedAt:
        s.joinedAt ||
        (s.createdAt
          ? new Date(s.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
          : '—'),
    }));
  },

  async updateStudentStatus(
    id: string,
    status: UserStatus,
    reason = 'Administrative moderation action'
  ): Promise<boolean> {
    if (!isApiConfigured()) {
      const student = localStudents.find((s) => s.id === id);
      if (!student) return false;
      const prevStatus = student.status;
      student.status = status;

      localAuditLogs.unshift({
        id: 'aud-' + Date.now(),
        timestamp: 'Today, ' + getFormattedNow(),
        actorName: 'Campus Admin (You)',
        action: status === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_STATUS_UPDATED',
        targetType: 'STUDENT',
        targetName: `${student.fullName} (${student.studentId})`,
        notes: `${prevStatus} → ${status}. Reason: ${reason}`,
      });
      return true;
    }

    await apiRequest<void>(API_ENDPOINTS.admin.updateStudentStatus(id), {
      method: 'PATCH',
      body: { status, reason },
    });
    return true;
  },

  async deleteStudent(id: string): Promise<boolean> {
    if (!isApiConfigured()) {
      const idx = localStudents.findIndex((s) => s.id === id);
      if (idx === -1) return false;
      const student = localStudents[idx];
      localStudents.splice(idx, 1);
      localAuditLogs.unshift({
        id: 'aud-' + Date.now(),
        timestamp: 'Today, ' + getFormattedNow(),
        actorName: 'Campus Admin (You)',
        action: 'USER_DELETED',
        targetType: 'STUDENT',
        targetName: `${student.fullName} (${student.studentId})`,
        notes: 'Student account permanently deleted by campus admin.',
      });
      return true;
    }
    await apiRequest<void>(API_ENDPOINTS.admin.deleteStudent(id), { method: 'DELETE' });
    return true;
  },

  async fetchReports(): Promise<ModerationReport[]> {
    if (!isApiConfigured()) {
      return [...localReports];
    }
    return apiRequest<ModerationReport[]>(API_ENDPOINTS.admin.reports);
  },

  async resolveReport(
    id: string,
    action: 'REMOVE_LISTING' | 'WARN_USER' | 'SUSPEND_USER' | 'DISMISS',
    notes: string
  ): Promise<boolean | ModerationReport> {
    if (!isApiConfigured()) {
      const rep = localReports.find((r) => r.id === id);
      if (!rep) return false;
      rep.status = action === 'DISMISS' ? 'DISMISSED' : 'RESOLVED';
      rep.resolutionNote = `${action}: ${notes}`;

      localAuditLogs.unshift({
        id: 'aud-' + Date.now(),
        timestamp: 'Today, ' + getFormattedNow(),
        actorName: 'Campus Admin (You)',
        action: 'REPORT_' + action,
        targetType: rep.targetType,
        targetName: rep.targetTitle,
        notes: `Report resolved by reviewer. Details: ${notes}`,
      });
      return true;
    }

    return apiRequest<ModerationReport>(API_ENDPOINTS.admin.resolveReport(id), {
      method: 'POST',
      body: { action, notes },
    });
  },

  async fetchAuditLogs(): Promise<AuditLogEntry[]> {
    if (!isApiConfigured()) {
      return [...localAuditLogs];
    }
    return apiRequest<AuditLogEntry[]>(API_ENDPOINTS.admin.auditLogs);
  },

  async fetchAdmins(): Promise<Array<{ id: string; email: string; fullName: string; role: string; status: string; createdAt: string }>> {
    if (!isApiConfigured()) {
      const stored = localStorage.getItem('tradex_platform_admins');
      if (stored) {
        try {
          return JSON.parse(stored);
        } catch {
          // fallback
        }
      }
      return [
        {
          id: 'admin-seed-1',
          fullName: 'Campus Admin',
          email: 'admin@mu.edu.et',
          role: 'SUPERADMIN',
          status: 'APPROVED',
          createdAt: new Date().toISOString(),
        },
      ];
    }
    return apiRequest(API_ENDPOINTS.admin.settingsAdmins);
  },

  async createAdmin(payload: { fullName: string; email: string; role: string; password: string }): Promise<any> {
    if (!isApiConfigured()) {
      const current = await this.fetchAdmins();
      const newAdmin = {
        id: 'admin-' + Date.now(),
        fullName: payload.fullName,
        email: payload.email,
        role: payload.role,
        status: 'APPROVED',
        createdAt: new Date().toISOString(),
      };
      current.unshift(newAdmin);
      localStorage.setItem('tradex_platform_admins', JSON.stringify(current));

      localAuditLogs.unshift({
        id: 'aud-' + Date.now(),
        timestamp: 'Today, ' + getFormattedNow(),
        actorName: 'Campus Admin (You)',
        action: 'ADMIN_PROVISIONED',
        targetType: 'USER',
        targetName: payload.email,
        notes: `Created staff admin account for ${payload.fullName} (${payload.role}).`,
      });
      return newAdmin;
    }
    return apiRequest(API_ENDPOINTS.admin.settingsAdmins, {
      method: 'POST',
      body: payload,
    });
  },

  async updateCredentials(payload: { email?: string; currentPassword?: string; newPassword?: string }): Promise<any> {
    if (!isApiConfigured()) {
      localAuditLogs.unshift({
        id: 'aud-' + Date.now(),
        timestamp: 'Today, ' + getFormattedNow(),
        actorName: 'Campus Admin (You)',
        action: 'STAFF_CREDENTIALS_UPDATED',
        targetType: 'USER',
        targetName: payload.email || 'admin@mu.edu.et',
        notes: 'Updated staff administrator email or password security credentials.',
      });
      return { success: true };
    }
    return apiRequest(API_ENDPOINTS.admin.settingsCredentials, {
      method: 'PATCH',
      body: payload,
    });
  },

  async fetchBanner(): Promise<{
    badgeTag: string;
    badgeText: string;
    headline1: string;
    headline2: string;
    subline: string;
  } | null> {
    if (!isApiConfigured()) return null;
    return apiRequest(API_ENDPOINTS.banner);
  },

  async saveBanner(payload: {
    badgeTag: string;
    badgeText: string;
    headline1: string;
    headline2: string;
    subline: string;
  }): Promise<{
    badgeTag: string;
    badgeText: string;
    headline1: string;
    headline2: string;
    subline: string;
  } | null> {
    if (!isApiConfigured()) return payload;
    return apiRequest(API_ENDPOINTS.admin.banner, {
      method: 'PUT',
      body: payload,
    });
  },
};
