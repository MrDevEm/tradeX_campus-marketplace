import { initDepartmentSelect } from '../utils/departmentSelect';
import { isApiConfigured } from '../config/env';
import { authService } from '../services/api';
import type { AuthTab, AuthUser, UserStatus } from '../types/marketplace';
import { showToast } from '../utils/feedback';
import { configureAuthenticationNavigation, resumeAfterAuthentication } from '../utils/authNavigation';
import { closeNavbarOverlays } from './navbar';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleAccountsWindow extends Window {
  google?: {
    accounts?: {
      id?: {
        initialize: (config: {
          client_id: string;
          callback: (response: GoogleCredentialResponse) => void;
        }) => void;
        renderButton: (
          parent: HTMLElement,
          options: Record<string, string | number>,
        ) => void;
        prompt: () => void;
      };
    };
  };
}

let googleGsiPromise: Promise<boolean> | null = null;
function loadGoogleGsiScript(): Promise<boolean> {
  if ((window as GoogleAccountsWindow).google?.accounts?.id) {
    return Promise.resolve(true);
  }
  if (googleGsiPromise) return googleGsiPromise;
  googleGsiPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(true), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return googleGsiPromise;
}

export function initAuth(): void {
  const modalAuth = document.getElementById('modal-auth');
  const btnLogin = document.getElementById('btn-login');
  const btnSignup = document.getElementById('btn-signup');
  const btnCloseAuth = document.getElementById('btn-close-auth');
  const tabLogin = document.getElementById('tab-login') as HTMLButtonElement | null;
  const tabRegister = document.getElementById('tab-register') as HTMLButtonElement | null;

  const formLogin = document.getElementById('form-login') as HTMLFormElement | null;
  const formRegister = document.getElementById('form-register') as HTMLFormElement | null;
  const verifyOtpScreen = document.getElementById('verify-otp-screen');
  const uploadIdScreen = document.getElementById('upload-id-screen');
  const verifyScreen = document.getElementById('verify-screen');
  const authTitle = document.getElementById('auth-modal-title');
  const btnCloseVerify = document.getElementById('btn-close-verify-screen');

  // OTP elements
  const formVerifyOtp = document.getElementById('form-verify-otp') as HTMLFormElement | null;
  const otpInputs = Array.from(document.querySelectorAll<HTMLInputElement>('.otp-digit-input'));
  const otpTargetEmail = document.getElementById('otp-target-email');
  const otpTimerDisplay = document.getElementById('otp-timer-display');
  const btnResendOtp = document.getElementById('btn-resend-otp') as HTMLButtonElement | null;
  const btnBackToRegister = document.getElementById('btn-back-to-register');

  // Student profile completion elements
  const formUploadId = document.getElementById('form-upload-id') as HTMLFormElement | null;
  const btnSubmitIdUpload = document.getElementById('btn-submit-id-upload') as HTMLButtonElement | null;

  // Verification status elements
  const googleAuthSection = document.getElementById('google-auth-section');
  const googleBtnWrap = document.getElementById('google-signin-btn-wrap');
  const btnGoogleFallback = document.getElementById('btn-google-fallback') as HTMLButtonElement | null;
  const googleStudentProfileFields = document.getElementById('google-student-profile-fields');
  const uploadFullNameInput = document.getElementById('upload-full-name') as HTMLInputElement | null;
  const uploadStudentIdInput = document.getElementById('upload-student-id') as HTMLInputElement | null;
  const uploadAcademicYearSelect = document.getElementById('upload-academic-year') as HTMLSelectElement | null;
  const uploadTelegramInput = document.getElementById('upload-telegram-username') as HTMLInputElement | null;
  const registrationDepartment = initDepartmentSelect('register-department');
  const profileDepartment = initDepartmentSelect('upload-department');

  const verifyStatusIconWrap = document.getElementById('verify-status-icon-wrap');
  const verifyStatusHeading = document.getElementById('verify-status-heading');
  const verifyStatusDesc = document.getElementById('verify-status-desc');
  const verifyInfoBadge = document.getElementById('verify-info-badge');
  const verifyInfoOtp = document.getElementById('verify-info-otp');
  const verifyRejectionRow = document.getElementById('verify-rejection-row');
  const verifyInfoRejection = document.getElementById('verify-info-rejection');

  let pendingRegistrationEmail = '';
  let otpCountdownSeconds = 300; // 5 minutes
  let resendCooldownSeconds = 60; // 60 seconds
  let otpInterval: number | undefined;
  let resendInterval: number | undefined;

  function setAuthTab(tab: AuthTab): void {
    if (!formLogin || !formRegister || !verifyOtpScreen || !uploadIdScreen || !verifyScreen || !authTitle || !tabLogin || !tabRegister) {
      return;
    }
    const activeBg = '#059669';
    const activeColor = '#ffffff';
    const inactiveColor = '#5d756c';

    const hideAll = () => {
      formLogin.style.display = 'none';
      formRegister.style.display = 'none';
      verifyOtpScreen.style.display = 'none';
      uploadIdScreen.style.display = 'none';
      verifyScreen.style.display = 'none';
    };

    const resetTabs = () => {
      [tabLogin, tabRegister].forEach((t) => {
        t.style.background = 'transparent';
        t.style.color = inactiveColor;
        t.style.fontWeight = '600';
      });
    };

    hideAll();
    resetTabs();

    if (googleAuthSection) {
      googleAuthSection.style.display = tab === 'login' || tab === 'register' ? 'block' : 'none';
    }

    if (tab === 'login') {
      formLogin.style.display = 'block';
      authTitle.textContent = 'Student Sign In';
      tabLogin.style.background = activeBg;
      tabLogin.style.color = activeColor;
      tabLogin.style.fontWeight = '700';
    } else if (tab === 'register') {
      formRegister.style.display = 'block';
      authTitle.textContent = 'Create Student Account';
      tabRegister.style.background = activeBg;
      tabRegister.style.color = activeColor;
      tabRegister.style.fontWeight = '700';
    } else if (tab === 'otp') {
      verifyOtpScreen.style.display = 'block';
      authTitle.textContent = 'Verify University Email';
      tabRegister.style.background = activeBg;
      tabRegister.style.color = activeColor;
      tabRegister.style.fontWeight = '700';
      startOtpTimers();
      otpInputs[0]?.focus();
    } else if (tab === 'upload-id') {
      uploadIdScreen.style.display = 'block';
      authTitle.textContent = 'Complete Student Profile';
      const currentUser = authService.getCurrentUser();
      if (googleStudentProfileFields) {
        googleStudentProfileFields.style.display = 'block';
      }
      if (uploadFullNameInput && currentUser?.fullName && !uploadFullNameInput.value) {
        uploadFullNameInput.value = currentUser.fullName;
      }
      if (currentUser?.department && !profileDepartment.value()) profileDepartment.setValue(currentUser.department);
      if (uploadStudentIdInput && currentUser?.studentId && !uploadStudentIdInput.value) {
        uploadStudentIdInput.value = currentUser.studentId;
      }
      if (uploadAcademicYearSelect && currentUser?.academicYear) {
        uploadAcademicYearSelect.value = currentUser.academicYear;
      }
      if (uploadTelegramInput && currentUser?.telegramUsername && !uploadTelegramInput.value) {
        uploadTelegramInput.value = currentUser.telegramUsername;
      }
    } else {
      verifyScreen.style.display = 'block';
      authTitle.textContent = 'Account Verification Status';
      renderVerificationStatusView();
    }
  }

  function startOtpTimers(): void {
    window.clearInterval(otpInterval);
    window.clearInterval(resendInterval);

    otpCountdownSeconds = 300;
    resendCooldownSeconds = 60;

    const updateTimerDisplay = () => {
      const mins = Math.floor(otpCountdownSeconds / 60);
      const secs = otpCountdownSeconds % 60;
      if (otpTimerDisplay) {
        otpTimerDisplay.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      }
    };
    updateTimerDisplay();

    otpInterval = window.setInterval(() => {
      if (otpCountdownSeconds > 0) {
        otpCountdownSeconds -= 1;
        updateTimerDisplay();
      } else {
        window.clearInterval(otpInterval);
        if (otpTimerDisplay) otpTimerDisplay.textContent = 'Expired';
      }
    }, 1000);

    if (btnResendOtp) {
      btnResendOtp.disabled = true;
      btnResendOtp.textContent = `Resend Code (${resendCooldownSeconds}s)`;
    }

    resendInterval = window.setInterval(() => {
      if (resendCooldownSeconds > 0) {
        resendCooldownSeconds -= 1;
        if (btnResendOtp) btnResendOtp.textContent = `Resend Code (${resendCooldownSeconds}s)`;
      } else {
        window.clearInterval(resendInterval);
        if (btnResendOtp) {
          btnResendOtp.disabled = false;
          btnResendOtp.textContent = 'Resend Code';
        }
      }
    }, 1000);
  }

  function renderVerificationStatusView(): void {
    const user = authService.getCurrentUser();
    const status: UserStatus = user?.status || 'APPROVED';

    if (verifyStatusHeading && verifyStatusDesc && verifyInfoBadge && verifyInfoOtp) {
      if (status === 'APPROVED') {
        if (verifyStatusIconWrap) {
          verifyStatusIconWrap.style.background = 'var(--polar-500)';
          verifyStatusIconWrap.style.color = 'var(--emerald-700)';
          verifyStatusIconWrap.innerHTML =
            '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>';
        }
        verifyStatusHeading.textContent = 'Account Verified';
        verifyStatusDesc.textContent =
          'Your student account is verified. You have full permissions to post listings, message peers, and participate in campus exchanges.';
        verifyInfoBadge.textContent = 'Account approved';
        verifyInfoBadge.style.color = 'var(--emerald-700)';
        verifyInfoOtp.textContent = 'Confirmed';
        verifyInfoOtp.style.color = 'var(--emerald-700)';
        if (verifyRejectionRow) verifyRejectionRow.style.display = 'none';
      } else if (status === 'PENDING_APPROVAL') {
        if (verifyStatusIconWrap) {
          verifyStatusIconWrap.style.background = '#FEF3C7';
          verifyStatusIconWrap.style.color = '#B45309';
          verifyStatusIconWrap.innerHTML =
            '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>';
        }
        verifyStatusHeading.textContent = 'Profile In Review';
        verifyStatusDesc.textContent =
          'We received your student profile and placed it in the review queue. You can browse listings now; posting and messaging unlock once campus staff approve your account.';
        verifyInfoBadge.textContent = 'Pending Review';
        verifyInfoBadge.style.color = '#B45309';
        verifyInfoOtp.textContent = 'Confirmed';
        verifyInfoOtp.style.color = 'var(--emerald-700)';
        if (verifyRejectionRow) verifyRejectionRow.style.display = 'none';
      } else if (status === 'REJECTED') {
        if (verifyStatusIconWrap) {
          verifyStatusIconWrap.style.background = '#FEE2E2';
          verifyStatusIconWrap.style.color = '#DC2626';
          verifyStatusIconWrap.innerHTML =
            '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>';
        }
        verifyStatusHeading.textContent = 'Account Action Required';
        verifyStatusDesc.textContent =
          'Campus staff could not approve your student profile. Check the reason below and update your details.';
        verifyInfoBadge.textContent = 'Action Required';
        verifyInfoBadge.style.color = '#DC2626';
        verifyInfoOtp.textContent = 'Confirmed';
        verifyInfoOtp.style.color = 'var(--emerald-700)';
        if (verifyRejectionRow) {
          verifyRejectionRow.style.display = 'flex';
          if (verifyInfoRejection) {
            verifyInfoRejection.textContent = user?.rejectionReason || 'Please update your student profile details.';
          }
        }
      } else {
        if (verifyStatusIconWrap) {
          verifyStatusIconWrap.style.background = '#E0F2FE';
          verifyStatusIconWrap.style.color = '#0284C7';
          verifyStatusIconWrap.innerHTML =
            '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>';
        }
        verifyStatusHeading.textContent = 'Student Profile Required';
        verifyStatusDesc.textContent =
          'Please complete your student profile details to begin posting and messaging on tradeX.';
        verifyInfoBadge.textContent = 'Pending Profile';
        verifyInfoBadge.style.color = '#0284C7';
        verifyInfoOtp.textContent = 'Confirmed';
        verifyInfoOtp.style.color = 'var(--emerald-700)';
        if (verifyRejectionRow) verifyRejectionRow.style.display = 'none';
      }
    }
  }

  // Handle 6-digit OTP inputs
  otpInputs.forEach((input, idx) => {
    input.addEventListener('input', (e) => {
      const val = (e.target as HTMLInputElement).value.replace(/\D/g, '');
      input.value = val ? val.slice(-1) : '';
      if (val && idx < otpInputs.length - 1) {
        otpInputs[idx + 1]?.focus();
      }
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !input.value && idx > 0) {
        otpInputs[idx - 1]?.focus();
      }
    });

    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasteData = e.clipboardData?.getData('text').replace(/\D/g, '').slice(0, 6) || '';
      if (!pasteData) return;
      pasteData.split('').forEach((char, pIdx) => {
        if (otpInputs[pIdx]) otpInputs[pIdx]!.value = char;
      });
      const nextFocus = Math.min(pasteData.length, otpInputs.length - 1);
      otpInputs[nextFocus]?.focus();
    });
  });

  configureAuthenticationNavigation(() => {
    closeNavbarOverlays();
    setAuthTab('login');
    modalAuth?.classList.add('is-open');
    window.requestAnimationFrame(() => {
      renderResponsiveGoogleButton();
      formLogin?.querySelector<HTMLInputElement>('input')?.focus();
    });
  });

  btnLogin?.addEventListener('click', () => {
    setAuthTab('login');
    modalAuth?.classList.add('is-open');
    window.requestAnimationFrame(() => renderResponsiveGoogleButton());
  });

  btnSignup?.addEventListener('click', () => {
    setAuthTab('register');
    modalAuth?.classList.add('is-open');
    window.requestAnimationFrame(() => renderResponsiveGoogleButton());
  });

  btnCloseAuth?.addEventListener('click', () => {
    modalAuth?.classList.remove('is-open');
  });

  tabLogin?.addEventListener('click', () => setAuthTab('login'));
  tabRegister?.addEventListener('click', () => setAuthTab('register'));
  document.getElementById('link-goto-register')?.addEventListener('click', () => setAuthTab('register'));

  function navigateToMarketplace(): void {
    if (window.location.hash !== '#marketplace') {
      window.location.hash = '#marketplace';
    }
    document.getElementById('marketplace')?.scrollIntoView({ behavior: 'smooth' });
  }

  function handlePostAuthNavigation(
    user: AuthUser | null | undefined,
    flow: 'login' | 'register' | 'google' = 'login'
  ): void {
    if (!user) {
      showToast('We could not sign you in. Please try again.', 'error');
      return;
    }
    if (user.status === 'PENDING_UPLOAD' && !user.department) {
      setAuthTab('upload-id');
      modalAuth?.classList.add('is-open');
      return;
    }

    modalAuth?.classList.remove('is-open');

    if (user?.status === 'PENDING_APPROVAL') {
      showToast(
        'Signed in! Your student verification is pending review — you can browse listings now.',
        'info'
      );
      if (!resumeAfterAuthentication()) navigateToMarketplace();
      return;
    }

    if (user?.status === 'REJECTED') {
      showToast(
        'Signed in. Action required: check your verification status in your Profile.',
        'warning'
      );
      if (!resumeAfterAuthentication()) navigateToMarketplace();
      return;
    }

    if (flow === 'register') {
      showToast('Account created successfully!', 'success');
    } else {
      showToast('Welcome back! Login successful.', 'success');
    }
    if (!resumeAfterAuthentication()) navigateToMarketplace();
  }

  let googleClientIdConfigured = '';

  function renderResponsiveGoogleButton(): void {
    const gsiId = (window as GoogleAccountsWindow).google?.accounts?.id;
    if (!gsiId || !googleBtnWrap || !googleClientIdConfigured) return;

    const containerWidth =
      googleBtnWrap.clientWidth ||
      googleAuthSection?.clientWidth ||
      Math.min(360, (typeof window !== 'undefined' ? window.innerWidth : 375) - 64);
    const buttonWidth = Math.max(220, Math.min(380, containerWidth));

    googleBtnWrap.innerHTML = '';
    googleBtnWrap.style.display = 'flex';
    googleBtnWrap.style.width = '100%';
    googleBtnWrap.style.maxWidth = '100%';
    googleBtnWrap.style.justifyContent = 'center';
    gsiId.renderButton(googleBtnWrap, {
      theme: 'outline',
      size: 'large',
      width: buttonWidth,
      text: 'continue_with',
      shape: 'rectangular',
    });
  }

  async function initGoogleSignIn(): Promise<void> {
    if (!googleAuthSection || !googleBtnWrap) return;
    const envClientId = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_GOOGLE_CLIENT_ID || '').trim();
    let clientId = envClientId;

    if (!clientId && isApiConfigured()) {
      try {
        const config = await authService.getGoogleConfig();
        if (config.enabled && config.clientId) {
          clientId = config.clientId;
        }
      } catch {
        // Keep fallback button if config endpoint is unavailable.
      }
    }

    if (!clientId) {
      googleBtnWrap.style.display = 'none';
      if (btnGoogleFallback) btnGoogleFallback.style.display = 'flex';
      return;
    }

    googleClientIdConfigured = clientId;
    const loaded = await loadGoogleGsiScript();
    const gsiId = (window as GoogleAccountsWindow).google?.accounts?.id;
    if (!loaded || !gsiId) {
      googleBtnWrap.style.display = 'none';
      if (btnGoogleFallback) btnGoogleFallback.style.display = 'flex';
      return;
    }

    gsiId.initialize({
      client_id: clientId,
      callback: async (response) => {
        if (!response?.credential) {
          showToast('Google sign-in did not return a credential. Please try again.', 'error');
          return;
        }
        try {
          const session = await authService.loginWithGoogle(response.credential);
          handlePostAuthNavigation(session?.user, 'google');
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Google sign-in failed. Only verified @gmail.com accounts are allowed.';
          showToast(message, 'error');
        }
      },
    });

  renderResponsiveGoogleButton();
    if (btnGoogleFallback) {
      btnGoogleFallback.style.display = 'none';
    }
  }

  let googleResizeTimer: number | null = null;
  window.addEventListener('resize', () => {
    if (!modalAuth?.classList.contains('is-open')) return;
    window.clearTimeout(googleResizeTimer ?? undefined);
    googleResizeTimer = window.setTimeout(() => renderResponsiveGoogleButton(), 150);
  });

  btnGoogleFallback?.addEventListener('click', () => {
    if (!googleClientIdConfigured) {
      showToast('Google sign-in is currently unavailable. Please use your email and password.', 'warning');
      return;
    }
    (window as GoogleAccountsWindow).google?.accounts?.id?.prompt();
  });

  void initGoogleSignIn();
  void authService.restoreSession();

  formLogin?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const emailInput = formLogin.querySelector<HTMLInputElement>('input[type="email"]');
    const passwordInput = formLogin.querySelector<HTMLInputElement>('input[type="password"]');
    const submitBtn = formLogin.querySelector<HTMLButtonElement>('button[type="submit"]');

    if (submitBtn) submitBtn.disabled = true;
    try {
      const session = await authService.login({
        email: emailInput?.value.trim() ?? '',
        password: passwordInput?.value ?? '',
      });
      handlePostAuthNavigation(session?.user, 'login');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not sign in. Check your university email and password, or try again in a moment.';
      showToast(message, 'error');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  formRegister?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inputs = formRegister.querySelectorAll<HTMLInputElement>('input');
    const yearSelect = formRegister.querySelector<HTMLSelectElement>('select');
    const submitBtn = formRegister.querySelector<HTMLButtonElement>('button[type="submit"]');

    const fullName = inputs[0]?.value.trim() ?? '';
    const studentId = inputs[1]?.value.trim() ?? '';
    const academicYear = yearSelect?.value ?? '1st Year';
    const department = registrationDepartment.value();
    const email = inputs[3]?.value.trim() ?? '';
    const password = inputs[4]?.value ?? '';

    // University email validation
    if (!email.toLowerCase().includes('.edu') && !email.toLowerCase().includes('@mu.edu.et')) {
      showToast('Use your official university email address (for example, name@university.edu or @mu.edu.et).', 'warning');
      return;
    }

    pendingRegistrationEmail = email;
    if (otpTargetEmail) otpTargetEmail.textContent = email;

    if (submitBtn) submitBtn.disabled = true;
    try {
      await authService.register({
        fullName,
        studentId,
        academicYear,
        department,
        email,
        password,
      });
      setAuthTab('otp');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not create your account. Check your connection and try again.';
      showToast(message, 'error');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  formVerifyOtp?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const otpCode = otpInputs.map((i) => i.value).join('');
    if (otpCode.length < 6) {
      showToast('Enter all 6 digits from your campus email to verify.', 'warning');
      return;
    }

    const submitBtn = document.getElementById('btn-submit-otp') as HTMLButtonElement | null;
    if (submitBtn) submitBtn.disabled = true;

    try {
      await authService.verifyEmail({
        email: pendingRegistrationEmail || 'student@university.edu',
        otp: otpCode,
      });
      setAuthTab('upload-id');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'That verification code is incorrect or expired. Check your email or request a new code.';
      showToast(message, 'error');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  btnResendOtp?.addEventListener('click', async () => {
    if (!pendingRegistrationEmail) return;
    try {
      const res = await authService.resendOtp(pendingRegistrationEmail);
      startOtpTimers();
      showToast(res.message, 'info');
    } catch {
      showToast('Could not resend the verification code. Wait a moment and try again.', 'error');
    }
  });

  btnBackToRegister?.addEventListener('click', () => {
    setAuthTab('register');
  });

  formUploadId?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fullName = uploadFullNameInput?.value.trim() ?? '';
    const studentId = uploadStudentIdInput?.value.trim() ?? '';
    const department = profileDepartment.value();
    const academicYear = uploadAcademicYearSelect?.value ?? '1st Year';
    const telegramUsername = (uploadTelegramInput?.value.trim() ?? '').replace(/^@/, '');

    if (!fullName || !department || !academicYear) {
      showToast('Enter your Full Name, Academic Year, and Department before submitting.', 'warning');
      return;
    }

    if (!telegramUsername) {
      showToast('Enter your Telegram username so buyers can reach you.', 'warning');
      uploadTelegramInput?.focus();
      return;
    }

    if (!/^[a-zA-Z0-9_]{5,32}$/.test(telegramUsername)) {
      showToast('Telegram usernames must be 5–32 characters and contain only letters, numbers, or underscores.', 'warning');
      uploadTelegramInput?.focus();
      return;
    }

    if (btnSubmitIdUpload) btnSubmitIdUpload.disabled = true;
    try {
      const status = await authService.uploadStudentId({
        fullName,
        academicYear,
        department,
        telegramUsername,
        ...(studentId ? { studentId } : {}),
      });
      modalAuth?.classList.remove('is-open');
      if (status?.status === 'PENDING_APPROVAL') {
        showToast('Account created! Your student verification is pending review.', 'info');
      } else {
        showToast('Account created successfully!', 'success');
      }
      if (!resumeAfterAuthentication()) navigateToMarketplace();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not submit your student profile. Check your connection and try again.';
      showToast(message, 'error');
    } finally {
      if (btnSubmitIdUpload) btnSubmitIdUpload.disabled = false;
    }
  });

  btnCloseVerify?.addEventListener('click', () => {
    modalAuth?.classList.remove('is-open');
  });

  // Export helper to open ID verification status modal directly from anywhere
  (window as unknown as { openIdVerificationModal: () => void }).openIdVerificationModal = () => {
    setAuthTab('verify');
    modalAuth?.classList.add('is-open');
  };
}
