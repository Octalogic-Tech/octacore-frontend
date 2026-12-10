import type { ProjectRow } from '@/features/projects/schema';

// The one exception to the app's brand palette (src/design-contract.test.ts holds it to this file): a colour for each
// project, so a project's people can be told apart on the leave calendar. Ten, chosen to stay apart for the common kinds
// of colour blindness (the Okabe-Ito set and a few from Tol's). They are only ever drawn as a mark, a bar or a swatch,
// never as text or a surface, and every mark is repeated in words by the project's code, so colour never carries the
// meaning alone.
export const PROJECT_COLOURS = [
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
] as const;

/** For leave on no project, or on one that is not active (on hold, completed, deleted): the brand's rule grey. */
export const OTHER_COLOUR = '#c4cdd2';

/** How much of its project's colour washes the card of an approved leave: very light, so a month of cards stays calm. */
export const APPROVED_OPACITY = 0.15;

/**
 * How much of its project's colour is behind the project's name on a card. The name is the one thing highlighted, so it
 * takes more than the card does: about the most the navy text on the darkest colours can take over a holiday's tint
 * (project-colours.test.ts holds every colour to the text staying readable).
 */
export const HIGHLIGHT_OPACITY = 0.35;

/**
 * A colour code (`#rrggbb`) as the same colour at an opacity, to lay over whatever is behind it: the code with an alpha
 * byte (`#rrggbbaa`), which the design contract allows where it bans the colour functions.
 */
export function tint(colour: string, opacity: number): string {
  const alpha = Math.round(opacity * 255)
    .toString(16)
    .padStart(2, '0');
  return `${colour}${alpha}`;
}

/**
 * What the card of an approved leave is washed with: a very light tint of its project's colour. The neutral grey of "no
 * active project" is pale already, so a tint of it would not show: it takes half of itself.
 */
export function approvedFill(colour: string): string {
  return tint(colour, colour === OTHER_COLOUR ? 0.5 : APPROVED_OPACITY);
}

/** What is behind a project's name on a card: the project's colour, strongest of the card's marks; the grey in full. */
export function highlightFill(colour: string): string {
  return tint(colour, colour === OTHER_COLOUR ? 1 : HIGHLIGHT_OPACITY);
}

/** The legend key of "no active project", beside the project ids. */
export const NO_ACTIVE_PROJECT = 'other';

export interface LegendEntry {
  /** What the filter holds for it: the project id as text. */
  key: string;
  id: number;
  name: string;
  /** What each of its people's marks says in words: the project's key, or the first three letters of its name. */
  code: string;
  colour: string;
}

/** The project's key (like WEB), or when it has none the first three letters of its name in capitals (MOB). */
export function projectCode(project: { key: string; name: string }): string {
  const key = project.key.trim();
  return key || project.name.trim().slice(0, 3).toUpperCase();
}

/**
 * The active projects, A to Z, each with its colour. A colour goes by the project's place among the active projects by
 * id, lowest first: a project added later takes the next one and never moves the others. Past ten the colours start
 * again, and the code tells those apart.
 */
export function legendOf(projects: readonly ProjectRow[]): LegendEntry[] {
  const active = projects.filter(
    (project) => project.projectStatus === 'active'
  );
  const colourOf = new Map(
    [...active]
      .sort((a, b) => a.id - b.id)
      .map((project, index) => [
        project.id,
        PROJECT_COLOURS[index % PROJECT_COLOURS.length],
      ])
  );
  return active
    .map((project) => ({
      key: String(project.id),
      id: project.id,
      name: project.name,
      code: projectCode(project),
      colour: colourOf.get(project.id) ?? OTHER_COLOUR,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Which legend entry a leave belongs to: its project's, or "no active project". */
export function legendKeyOf(
  projectId: number | null,
  legend: readonly LegendEntry[]
): string {
  return legend.some((entry) => entry.id === projectId)
    ? String(projectId)
    : NO_ACTIVE_PROJECT;
}
