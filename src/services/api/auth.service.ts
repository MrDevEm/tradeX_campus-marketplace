import { isApiConfigured } from '../../config/env.ts';
import type {
  AuthSession,
  AuthUser,
  GoogleConfigResponse,
  LoginPayload,
  RegisterPayload,
  UploadStudentIdPayload,
  VerificationStatus,
  VerifyEmailPayload,
} from '../../types/marketplace.ts';
import {
  apiRequest,
  getStoredAuthToken,
  getStoredAuthUser,
  getStoredRefreshToken,
  setStoredAuthToken,
  setStoredAuthUser,
  setStoredRefreshToken,
} from './client.ts';
import { API_ENDPOINTS } from './endpoints.ts';

type AuthListener = (user: AuthUser | null) => void;
const listeners = new Set<AuthListener>();

function hasExpiredAccessToken(token: string | null): boolean {
  if (!token) return true;
  try {
    const encodedPayload = token.split('.')[1] || '';
    const payload = JSON.parse(atob(encodedPayload.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - encodedPayload.length % 4) % 4))) as { exp?: number };
    return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now();
  } catch {
    return false;
  }
}

function notifyAuthListeners(user: AuthUser | null): void {
  listeners.forEach((listener) => {
    try {
      listener(user);
    } catch {
      // Ignore subscriber errors.
    }
  });
}

