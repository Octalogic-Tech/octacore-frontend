import { projectRows } from '@/test/fixtures/projects';
import { projectRowsSchema } from '@/features/projects/schema';
import {
  NO_ACTIVE_PROJECT,
  OTHER_COLOUR,
  PROJECT_COLOURS,
  legendOf,
  legendKeyOf,
  projectCode,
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
