import { dateText } from './DateInput.messages.ts';
import { addMonths, endOfMonth, quarterOf, startOfMonth } from './iso.ts';

export type DateRangeValue = { from: string | null; to: string | null };
export type DatePreset = { label: string; value: string };
export type DateRangePreset = { label: string; value: { from: string; to: string } };

/** "Heute", "Monatsende". */
export function defaultDatePresets(today: string): DatePreset[] {
  return [
    { label: dateText('today'), value: today },
    { label: dateText('monthEnd'), value: endOfMonth(today) },
  ];
}

/** "Dieser Monat", "Letzter Monat", "Dieses Quartal". */
export function defaultRangePresets(today: string): DateRangePreset[] {
  const last = addMonths(today, -1);
  return [
    { label: dateText('thisMonth'), value: { from: startOfMonth(today), to: endOfMonth(today) } },
    { label: dateText('lastMonth'), value: { from: startOfMonth(last), to: endOfMonth(last) } },
    { label: dateText('thisQuarter'), value: quarterOf(today) },
  ];
}
