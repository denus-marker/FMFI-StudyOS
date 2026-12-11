import { Temporal } from '@js-temporal/polyfill';

export const TIMEZONE = 'Europe/Bratislava';
export type Disambiguation = 'reject' | 'earlier' | 'later';
export function localToUtc(
  value: string,
  disambiguation: Disambiguation = 'reject',
): string | null {
  if (!value) return null;
  const local = Temporal.PlainDateTime.from(value);
  const zoned = local.toZonedDateTime(TIMEZONE, { disambiguation });
  if (!zoned.toPlainDateTime().equals(local))
    throw new RangeError('Этого времени нет при переходе на летнее время. Выберите другое.');
  return zoned.toInstant().toString();
}
export function localTimeKind(value: string): 'valid' | 'ambiguous' | 'nonexistent' {
  if (!value) return 'valid';
  try {
    localToUtc(value);
    return 'valid';
  } catch {
    try {
      localToUtc(value, 'earlier');
      return 'ambiguous';
    } catch {
      return 'nonexistent';
    }
  }
}
export function utcToLocal(value: string | null): string {
  return value
    ? Temporal.Instant.from(value)
        .toZonedDateTimeISO(TIMEZONE)
        .toPlainDateTime()
        .toString({ smallestUnit: 'minute' })
    : '';
}
export function formatDate(value: string, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  }).format(new Date(value));
}
export function daysUntil(value: string, now = new Date()): number {
  const today = Temporal.Instant.from(now.toISOString()).toZonedDateTimeISO(TIMEZONE).toPlainDate();
  const due = Temporal.Instant.from(value).toZonedDateTimeISO(TIMEZONE).toPlainDate();
  return today.until(due, { largestUnit: 'day' }).days;
}
export function deadlineLabel(value: string | null, done = false, now = new Date()): string {
  if (!value) return 'Без срока';
  if (!done && new Date(value) < now) return 'Просрочено';
  const days = daysUntil(value, now);
  if (days === 0) return 'Сегодня';
  if (days === 1) return 'Завтра';
  if (days < 0) return `${Math.abs(days)} дн. назад`;
  return `Через ${days} дн.`;
}

// During the autumn clock change preserve the exact occurrence when editing a task.
export function occurrenceFor(value: string | null): Disambiguation {
  if (!value) return 'reject';
  const local = utcToLocal(value);
  try {
    localToUtc(local);
    return 'reject';
  } catch {
    return localToUtc(local, 'earlier') ===
      Temporal.Instant.from(value)
        .round({ smallestUnit: 'minute', roundingMode: 'floor' })
        .toString()
      ? 'earlier'
      : 'later';
  }
}
