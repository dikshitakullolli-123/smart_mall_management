import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Globe, Moon, Sun } from 'lucide-react';
import {
  translate,
  translateCategory,
  translateStatus,
  type Language,
  type ThemeMode,
  type TranslationKey,
} from '../shared/i18n.ts';

interface PreferencesContextValue {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  language: Language;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  tStatus: (rawStatus: string) => string;
  tCategory: (rawCategory: string) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

const THEME_STORAGE_KEY = 'smartmall_theme';
const LANG_STORAGE_KEY = 'smartmall_lang';

function readStoredTheme(): ThemeMode {
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'dark' || val === 'light') return val;
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

function readStoredLanguage(): Language {
  try {
    const val = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (val === 'kn' || val === 'en') return val;
  } catch {
    // Ignore storage access errors
  }
  return 'en';
}

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<ThemeMode>(readStoredTheme);
  const [language, setLanguage] = useState<Language>(readStoredLanguage);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, language);
    } catch {
      // Ignore storage access errors
    }
  }, [language]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguage((prev) => (prev === 'en' ? 'kn' : 'en'));
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language],
  );

  const tStatus = useCallback((rawStatus: string) => translateStatus(language, rawStatus), [language]);
  const tCategory = useCallback((rawCategory: string) => translateCategory(language, rawCategory), [language]);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      language,
      setLanguage,
      toggleLanguage,
      t,
      tStatus,
      tCategory,
    }),
    [theme, toggleTheme, language, toggleLanguage, t, tStatus, tCategory],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
};

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within a PreferencesProvider');
  }
  return ctx;
}

interface PreferencesControlsProps {
  /** 'navy' sits on dark navy headers; 'auto' adapts to bright/dark page headers */
  variant?: 'navy' | 'auto';
  compact?: boolean;
}

export const PreferencesControls: React.FC<PreferencesControlsProps> = ({
  variant = 'auto',
  compact = false,
}) => {
  const { theme, toggleTheme, language, setLanguage, t } = usePreferences();

  const isNavy = variant === 'navy';

  const themeBtnClass = isNavy
    ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0'
    : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[#0B192C] dark:text-slate-100 transition-colors whitespace-nowrap shrink-0';

  const langGroupClass = isNavy
    ? 'inline-flex items-center p-0.5 rounded-lg border border-white/15 bg-white/10 shrink-0'
    : 'inline-flex items-center p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0';

  const langActiveClass = isNavy
    ? 'bg-white text-[#0B192C] shadow-xs'
    : 'bg-white dark:bg-blue-600 text-[#0B192C] dark:text-white shadow-xs';

  const langIdleClass = isNavy
    ? 'text-slate-200 hover:text-white'
    : 'text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white';

  return (
    <div className="flex items-center gap-2 shrink-0">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={theme === 'dark' ? t('switchToBright') : t('switchToDark')}
        title={theme === 'dark' ? t('switchToBright') : t('switchToDark')}
        className={themeBtnClass}
      >
        {theme === 'dark' ? (
          <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        ) : (
          <Moon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
        )}
        <span className={compact ? 'hidden sm:inline' : ''}>
          {theme === 'dark' ? t('brightMode') : t('darkMode')}
        </span>
      </button>

      <div
        role="group"
        aria-label={t('switchLanguageLabel')}
        className={langGroupClass}
      >
        <span className="sr-only">
          <Globe className="w-3 h-3" />
        </span>
        <button
          type="button"
          onClick={() => setLanguage('en')}
          aria-pressed={language === 'en'}
          className={`px-2 py-1 text-[11px] font-bold rounded-md transition-colors whitespace-nowrap ${
            language === 'en' ? langActiveClass : langIdleClass
          }`}
        >
          {t('languageEnglish')}
        </button>
        <button
          type="button"
          onClick={() => setLanguage('kn')}
          aria-pressed={language === 'kn'}
          className={`px-2 py-1 text-[11px] font-bold rounded-md transition-colors whitespace-nowrap ${
            language === 'kn' ? langActiveClass : langIdleClass
          }`}
        >
          {t('languageKannada')}
        </button>
      </div>
    </div>
  );
};
