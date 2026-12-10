import { projectRows } from '@/test/fixtures/projects';
import { projectRowsSchema } from '@/features/projects/schema';
import { HOLIDAY_COLOURS } from './holiday-colours';
import {
  APPROVED_OPACITY,
  HIGHLIGHT_OPACITY,
  NO_ACTIVE_PROJECT,
  approvedFill,
  highlightFill,
  OTHER_COLOUR,
  PROJECT_COLOURS,
  legendOf,
  legendKeyOf,
  projectCode,
  tint,
} from './project-colours';

const [website, mobile, legacy] = projectRowsSchema.parse(projectRows);
const active = (id: number, name: string, key = '') => ({
  ...website,
  id,
  name,
  key,
  projectStatus: 'active' as const,
});

describe('PROJECT_COLOURS', () => {
  it('is ten distinct lower-case six-digit colour codes', () => {
    expect(PROJECT_COLOURS).toHaveLength(10);
    expect(new Set(PROJECT_COLOURS).size).toBe(10);
    for (const colour of PROJECT_COLOURS)
      expect(colour).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('keeps the colour of "no active project" apart from every project colour', () => {
    expect(PROJECT_COLOURS).not.toContain(OTHER_COLOUR);
  });
});

describe('projectCode', () => {
  it('is the project key when it has one, and the first three letters of the name in capitals when not', () => {
    expect(projectCode({ key: 'WEB', name: 'Website' })).toBe('WEB');
    expect(projectCode({ key: '', name: 'Mobile app' })).toBe('MOB');
    expect(projectCode({ key: '', name: '  portal' })).toBe('POR');
    expect(projectCode({ key: '', name: 'ab' })).toBe('AB');
  });
});

describe('legendOf', () => {
  it('lists only the active projects, A to Z, leaving out those on hold or completed', () => {
    const legend = legendOf([
      mobile,
      active(4, 'Billing', 'BIL'),
      website,
      legacy,
    ]);
    expect(legend.map((entry) => entry.name)).toEqual(['Billing', 'Website']);
    expect(legend[1]).toMatchObject({ id: 1, code: 'WEB', key: '1' });
  });

  it('gives each active project its colour by its id, lowest first, so a new project never moves the others', () => {
    const before = legendOf([active(7, 'Zeta'), active(2, 'Alpha')]);
    const colourOf = (legend: ReturnType<typeof legendOf>, name: string) =>
      legend.find((entry) => entry.name === name)?.colour;
    expect(colourOf(before, 'Alpha')).toBe(PROJECT_COLOURS[0]);
    expect(colourOf(before, 'Zeta')).toBe(PROJECT_COLOURS[1]);
    const after = legendOf([
      active(7, 'Zeta'),
      active(2, 'Alpha'),
      active(9, 'New'),
    ]);
    expect(colourOf(after, 'Alpha')).toBe(PROJECT_COLOURS[0]);
    expect(colourOf(after, 'Zeta')).toBe(PROJECT_COLOURS[1]);
    expect(colourOf(after, 'New')).toBe(PROJECT_COLOURS[2]);
  });

  it('starts the colours again past ten projects (the code tells those apart)', () => {
    const many = Array.from({ length: 11 }, (_, index) =>
      active(index + 1, `Project ${index + 1}`)
    );
    const legend = legendOf(many);
    expect(legend.find((entry) => entry.id === 11)?.colour).toBe(
      PROJECT_COLOURS[0]
    );
  });

  it('is empty with no active project', () => {
    expect(legendOf([mobile, legacy])).toEqual([]);
    expect(legendOf([])).toEqual([]);
  });
});

describe('legendKeyOf', () => {
  const legend = legendOf([website, active(4, 'Billing')]);

  it('is the project id for an active project', () => {
    expect(legendKeyOf(1, legend)).toBe('1');
    expect(legendKeyOf(4, legend)).toBe('4');
  });

  it('is "no active project" for a leave with none, or on a project that is on hold, completed or gone', () => {
    expect(legendKeyOf(null, legend)).toBe(NO_ACTIVE_PROJECT);
    expect(legendKeyOf(2, legend)).toBe(NO_ACTIVE_PROJECT);
    expect(legendKeyOf(99, legend)).toBe(NO_ACTIVE_PROJECT);
  });
});

describe('tint', () => {
  it('writes a colour code as the same colour at an opacity, with an alpha byte', () => {
    expect(tint('#0072b2', 0.4)).toBe('#0072b266');
    expect(tint('#e69f00', 1)).toBe('#e69f00ff');
    expect(tint('#e69f00', 0)).toBe('#e69f0000');
  });
});

// WCAG contrast of one sRGB colour on another, to hold the fill of an approved leave to the text drawn on it.
const channel = (value: number) => {
  const unit = value / 255;
  return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
};
const rgbOf = (hex: string) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const luminance = ([r, g, b]: number[]) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const over = (colour: string, opacity: number, base: string) => {
  const top = rgbOf(colour);
  const under = rgbOf(base);
  return top.map((value, at) => value * opacity + under[at] * (1 - opacity));
};
const contrast = (a: number[], b: number[]) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

describe('approvedFill and highlightFill', () => {
  it('wash the card very lightly, and the project name more, so the name is what stands out', () => {
    expect(APPROVED_OPACITY).toBeGreaterThanOrEqual(0.1);
    expect(APPROVED_OPACITY).toBeLessThanOrEqual(0.2);
    expect(HIGHLIGHT_OPACITY).toBeGreaterThanOrEqual(0.3);
    expect(HIGHLIGHT_OPACITY).toBeGreaterThan(APPROVED_OPACITY * 2);
    expect(approvedFill(PROJECT_COLOURS[0])).toBe(
      tint(PROJECT_COLOURS[0], APPROVED_OPACITY)
    );
    expect(highlightFill(PROJECT_COLOURS[0])).toBe(
      tint(PROJECT_COLOURS[0], HIGHLIGHT_OPACITY)
    );
  });

  it('give the neutral grey more of itself: it is pale already, and a wash of it would not show', () => {
    expect(approvedFill(OTHER_COLOUR)).toBe(tint(OTHER_COLOUR, 0.5));
    expect(highlightFill(OTHER_COLOUR)).toBe(tint(OTHER_COLOUR, 1));
  });

  it('leave the text on them readable, on white, a shaded day and a holiday', () => {
    const navy = rgbOf('#0d3a5c');
    const days = [
      '#ffffff',
      '#e0e3e4',
      HOLIDAY_COLOURS.public,
      HOLIDAY_COLOURS.optional,
    ];
    const opacityOf = (fill: string) => parseInt(fill.slice(7), 16) / 255;
    for (const colour of [...PROJECT_COLOURS, OTHER_COLOUR])
      for (const day of days) {
        // The name's highlight and the card's wash both carry navy text.
        const name = over(colour, opacityOf(highlightFill(colour)), day);
        const card = over(colour, opacityOf(approvedFill(colour)), day);
        expect(
          contrast(navy, name),
          `name ${colour} over ${day}`
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(navy, card),
          `card ${colour} over ${day}`
        ).toBeGreaterThanOrEqual(4.5);
      }
  });
});
