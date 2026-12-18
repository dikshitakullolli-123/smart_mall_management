import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, ShieldCheck, ShoppingBag, Store, Zap } from 'lucide-react';
import { api } from '../services/api.ts';
import { validateSignupFields } from '../shared/cartLogic.ts';
import type { AuthUser, UserRole } from '../shared/types.ts';
import { PreferencesControls, usePreferences } from './PreferencesContext.tsx';

interface RoleAuthScreenProps {
  role: UserRole;
  onBack: () => void;
  onSwitchRole: (role: UserRole) => void;
  onAuthenticated: (token: string, user: AuthUser) => void;
}

type AuthTab = 'login' | 'signup' | 'forgot';

const ROLE_META: Record<
  UserRole,
  {
    titleKey: 'authCustomerTitle' | 'authManagerTitle' | 'authShopkeeperTitle';
    subtitleKey: 'authCustomerSubtitle' | 'authManagerSubtitle' | 'authShopkeeperSubtitle';
    labelKey: 'roleCustomer' | 'roleManager' | 'roleShopkeeper';
    demoEmail: string;
    accentClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  customer: {
    titleKey: 'authCustomerTitle',
    subtitleKey: 'authCustomerSubtitle',
    labelKey: 'roleCustomer',
    demoEmail: 'customer@smartmall.demo',
    accentClass: 'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white',
    icon: ShoppingBag,
  },
  manager: {
    titleKey: 'authManagerTitle',
    subtitleKey: 'authManagerSubtitle',
    labelKey: 'roleManager',
    demoEmail: 'manager@smartmall.demo',
    accentClass: 'bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-700 dark:hover:bg-blue-600 text-white',
    icon: ShieldCheck,
  },
  shopkeeper: {
    titleKey: 'authShopkeeperTitle',
    subtitleKey: 'authShopkeeperSubtitle',
    labelKey: 'roleShopkeeper',
    demoEmail: 'shopkeeper@smartmall.demo',
    accentClass: 'bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-500 text-white',
    icon: Store,
  },
};

