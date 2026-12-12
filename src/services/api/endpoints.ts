/**
 * Configurable REST API endpoint contracts for the tradeX frontend.
 * Live requests are only issued when VITE_API_BASE_URL is configured;
 * actual backend routes should be aligned with the server implementation.
 */
export const API_ENDPOINTS = {
  auth: {
    login: '/auth/login',
    register: '/auth/register',
    googleConfig: '/auth/google/config',
    googleLogin: '/auth/google',
    verifyEmail: '/auth/verify-email',
    resendOtp: '/auth/resend-otp',
    uploadStudentId: '/verification/upload-id',
    updateProfile: '/auth/profile',
    logout: '/auth/logout',
    session: '/auth/session',
    refresh: '/auth/refresh',
    verificationStatus: '/auth/verification-status',
  },
  listings: {
    list: '/listings',
    detail: (id: string) => `/listings/${encodeURIComponent(id)}`,
    create: '/listings',
    toggleSave: (id: string) => `/listings/${encodeURIComponent(id)}/save`,
  },
  messaging: {
    conversations: '/conversations',
    conversationDetail: (id: string) => `/conversations/${encodeURIComponent(id)}`,
    messages: (conversationId: string) =>
      `/conversations/${encodeURIComponent(conversationId)}/messages`,
    deleteMessage: (conversationId: string, messageId: string) =>
      `/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    editMessage: (conversationId: string, messageId: string) =>
      `/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    restoreMessages: (conversationId: string) => `/conversations/${encodeURIComponent(conversationId)}/messages/restore`,
    restoreConversation: (conversationId: string) => `/conversations/${encodeURIComponent(conversationId)}/restore`,
    pinConversation: (conversationId: string) =>
      `/conversations/${encodeURIComponent(conversationId)}/pin`,
    reportConversation: (conversationId: string) =>
      `/conversations/${encodeURIComponent(conversationId)}/report`,
  },
  dashboard: {
    summary: '/dashboard/summary',
    myListings: '/dashboard/listings',
  },
  admin: {
    summary: '/admin/summary',
    verifications: '/admin/verifications',
    approveVerification: (id: string) => `/admin/verifications/${encodeURIComponent(id)}/approve`,
    rejectVerification: (id: string) => `/admin/verifications/${encodeURIComponent(id)}/reject`,
    students: '/admin/students',
    updateStudentStatus: (id: string) => `/admin/students/${encodeURIComponent(id)}/status`,
    deleteStudent: (id: string) => `/admin/students/${encodeURIComponent(id)}`,
    reports: '/admin/reports',
    resolveReport: (id: string) => `/admin/reports/${encodeURIComponent(id)}/resolve`,
    auditLogs: '/admin/audit-logs',
    settingsAdmins: '/admin/settings/admins',
    settingsCredentials: '/admin/settings/credentials',
    banner: '/admin/banner',
  },
  banner: '/banner',
  notifications: {
    list: '/notifications',
    markRead: (id: string) => `/notifications/${encodeURIComponent(id)}/read`,
    markAllRead: '/notifications/read-all',
    dismiss: (id: string) => `/notifications/${encodeURIComponent(id)}`,
  },
} as const;
