// The second exception to the app's brand palette (src/design-contract.test.ts holds these to this file): a soft tint for
// the whole day box of a holiday on the leave calendar, so a project manager sees at a glance which days people are
// off and which they may take. Public is a soft orange; optional is a soft violet. Both are light, so the navy text on
// them stays easy to read, and each is repeated in words (the holiday's name, the word "optional", the key).
export const HOLIDAY_COLOURS = {
  public: '#fde4cc',
  optional: '#e6def4',
} as const;
