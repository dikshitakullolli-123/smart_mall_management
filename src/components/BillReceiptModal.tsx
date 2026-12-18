import React, { useEffect } from 'react';
import { Printer, Receipt, X } from 'lucide-react';
import { formatCurrency } from '../shared/cartLogic.ts';
import type { BillRecord } from '../shared/types.ts';
import { usePreferences } from './PreferencesContext.tsx';

interface BillReceiptModalProps {
  bill: BillRecord;
  onClose: () => void;
}

export const BillReceiptModal: React.FC<BillReceiptModalProps> = ({ bill, onClose }) => {
  const { t } = usePreferences();

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bill-receipt-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-700 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 space-y-5 text-slate-900 dark:text-slate-100"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-400 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
              <Receipt className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="bill-receipt-modal-title" className="text-lg font-bold text-[#0B192C] dark:text-white">
                {t('receiptDetailsTitle')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                {bill.billNumber}
                {bill.tokenNumber ? ` · ${bill.tokenNumber}` : ''} · {bill.trolleyNumber}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeModalBtn')}
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-[#13233A] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="space-y-1">
            <p className="text-slate-500 dark:text-slate-400">
              {t('customerLabel')}:{' '}
              <span className="font-semibold text-[#0B192C] dark:text-white">
                {bill.customerName} ({bill.customerCode})
              </span>
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              {t('thCounterStaff')}:{' '}
              <span className="font-semibold text-[#0B192C] dark:text-white">
                {bill.counterNumber} · {bill.shopkeeperName}
              </span>
            </p>
          </div>
          <div className="space-y-1 sm:text-right">
            <p className="text-slate-500 dark:text-slate-400">
              {t('paymentModeLabel')}{' '}
              <span className="font-semibold text-[#0B192C] dark:text-white">{bill.paymentMode}</span>
            </p>
            <p className="text-slate-500 dark:text-slate-400 tabular-nums">
              {new Date(bill.createdAt).toLocaleString()}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">{t('thProduct')}</th>
                <th className="py-2 pr-3">{t('thBarcode')}</th>
                <th className="py-2 pr-3 text-right">{t('thQty')}</th>
                <th className="py-2 pr-3 text-right">{t('thUnitPrice')}</th>
                <th className="py-2 text-right">{t('thLineTotal')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {bill.items.map((item, idx) => (
                <tr key={`${bill.id}-${item.productId}-${idx}`}>
                  <td className="py-2.5 pr-3 font-medium text-[#0B192C] dark:text-white">{item.productName}</td>
                  <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400">{item.barcode}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{item.quantity}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{formatCurrency(item.unitPrice)}</td>
                  <td className="py-2.5 text-right font-semibold tabular-nums">{formatCurrency(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('savedToHistoryNote')}</p>
          <div className="text-right space-y-1 text-sm">
            <p className="text-slate-600 dark:text-slate-300 tabular-nums">
              {t('subtotal')}: {formatCurrency(bill.subtotal)}
            </p>
            <p className="text-slate-600 dark:text-slate-300 tabular-nums">
              {t('tax5Label')}: {formatCurrency(bill.taxAmount)}
            </p>
            <p className="text-lg font-extrabold text-blue-700 dark:text-sky-400 tabular-nums">
              {t('totalPaid')}: {formatCurrency(bill.totalAmount)}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B192C] dark:text-white bg-slate-100 dark:bg-[#16263D] hover:bg-slate-200 dark:hover:bg-[#1E3352] border border-slate-200 dark:border-slate-700 rounded-xl"
          >
            <Printer className="w-3.5 h-3.5" />
            {t('printBill')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl"
          >
            {t('closeModalBtn')}
          </button>
        </div>
      </div>
    </div>
  );
};
