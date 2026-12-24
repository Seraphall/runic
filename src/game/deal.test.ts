import { describe, expect, it } from 'vitest';
import { botNames } from './deal';

describe('bot names', () => {
  it('never repeats at a table, whatever the people are called', () => {
    for (let i = 0; i < 200; i++) {
      const [person] = botNames(1);
      const names = [person!, ...botNames(3, [person!.toUpperCase()])];
      expect(new Set(names).size).toBe(4);
    }
  });
});
