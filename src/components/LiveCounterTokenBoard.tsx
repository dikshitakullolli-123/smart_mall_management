import React from 'react';
import { Ticket } from 'lucide-react';
import type { CounterLiveBoardEntry } from '../shared/types.ts';
import { usePreferences } from './PreferencesContext.tsx';

interface LiveCounterTokenBoardProps {
  counters: CounterLiveBoardEntry[];
  highlightCounter?: string | null;
  highlightTokenNumber?: string | null;
  compact?: boolean;
}

export const LiveCounterTokenBoard: React.FC<LiveCounterTokenBoardProps> = ({
  counters,
  highlightCounter,
  highlightTokenNumber,
  compact = false,
}) => {
  const { t } = usePreferences();

  if (counters.length === 0) {
    return null;
  }

  return (
    <section
      aria-label={t('liveCounterTokensTitle')}
      className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Ticket className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#0B192C] dark:text-white truncate">
              {t('liveCounterTokensTitle')}
            </h2>
            {!compact && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('liveCounterTokensDesc')}</p>
            )}
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
          <span>{t('liveCount', { count: counters.length })}</span>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {counters.map((counter) => {
          const containsMyToken = Boolean(
            highlightTokenNumber &&
              (counter.currentTokenNumber === highlightTokenNumber ||
                counter.waitingTokens.some((w) => w.tokenNumber === highlightTokenNumber)),
          );
          const isMyCounter = Boolean(highlightCounter && counter.counterNumber === highlightCounter);
          const highlighted = containsMyToken || isMyCounter;
          const displayToken = counter.currentTokenNumber ?? counter.nextTokenNumber;
          const displayTrolley = counter.currentTrolleyNumber ?? counter.nextTrolleyNumber;
          const isServingNow = Boolean(counter.currentTokenNumber);

          const upcomingOnly = counter.waitingTokens.filter(
            (w) => w.tokenNumber !== counter.currentTokenNumber,
          );

          return (
            <div
              key={counter.counterNumber}
              className={`rounded-xl border p-4 space-y-3 transition-colors ${
                highlighted
                  ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/35 dark:border-blue-500'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#13233A]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#0B192C] dark:text-white truncate">
                    {counter.counterNumber}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {counter.shopkeeperName ?? t('managerDesk')}
                  </p>
                </div>
                {containsMyToken ? (
                  <span className="text-[11px] font-bold text-blue-700 dark:text-sky-300 shrink-0">
                    {t('yourTokenHere')}
                  </span>
                ) : (
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {t('waitingInQueueCount', { count: counter.waitingCount })}
                  </span>
                )}
              </div>

              <div className="rounded-lg bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {isServingNow ? t('nowServingLabel') : displayToken ? t('nextTokenLabel') : t('liveTokenLabel')}
                  </p>
                  {displayToken ? (
                    <p
                      className={`text-xl font-extrabold font-mono tabular-nums mt-0.5 ${
                        isServingNow
                          ? 'text-blue-700 dark:text-sky-400'
                          : 'text-[#0B192C] dark:text-white'
                      }`}
                    >
                      {displayToken}
                    </p>
                  ) : (
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                      {t('counterIdleReady')}
                    </p>
                  )}
                </div>

                {displayTrolley && (
                  <div className="text-right shrink-0">
                    <p className="text-[11px] text-slate-400">{t('thTrolley')}</p>
                    <p className="text-xs font-mono font-bold text-[#0B192C] dark:text-slate-200">
                      {displayTrolley}
                    </p>
                  </div>
                )}
              </div>

              {upcomingOnly.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                  <span className="shrink-0">{t('nextTokenLabel')}:</span>
                  <span className="font-mono font-semibold text-[#0B192C] dark:text-slate-200 truncate">
                    {upcomingOnly
                      .slice(0, 4)
                      .map((w) => w.tokenNumber)
                      .join(' · ')}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
