import { describe, expect, it } from 'vitest';
import {
  daysUntil,
  deadlineLabel,
  localTimeKind,
  localToUtc,
  occurrenceFor,
  utcToLocal,
} from '../lib/dates';

describe('Europe/Bratislava calendar and DST', () => {
  it('keeps the first occurrence for deadlines with seconds instead of rounding into another minute', () => {
    expect(occurrenceFor('2026-10-25T00:30:45Z')).toBe('earlier');
    expect(occurrenceFor('2026-10-25T01:30:45Z')).toBe('later');
    expect(occurrenceFor('2026-10-25T00:59:59.999999Z')).toBe('earlier');
  });
  it('converts summer and winter times to UTC independently of the browser timezone', () => {
    expect(localToUtc('2026-07-10T09:30')).toBe('2026-07-10T07:30:00Z');
    expect(localToUtc('2026-12-10T09:30')).toBe('2026-12-10T08:30:00Z');
    expect(utcToLocal('2026-12-10T08:30:00Z')).toBe('2026-12-10T09:30');
  });
  it('rejects a nonexistent spring time, even with an explicit occurrence', () => {
    expect(localTimeKind('2026-03-29T02:30')).toBe('nonexistent');
    expect(() => localToUtc('2026-03-29T02:30')).toThrow();
    expect(() => localToUtc('2026-03-29T02:30', 'earlier')).toThrow();
  });
  it('requires an explicit autumn occurrence and preserves both on edit', () => {
    expect(localTimeKind('2026-10-25T02:30')).toBe('ambiguous');
    expect(() => localToUtc('2026-10-25T02:30')).toThrow();
    expect(localToUtc('2026-10-25T02:30', 'earlier')).toBe('2026-10-25T00:30:00Z');
    expect(localToUtc('2026-10-25T02:30', 'later')).toBe('2026-10-25T01:30:00Z');
    expect(occurrenceFor('2026-10-25T00:30:00Z')).toBe('earlier');
    expect(occurrenceFor('2026-10-25T01:30:00Z')).toBe('later');
  });
  it('counts calendar days across midnight and DST, not 24 hour periods', () => {
    const now = new Date('2026-10-24T21:30:00Z');
    expect(daysUntil('2026-10-25T00:30:00Z', now)).toBe(1);
    expect(deadlineLabel('2026-10-25T00:30:00Z', false, now)).toBe('Завтра');
    expect(deadlineLabel('2026-10-24T20:00:00Z', false, now)).toBe('Просрочено');
  });
  it('supports optional deadlines', () => {
    expect(localToUtc('')).toBeNull();
    expect(utcToLocal(null)).toBe('');
    expect(deadlineLabel(null)).toBe('Без срока');
  });
});
