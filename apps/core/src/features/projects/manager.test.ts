import { projectRows } from '@/test/fixtures/projects';
import {
  emptyProjectForm,
  projectRowsSchema,
  toProjectBody,
  toProjectFormValues,
  type ProjectFormValues,
} from './schema';

const [website, mobile] = projectRowsSchema.parse(projectRows);

const form = (over: Partial<ProjectFormValues> = {}): ProjectFormValues => ({
  ...emptyProjectForm,
  name: 'Hooli',
  projectType: 'product',
  billingType: 'retainer',
  ...over,
});

describe('a project’s manager', () => {
  it('reads the manager the service embeds, or none', () => {
    expect(website.managerId).toBe(1);
    expect(website.manager).toEqual({ id: 1, name: 'Ada Lovelace' });
    expect(mobile.managerId).toBeNull();
    expect(mobile.manager).toBeNull();
  });

  it('refuses a project that has lost its manager keys', () => {
    expect(
      projectRowsSchema.safeParse([{ ...projectRows[0], managerId: undefined }])
        .success
    ).toBe(false);
  });

  it('opens a new project with no manager, and an existing one on its manager', () => {
    expect(toProjectFormValues().managerId).toBe('');
    expect(toProjectFormValues(website).managerId).toBe('1');
    expect(toProjectFormValues(mobile).managerId).toBe('');
  });

  it('opens on no manager when the service no longer embeds the person', () => {
    const gone = projectRowsSchema.parse([
      { ...projectRows[0], managerId: 9, manager: null },
    ])[0];
    expect(toProjectFormValues(gone).managerId).toBe('');
  });

  it('sends the manager as a number, and none as null, which clears it', () => {
    expect(toProjectBody(form({ managerId: '7' })).managerId).toBe(7);
    expect(toProjectBody(form({ managerId: '' })).managerId).toBeNull();
  });
});