export const RoleAuthScreen: React.FC<RoleAuthScreenProps> = ({
  role,
  onBack,
  onSwitchRole,
  onAuthenticated,
}) => {
  const { t } = usePreferences();
  const cfg = ROLE_META[role];
  const RoleIcon = cfg.icon;
  const roleLabel = t(cfg.labelKey);

  const [tab, setTab] = useState<AuthTab>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Signup state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Forgot password state
  const [resetEmail, setResetEmail] = useState('');
  const [resetMobile, setResetMobile] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const handleTabChange = (next: AuthTab) => {
    setTab(next);
    setError(null);
    setSuccessMsg(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.auth.login(role, { email: loginEmail, password: loginPassword });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.auth.demoLogin(role);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const localError = validateSignupFields({
      role,
      name,
      email,
      mobile,
      password,
      confirmPassword,
    });
    if (localError) {
      setError(localError);
      return;
    }

    setLoading(true);
    try {
      const res = await api.auth.signup(role, {
        name,
        email,
        mobile,
        password,
        confirmPassword,
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.auth.forgotPassword(role, {
        email: resetEmail,
        mobile: resetMobile,
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      setSuccessMsg(res.message);
      setLoginEmail(resetEmail);
      setTab('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#07111E] text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200">
      <header className="bg-white dark:bg-[#0B192C] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('backToMall')}
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#13233A] rounded-lg border border-slate-200/70 dark:border-slate-700">
            {(['customer', 'manager', 'shopkeeper'] as UserRole[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setError(null);
                  setSuccessMsg(null);
                  onSwitchRole(r);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  r === role
                    ? 'bg-white dark:bg-blue-600 text-[#0B192C] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white'
                }`}
              >
                {t(ROLE_META[r].labelKey)}
              </button>
            ))}
          </div>
          <PreferencesControls variant="auto" compact />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-4xl grid md:grid-cols-12 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-md">
          {/* Left Navy Brand Panel */}
          <div className="md:col-span-5 bg-gradient-to-b from-[#0B192C] to-[#112847] text-white p-8 flex flex-col justify-between gap-8">
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-white p-1.5 shadow-xs shrink-0">
                  <img
                    src="/assets/aistudio/file_00000000449c82119cebf32a736fd622_eb1080c8.png"
                    alt="SMART MALL logo"
                    className="h-14 w-auto rounded-lg object-contain"
                  />
                </div>
                <div className="w-10 h-10 rounded-lg bg-blue-600/20 border border-blue-400/30 flex items-center justify-center text-blue-300 shrink-0">
                  <RoleIcon className="w-5 h-5" />
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-300">SMART MALL</p>
                <h1 className="text-2xl font-bold tracking-tight">{t(cfg.titleKey)}</h1>
                <p className="text-sm text-slate-300 leading-relaxed">{t(cfg.subtitleKey)}</p>
              </div>
            </div>

            <div className="space-y-3 pt-6 border-t border-slate-700/80">
              <p className="text-xs font-semibold text-slate-300">{t('instantDemoAccess')}</p>
              <div className="text-xs text-slate-400 space-y-1 font-mono">
                <p>Email: {cfg.demoEmail}</p>
                <p>Pass: Demo@1234</p>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleDemoSignIn()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0B192C] bg-white hover:bg-blue-50 rounded-xl transition-colors"
              >
                <Zap className="w-4 h-4 text-blue-700" />
                {t('oneClickDemoLogin', { role: roleLabel })}
              </button>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="md:col-span-7 p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#13233A] rounded-xl border border-slate-200/70 dark:border-slate-700">
              <button
                type="button"
                onClick={() => handleTabChange('login')}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  tab === 'login'
                    ? 'bg-white dark:bg-blue-600 text-[#0B192C] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white'
                }`}
              >
                {t('tabSignIn')}
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('signup')}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  tab === 'signup'
                    ? 'bg-white dark:bg-blue-600 text-[#0B192C] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white'
                }`}
              >
                {t('tabCreateAccount')}
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('forgot')}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  tab === 'forgot'
                    ? 'bg-white dark:bg-blue-600 text-[#0B192C] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white'
                }`}
              >
                {t('tabForgotPassword')}
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200 font-medium"
              >
                {error}
              </div>
            )}

            {successMsg && (
              <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 font-medium">
                {successMsg}
              </div>
            )}

            {tab === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t('emailAddress')}
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder={cfg.demoEmail}
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      {t('password')}
                    </label>
                    <button
                      type="button"
                      onClick={() => handleTabChange('forgot')}
                      className="text-xs font-medium text-blue-700 dark:text-sky-400 hover:underline"
                    >
                      {t('forgotPasswordLink')}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder={t('enterYourPassword')}
                      className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className={`w-full py-2.5 px-4 text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 ${cfg.accentClass}`}
                >
                  {loading ? t('signingIn') : t('signInAsRole', { role: roleLabel })}
                </button>
              </form>
            )}

            {tab === 'signup' && (
              <form onSubmit={handleSignup} className="space-y-3.5">
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label htmlFor="signup-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t('fullName')}
                    </label>
                    <input
                      id="signup-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Ananya Desai"
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="signup-mobile" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t('mobileNumber')}
                    </label>
                    <input
                      id="signup-mobile"
                      type="tel"
                      required
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder={t('tenDigitMobile')}
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="signup-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t('emailAddress')}
                  </label>
                  <input
                    id="signup-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label htmlFor="signup-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t('password')}
                    </label>
                    <input
                      id="signup-password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('min6Chars')}
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="signup-confirm" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t('confirmPassword')}
                    </label>
                    <input
                      id="signup-confirm"
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder={t('reenterPassword')}
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className={`w-full py-2.5 px-4 text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 ${cfg.accentClass}`}
                >
                  {loading ? t('creatingAccount') : t('createRoleAccount', { role: roleLabel })}
                </button>
              </form>
            )}

            {tab === 'forgot' && (
              <form onSubmit={handleForgotPassword} className="space-y-3.5">
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#13233A] p-3 rounded-lg border border-slate-200 dark:border-slate-700">
                  <KeyRound className="w-4 h-4 text-blue-700 dark:text-sky-400 shrink-0" />
                  <span>{t('resetPasswordNotice', { role: roleLabel })}</span>
                </div>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label htmlFor="forgot-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t('registeredEmail')}
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="forgot-mobile" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t('registeredMobile')}
                    </label>
                    <input
                      id="forgot-mobile"
                      type="tel"
                      required
                      value={resetMobile}
                      onChange={(e) => setResetMobile(e.target.value)}
                      placeholder={t('tenDigitMobile')}
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label htmlFor="forgot-new-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t('newPassword')}
                    </label>
                    <input
                      id="forgot-new-password"
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={t('min6Chars')}
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="forgot-confirm-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      {t('confirmNewPassword')}
                    </label>
                    <input
                      id="forgot-confirm-password"
                      type="password"
                      required
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder={t('confirmNewPassword')}
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className={`w-full py-2.5 px-4 text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 ${cfg.accentClass}`}
                >
                  {loading ? t('updatingPassword') : t('resetPasswordBtn')}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
