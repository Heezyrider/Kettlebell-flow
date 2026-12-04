import { describe, expect, it } from 'vitest';
import { formatTime, spokenDuration } from './storage';

describe('spokenDuration', () => {
  it('says minutes and seconds, never a clock time', () => {
    expect(spokenDuration(150)).toBe('2 minutes 30 seconds');
    expect(spokenDuration(120)).toBe('2 minutes');
    expect(spokenDuration(60)).toBe('1 minute');
    expect(spokenDuration(45)).toBe('45 seconds');
    expect(spokenDuration(61)).toBe('1 minute 1 second');
    expect(spokenDuration(0)).toBe('0 seconds');
  });

  it('leaves the on-screen clock format alone', () => {
    expect(formatTime(150)).toBe('2:30');
  });
});
