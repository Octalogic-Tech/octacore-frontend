import { HOLIDAY_COLOURS } from './holiday-colours';
import { PROJECT_COLOURS } from './project-colours';

describe('HOLIDAY_COLOURS', () => {
  it('is a soft orange for a public holiday and a different soft tint for an optional one', () => {
    expect(HOLIDAY_COLOURS.public).toMatch(/^#[0-9a-f]{6}$/);
    expect(HOLIDAY_COLOURS.optional).toMatch(/^#[0-9a-f]{6}$/);
    expect(HOLIDAY_COLOURS.public).not.toBe(HOLIDAY_COLOURS.optional);
  });

  it('is soft: light enough that the navy text on it stays easy to read', () => {
    const lightness = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((at) =>
        parseInt(hex.slice(at, at + 2), 16)
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const colour of Object.values(HOLIDAY_COLOURS))
      expect(lightness(colour)).toBeGreaterThan(205);
  });

  it('keeps the tints apart from the project colours', () => {
    for (const colour of Object.values(HOLIDAY_COLOURS))
      expect(PROJECT_COLOURS).not.toContain(colour);
  });
});
