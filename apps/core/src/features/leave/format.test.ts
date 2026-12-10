import { formatBalance, formatDays } from './format';

describe('formatDays', () => {
  it.each([
    [5, '5'],
    [1, '1'],
    [0.5, '0.5'],
    [2.5, '2.5'],
    [0, '0'],
  ])('writes %s days as %j', (days, text) => {
    expect(formatDays(days)).toBe(text);
  });
});

describe('formatBalance', () => {
  it.each([
    [2, '2.0'],
    [0.5, '0.5'],
    [0.75, '0.75'],
    [-1.5, '-1.5'],
    [-3, '-3.0'],
    [0, '0.0'],
    [-0.001, '0.0'],
  ])(
    'writes %s days as %j: one decimal, two when the rate needs them, never "-0.0"',
    (days, text) => {
      expect(formatBalance(days)).toBe(text);
    }
  );
});
