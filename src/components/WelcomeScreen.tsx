import React from 'react';
import { ArrowRight, BarChart3, QrCode, Radio, ScanBarcode, ShieldCheck, ShoppingBag, Store, UserCheck } from 'lucide-react';
import type { UserRole } from '../shared/types.ts';
import { PreferencesControls, usePreferences } from './PreferencesContext.tsx';

interface WelcomeScreenProps {
  onSelectRole: (role: UserRole) => void;
  onOpenLiveSync: () => void;
  onOpenReports: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onSelectRole,
  onOpenLiveSync,
  onOpenReports,
}) => {
  const { t } = usePreferences();

  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50/60 via-white to-white dark:from-[#0B192C] dark:via-[#07111E] dark:to-[#07111E] text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200">
      {/* 3-Zone Top Bar */}
      <header className="border-b border-slate-200/90 dark:border-slate-800 bg-white/90 dark:bg-[#0B192C]/95 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 text-lg sm:text-xl font-extrabold tracking-tight text-[#0B192C] dark:text-white whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/file_00000000449c82119cebf32a736fd622_eb1080c8.png"
              alt="SMART MALL icon"
              className="w-8 h-8 rounded-md object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
            />
            <span>SMART MALL</span>
          </a>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#portals" className="hover:text-[#0B192C] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              {t('navRolePortals')}
            </a>
            <a href="#workflow" className="hover:text-[#0B192C] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              {t('navHowItWorks')}
            </a>
            <a href="#demo-guide" className="hover:text-[#0B192C] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              {t('navDemoMode')}
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PreferencesControls variant="auto" compact />
            <button
              type="button"
              onClick={() => onSelectRole('customer')}
              className="hidden sm:inline-flex px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              {t('customerLoginBtn')}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-16 grid lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <div className="space-y-4">
              <div className="inline-block rounded-2xl border border-slate-200 dark:border-slate-700 bg-white p-2 shadow-sm">
                <img
                  src="/assets/aistudio/file_00000000449c82119cebf32a736fd622_eb1080c8.png"
                  alt="SMART MALL — Shop Smart. Scan Fast. Skip the Queue."
                  className="h-24 w-auto rounded-lg object-contain"
                />
              </div>
              <p className="text-xs font-semibold tracking-wider text-blue-700 dark:text-sky-400 uppercase">
                {t('brandTagline')}
              </p>
              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0B192C] dark:text-white leading-[1.12] text-balance">
                {t('heroTitle')}
              </h1>
              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                {t('heroSubtitle')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onSelectRole('customer')}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl transition-colors whitespace-nowrap shadow-sm"
              >
                {t('enterCustomerPortal')}
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenLiveSync}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-xl transition-colors whitespace-nowrap shadow-sm"
              >
                <Radio className="w-4 h-4" />
                {t('tryLiveSyncDemo')}
              </button>
              <button
                type="button"
                onClick={onOpenReports}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#0B192C] dark:text-slate-100 bg-slate-100 hover:bg-slate-200 dark:bg-[#13233A] dark:hover:bg-[#1A2E4B] border border-slate-200 dark:border-slate-700 rounded-xl transition-colors whitespace-nowrap"
              >
                <BarChart3 className="w-4 h-4" />
                {t('tryReportsDemo')}
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[280px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0F1C2E] shadow-md">
              <img
                src="/src/assets/images/hero_smart_mall_1797072116366.jpg"
                alt="SMART MALL bright navy and white supermarket interior"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </section>

        {/* Three Dedicated Role Portals */}
        <section id="portals" className="bg-slate-50/90 dark:bg-[#0A1626] border-y border-slate-200 dark:border-slate-800 py-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2">
                <h2 className="text-2xl sm:text-3xl font-bold text-[#0B192C] dark:text-white tracking-tight">
                  {t('selectYourPortal')}
                </h2>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
                  {t('portalSubtitle')}
                </p>
              </div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {t('threeRolesLabel')}
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {/* Customer Login Card */}
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between gap-6 hover:border-blue-400 dark:hover:border-blue-500 shadow-xs hover:shadow-md transition-all">
                <div className="space-y-4">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/70 border border-blue-100 dark:border-blue-800 flex items-center justify-center text-blue-700 dark:text-sky-400">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('customerPortalTitle')}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {t('customerPortalDesc')}
                    </p>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('customerPortalMeta')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectRole('customer')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl transition-colors"
                >
                  {t('customerPortalCta')}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {/* Manager Login Card */}
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between gap-6 hover:border-blue-400 dark:hover:border-blue-500 shadow-xs hover:shadow-md transition-all">
                <div className="space-y-4">
                  <div className="w-11 h-11 rounded-xl bg-[#0B192C] dark:bg-slate-800 flex items-center justify-center text-white border border-slate-700">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('managerPortalTitle')}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {t('managerPortalDesc')}
                    </p>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('managerPortalMeta')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectRole('manager')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 border border-transparent dark:border-slate-700 rounded-xl transition-colors"
                >
                  {t('managerPortalCta')}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {/* Shopkeeper Login Card */}
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between gap-6 hover:border-blue-400 dark:hover:border-blue-500 shadow-xs hover:shadow-md transition-all">
                <div className="space-y-4">
                  <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-[#16263D] border border-slate-200 dark:border-slate-700 flex items-center justify-center text-[#0B192C] dark:text-sky-300">
                    <Store className="w-5 h-5" />
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('shopkeeperPortalTitle')}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {t('shopkeeperPortalDesc')}
                    </p>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('shopkeeperPortalMeta')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectRole('shopkeeper')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B192C] dark:text-white bg-slate-100 hover:bg-slate-200 dark:bg-[#16263D] dark:hover:bg-[#1E3352] border border-slate-300 dark:border-slate-700 rounded-xl transition-colors"
                >
                  {t('shopkeeperPortalCta')}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* End-to-End Workflow & Demo Guide */}
        <section id="workflow" className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-10">
          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-[#0B192C] dark:text-white">{t('workflowTitle')}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('workflowSubtitle')}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { step: t('step1Title'), icon: QrCode, desc: t('step1Desc') },
              { step: t('step2Title'), icon: ScanBarcode, desc: t('step2Desc') },
              { step: t('step3Title'), icon: UserCheck, desc: t('step3Desc') },
              { step: t('step4Title'), icon: ShieldCheck, desc: t('step4Desc') },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1C2E] shadow-xs space-y-3"
                >
                  <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/70 flex items-center justify-center text-blue-700 dark:text-sky-400">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-bold text-[#0B192C] dark:text-white">{item.step}</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>

          <div
            id="demo-guide"
            className="rounded-2xl bg-gradient-to-r from-[#0B192C] to-[#112847] dark:from-[#0F213A] dark:to-[#132B4C] border border-slate-800 dark:border-blue-900/50 text-white p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-md"
          >
            <div className="space-y-2 max-w-2xl">
              <h3 className="text-lg font-bold">{t('demoReadyTitle')}</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                {t('demoReadyDesc')}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <button
                type="button"
                onClick={onOpenLiveSync}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-[#0B192C] bg-white hover:bg-slate-100 rounded-xl transition-colors whitespace-nowrap"
              >
                <Radio className="w-4 h-4 text-blue-700" />
                {t('tryLiveSyncDemo')}
              </button>
              <button
                type="button"
                onClick={onOpenReports}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-600 rounded-xl transition-colors whitespace-nowrap"
              >
                <BarChart3 className="w-4 h-4" />
                {t('tryReportsDemo')}
              </button>
              <button
                type="button"
                onClick={() => onSelectRole('customer')}
                className="px-4 py-2.5 text-sm font-semibold text-white border border-slate-500 hover:bg-white/10 rounded-xl transition-colors whitespace-nowrap"
              >
                {t('tryCustomerDemo')}
              </button>
              <button
                type="button"
                onClick={() => onSelectRole('shopkeeper')}
                className="px-4 py-2.5 text-sm font-semibold text-white border border-slate-500 hover:bg-white/10 rounded-xl transition-colors whitespace-nowrap"
              >
                {t('tryShopkeeperDemo')}
              </button>
              <button
                type="button"
                onClick={() => onSelectRole('manager')}
                className="px-4 py-2.5 text-sm font-semibold text-white border border-slate-500 hover:bg-white/10 rounded-xl transition-colors whitespace-nowrap"
              >
                {t('tryManagerDemo')}
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-6 px-6 bg-white dark:bg-[#0A1626]">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>{t('footerLeft')}</span>
          <span>{t('footerRight')}</span>
        </div>
      </footer>
    </div>
  );
};