export const authService = {
  subscribe(listener: AuthListener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  getCurrentUser(): AuthUser | null {
    return getStoredAuthUser();
  },

  isAuthenticated(): boolean {
    return isApiConfigured()
      ? Boolean(getStoredAuthUser() && !hasExpiredAccessToken(getStoredAuthToken()))
      : Boolean(getStoredAuthToken() || getStoredAuthUser());
  },

  setCurrentUser(user: AuthUser | null): void {
    setStoredAuthUser(user);
    notifyAuthListeners(user);
  },

  async login(payload: LoginPayload): Promise<AuthSession | null> {
    if (!isApiConfigured()) {
      // Offline fallback: simulate verified student session for UI demo
      const fallbackUser: AuthUser = {
        id: 'u-demo-1',
        fullName: 'Dawit M.',
        email: payload.email || 'dawit.m@university.edu',
        studentId: 'UGR/1402/14',
        department: 'Software Engineering',
        academicYear: '4th Year',
        verified: true,
        status: 'APPROVED',
        role: 'STUDENT',
        idDocumentUploaded: true,
      };
      const session: AuthSession = {
        token: 'mock-jwt-token-dawit',
        user: fallbackUser,
      };
      setStoredAuthToken(session.token);
      setStoredAuthUser(session.user);
      notifyAuthListeners(session.user);
      return session;
    }

    const session = await apiRequest<AuthSession>(API_ENDPOINTS.auth.login, {
      method: 'POST',
      body: payload,
    });
    if (session?.token || session?.accessToken) {
      setStoredAuthToken(session.token || session.accessToken || null);
    }
    if (session?.refreshToken) {
      setStoredRefreshToken(session.refreshToken);
    }
    if (session?.user) {
      setStoredAuthUser(session.user);
      notifyAuthListeners(session.user);
    }
    return session;
  },

  async getGoogleConfig(): Promise<GoogleConfigResponse> {
    if (!isApiConfigured()) {
      return { enabled: false, clientId: null, allowedDomains: ['gmail.com', 'googlemail.com'] };
    }
    return apiRequest<GoogleConfigResponse>(API_ENDPOINTS.auth.googleConfig);
  },

  async loginWithGoogle(idToken: string): Promise<AuthSession | null> {
    if (!isApiConfigured()) {
      throw new Error('Google sign-in is currently unavailable. Please use your email and password.');
    }

    const session = await apiRequest<AuthSession>(API_ENDPOINTS.auth.googleLogin, {
      method: 'POST',
      body: { idToken },
    });
    if (session?.token || session?.accessToken) {
      setStoredAuthToken(session.token || session.accessToken || null);
    }
    if (session?.refreshToken) {
      setStoredRefreshToken(session.refreshToken);
    }
    if (session?.user) {
      setStoredAuthUser(session.user);
      notifyAuthListeners(session.user);
    }
    return session;
  },

  async register(payload: RegisterPayload): Promise<AuthSession | null> {
    if (!isApiConfigured()) {
      // Offline fallback: create student in pending email OTP state
      const fallbackUser: AuthUser = {
        id: 'u-' + Date.now(),
        fullName: payload.fullName,
        email: payload.email,
        studentId: payload.studentId,
        department: payload.department,
        academicYear: payload.academicYear,
        verified: false,
        status: 'PENDING_EMAIL',
        role: 'STUDENT',
        idDocumentUploaded: false,
      };
      const session: AuthSession = {
        token: 'pending-token-' + Date.now(),
        user: fallbackUser,
      };
      setStoredAuthUser(fallbackUser);
      notifyAuthListeners(fallbackUser);
      return session;
    }

    const session = await apiRequest<AuthSession>(API_ENDPOINTS.auth.register, {
      method: 'POST',
      body: payload,
    });
    if (session?.token || session?.accessToken) {
      setStoredAuthToken(session.token || session.accessToken || null);
    }
    if (session?.refreshToken) {
      setStoredRefreshToken(session.refreshToken);
    }
    if (session?.user) {
      setStoredAuthUser(session.user);
      notifyAuthListeners(session.user);
    }
    return session;
  },

  async verifyEmail(payload: VerifyEmailPayload): Promise<AuthSession | null> {
    if (!isApiConfigured()) {
      const current = getStoredAuthUser();
      const updatedUser: AuthUser = {
        id: current?.id || 'u-demo-1',
        fullName: current?.fullName || 'Sara Bekele',
        email: payload.email,
        studentId: current?.studentId || 'UGR/1402/14',
        department: current?.department || 'Software Engineering',
        academicYear: current?.academicYear || '3rd Year',
        verified: false,
        status: 'PENDING_UPLOAD',
        role: 'STUDENT',
        idDocumentUploaded: false,
      };
      const session: AuthSession = {
        token: 'token-' + Date.now(),
        user: updatedUser,
      };
      setStoredAuthToken(session.token);
      setStoredAuthUser(updatedUser);
      notifyAuthListeners(updatedUser);
      return session;
    }

    const session = await apiRequest<AuthSession>(API_ENDPOINTS.auth.verifyEmail, {
      method: 'POST',
      body: payload,
    });
    if (session?.token || session?.accessToken) {
      setStoredAuthToken(session.token || session.accessToken || null);
    }
    if (session?.refreshToken) {
      setStoredRefreshToken(session.refreshToken);
    }
    if (session?.user) {
      setStoredAuthUser(session.user);
      notifyAuthListeners(session.user);
    }
    return session;
  },

  async resendOtp(email: string): Promise<{ success: boolean; message: string }> {
    if (!isApiConfigured()) {
      return { success: true, message: 'Verification code resent successfully to ' + email };
    }
    return apiRequest<{ success: boolean; message: string }>(API_ENDPOINTS.auth.resendOtp, {
      method: 'POST',
      body: { email },
    });
  },

  async uploadStudentId(payload: UploadStudentIdPayload): Promise<VerificationStatus | null> {
    if (!isApiConfigured()) {
      const current = getStoredAuthUser();
      const updatedUser: AuthUser = {
        id: current?.id || 'u-demo-1',
        fullName: payload.fullName || current?.fullName || 'Sara Bekele',
        email: current?.email || 'sara.b@campus.edu',
        studentId: payload.studentId || current?.studentId || 'UGR/1402/14',
        department: payload.department || current?.department || 'Software Engineering',
        academicYear: payload.academicYear || current?.academicYear || '3rd Year',
        telegramUsername: payload.telegramUsername || current?.telegramUsername,
        verified: false,
        status: 'PENDING_APPROVAL',
        role: 'STUDENT',
        idDocumentUploaded: Boolean(payload.idDocumentDataUrl),
      };
      setStoredAuthUser(updatedUser);
      notifyAuthListeners(updatedUser);
      return {
        status: 'PENDING_APPROVAL',
        badge: 'Pending Review',
        emailConfirmed: true,
        idDocumentUploaded: true,
        feeTier: '0% Student Tier',
      };
    }

    const body = {
      ...(payload.idDocumentDataUrl
        ? { idDocument: payload.idDocumentDataUrl, idDocumentDataUrl: payload.idDocumentDataUrl }
        : {}),
      ...(payload.fileName ? { fileName: payload.fileName } : {}),
      ...(payload.fullName ? { fullName: payload.fullName } : {}),
      ...(payload.studentId ? { studentId: payload.studentId } : {}),
      ...(payload.department ? { department: payload.department } : {}),
      ...(payload.academicYear ? { academicYear: payload.academicYear } : {}),
      ...(payload.telegramUsername ? { telegramUsername: payload.telegramUsername } : {}),
    };
    const status = await apiRequest<VerificationStatus>(API_ENDPOINTS.auth.uploadStudentId, {
      method: 'POST',
      body,
    });
    const current = getStoredAuthUser();
    if (current) {
      const updatedUser: AuthUser = {
        ...current,
        ...(payload.fullName ? { fullName: payload.fullName } : {}),
        ...(payload.studentId ? { studentId: payload.studentId } : {}),
        ...(payload.department ? { department: payload.department } : {}),
        ...(payload.academicYear ? { academicYear: payload.academicYear } : {}),
        ...(payload.telegramUsername ? { telegramUsername: payload.telegramUsername } : {}),
        status: status?.status || 'PENDING_APPROVAL',
        idDocumentUploaded: Boolean(payload.idDocumentDataUrl),
      };
      setStoredAuthUser(updatedUser);
      notifyAuthListeners(updatedUser);
    }
    return status;
  },

  async updateProfile(payload: { telegramUsername?: string; fullName?: string; department?: string }): Promise<AuthUser | null> {
    const cleanTelegram = payload.telegramUsername?.replace(/^@/, '').trim();
    const cleanName = payload.fullName?.trim();
    const cleanDepartment = payload.department?.trim();
    if (!isApiConfigured()) {
      const current = getStoredAuthUser();
      if (current) {
        const updated: AuthUser = {
          ...current,
          ...(cleanName !== undefined ? { fullName: cleanName } : {}),
          ...(cleanDepartment !== undefined ? { department: cleanDepartment || undefined } : {}),
          ...(cleanTelegram !== undefined ? { telegramUsername: cleanTelegram || undefined } : {}),
        };
        setStoredAuthUser(updated);
        notifyAuthListeners(updated);
        return updated;
      }
      return null;
    }
    const result = await apiRequest<{ user: AuthUser }>(API_ENDPOINTS.auth.updateProfile, {
      method: 'PATCH',
      body: {
        ...(cleanTelegram !== undefined ? { telegramUsername: cleanTelegram } : {}),
        ...(cleanName !== undefined ? { fullName: cleanName } : {}),
        ...(cleanDepartment !== undefined ? { department: cleanDepartment } : {}),
      },
    });
    if (result?.user) {
      setStoredAuthUser(result.user);
      notifyAuthListeners(result.user);
      return result.user;
    }
    return null;
  },

  async getVerificationStatus(): Promise<VerificationStatus | null> {
    if (!isApiConfigured()) {
      const current = getStoredAuthUser();
      const status = current?.status || 'APPROVED';
      const isApproved = status === 'APPROVED';
      return {
        status,
        badge: isApproved ? 'Account approved' : status === 'PENDING_APPROVAL' ? 'Pending Review' : 'Action Required',
        emailConfirmed: status !== 'PENDING_EMAIL',
        idDocumentUploaded: Boolean(current?.idDocumentUploaded),
        rejectionReason: current?.rejectionReason,
        feeTier: '0% Student Tier',
      };
    }
    return apiRequest<VerificationStatus>(API_ENDPOINTS.auth.verificationStatus);
  },

  async restoreSession(): Promise<AuthUser | null> {
    if (!isApiConfigured()) {
      return getStoredAuthUser();
    }
    const token = getStoredAuthToken();
    const refreshToken = getStoredRefreshToken();
    if (!token && !refreshToken) {
      return null;
    }
    if (hasExpiredAccessToken(token) && !refreshToken) {
      setStoredAuthToken(null);
      setStoredAuthUser(null);
      notifyAuthListeners(null);
      return null;
    }
    try {
      const res = await apiRequest<{ user?: AuthUser; data?: { user?: AuthUser } }>(
        API_ENDPOINTS.auth.session,
        { authFailure: 'silent' }
      );
      const user = res?.user || res?.data?.user || getStoredAuthUser();
      if (user) {
        setStoredAuthUser(user);
        notifyAuthListeners(user);
        return user;
      }
      return null;
    } catch {
      setStoredAuthToken(null);
      setStoredRefreshToken(null);
      setStoredAuthUser(null);
      notifyAuthListeners(null);
      return null;
    }
  },

  async logout(): Promise<void> {
    const refreshToken = getStoredRefreshToken();
    try {
      if (isApiConfigured()) {
        await apiRequest<void>(API_ENDPOINTS.auth.logout, {
          method: 'POST',
          authFailure: 'silent',
          ...(refreshToken ? { body: { refreshToken } } : {}),
        });
      }
    } finally {
      setStoredAuthToken(null);
      setStoredRefreshToken(null);
      setStoredAuthUser(null);
      notifyAuthListeners(null);
    }
  },
};
