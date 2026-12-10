import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = __dirname;

const PALETTE = [
  '#f2f2f0',
  '#0d3a5c',
  '#0a2f4b',
  '#3f627d',
  '#4d6e85',
  '#c4cdd2',
  '#e0e3e4',
  '#60e4cf',
  '#ffffff',
  '#c2ced6',
  '#2f5672',
];

// The exceptions to the brand palette, asked for by the owner: colours that mean something on the leave calendar.
// Each is written in one file and nowhere else, and each is repeated in words, so colour never carries the meaning
// alone. Ten project colours, drawn only as a bar or a swatch so a project's people can be told apart; and two soft
// tints for the day box of a public and an optional holiday.
const MARK_COLOURS: Record<string, string[]> = {
  'features/leave/project-colours.ts': [
    '#0072b2',
    '#e69f00',
    '#009e73',
    '#cc79a7',
    '#d55e00',
    '#56b4e9',
    '#882255',
    '#332288',
    '#999933',
    '#117733',
  ],
  'features/leave/holiday-colours.ts': ['#fde4cc', '#e6def4'],
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name)
      ? [path]
      : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({
  path,
  text: readFileSync(path, 'utf8'),
}));
const code = files.filter((f) => /\.tsx?$/.test(f.path));
const css = files.filter((f) => f.path.endsWith('.css'));

describe('design contract', () => {
  it('uses no icon set but Lucide (react-icons/lu), and no legacy UI libraries', () => {
    const banned =
      /from ['"](lucide-react|react-icons\/(?!lu['"/])[^'"]*|@mui\/[^'"]*|@emotion\/[^'"]*|styled-components|formik|yup)['"]/;
    expect(banned.test("from 'react-icons/fa'")).toBe(true);
    expect(banned.test("from 'react-icons/lu'")).toBe(false);
    expect(code.filter((f) => banned.test(f.text)).map((f) => f.path)).toEqual(
      []
    );
  });

  it('rounds no corners', () => {
    const rounded = /(?<![\w-])rounded(?!-none\b)(?:-[\w/[\]]+)?(?![\w])/;
    expect(code.filter((f) => rounded.test(f.text)).map((f) => f.path)).toEqual(
      []
    );
  });

  it('casts no shadows apart from the button seam', () => {
    const hits = code
      .flatMap((f) =>
        (f.text.match(/(?<![\w-])shadow(?:-[^\s'"`]+)?(?![\w])/g) ?? []).map(
          (m) => `${f.path}: ${m}`
        )
      )
      .filter((hit) => !hit.includes('shadow-[inset_1px_0_0'));
    expect(hits).toEqual([]);
  });

  it('uses no CSS box-shadow or gradients', () => {
    expect(
      css.filter((f) => /box-shadow|gradient\(/.test(f.text)).map((f) => f.path)
    ).toEqual([]);
  });

  it('uses no red, rose or pink colour utilities', () => {
    const red =
      /(?<![\w-])(?:bg|text|border|ring|outline|fill|stroke|decoration)-(?:red|rose|pink)-\d/;
    expect(code.filter((f) => red.test(f.text)).map((f) => f.path)).toEqual([]);
  });

  it('defines the whole brand palette and a zero radius', () => {
    const styles = css
      .map((f) => f.text)
      .join('\n')
      .toLowerCase();
    for (const hex of PALETTE) expect(styles).toContain(hex);
    expect(styles).toContain('--radius: 0px');
  });

  it('uses no colour outside the brand palette, except the calendar marks in their own files', () => {
    const stray = [...code, ...css].flatMap((f) =>
      (f.text.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [])
        .filter((hex) => !PALETTE.includes(hex.toLowerCase()))
        .filter(
          (hex) =>
            !Object.entries(MARK_COLOURS).some(
              ([file, allowed]) =>
                f.path.endsWith(file) && allowed.includes(hex.toLowerCase())
            )
        )
        .map((hex) => `${f.path}: ${hex}`)
    );
    expect(stray).toEqual([]);
  });

  it('keeps those colours to their files and to the calendar that draws them', () => {
    const users = code
      .filter((f) =>
        /project-colours|holiday-colours|PROJECT_COLOURS|OTHER_COLOUR|HOLIDAY_COLOURS/.test(
          f.text
        )
      )
      .map((f) => f.path.replace(`${SRC}/`, ''))
      .sort();
    expect(users).toEqual([
      'features/leave/holiday-colours.ts',
      'features/leave/leave-calendar.tsx',
      'features/leave/project-colours.ts',
    ]);
  });
});

describe('design contract: the palette cannot be bypassed', () => {
  const styles = css.map((f) => f.text).join('\n');
  const defaultPaletteUtility =
    /(?<![\w-])(?:bg|text|border|ring|outline|fill|stroke|decoration|divide|placeholder|caret|accent|from|via|to)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|white|black)(?![\w-])/;

  it('removes the default Tailwind palette, so an unknown colour class cannot compile', () => {
    expect(styles).toMatch(/--color-\*:\s*initial/);
  });

  it('uses no default-palette colour utilities (and the check catches them)', () => {
    expect(defaultPaletteUtility.test('bg-gray-100')).toBe(true);
    expect(defaultPaletteUtility.test('text-white')).toBe(true);
    expect(
      defaultPaletteUtility.test('bg-navy text-teal text-on-navy border-rule')
    ).toBe(false);
    expect(
      code.filter((f) => defaultPaletteUtility.test(f.text)).map((f) => f.path)
    ).toEqual([]);
  });

  it('writes no colour functions other than the scrim and the button seam', () => {
    const functions = [...code, ...css]
      .flatMap(
        (f) =>
          f.text.match(
            /(?<![a-z])(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\([^)]*\)/g
          ) ?? []
      )
      .map((value) => value.replace(/[\s_]/g, ''))
      .sort();
    expect(functions).toEqual(['rgb(255255255/0.08)', 'rgb(31729/0.45)']);
  });

  it('declares no border-radius in CSS', () => {
    expect(/border-radius\s*:\s*(?!0\b)/.test(styles)).toBe(false);
  });
});
