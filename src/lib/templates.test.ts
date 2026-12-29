import { describe, expect, it } from 'vitest';
import { defaultProject, isValidProjectState } from './fs';
import { TEMPLATES, applyTemplateToProject, createProjectFromTemplate } from './templates';

describe('templates', () => {
  it('creates valid projects for every template (success)', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(['blank-web', 'todo-app', 'markdown-notes']);
    for (const template of TEMPLATES) {
      const project = createProjectFromTemplate(template.id, 'punyaku');
      expect(project?.name).toBe('punyaku');
      expect(isValidProjectState(project)).toBe(true);
      expect(Object.keys(project?.files ?? {}).length).toBeGreaterThan(0);
    }
    expect(createProjectFromTemplate('markdown-notes')?.folders).toContain('jurnal');
  });
  it('unknown template fails cleanly (failure)', () => {
    expect(createProjectFromTemplate('tidak-ada')).toBeNull();
    expect(applyTemplateToProject(defaultProject(), 'tidak-ada', 'x').ok).toBe(false);
    expect(applyTemplateToProject(defaultProject(), 'blank-web', '../evil').ok).toBe(false);
  });
  it('applying under a prefix never overwrites existing files (edge)', () => {
    const base = defaultProject();
    const applied = applyTemplateToProject(base, 'todo-app', 'contoh/todo');
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.state.files['contoh/todo/index.html']).toContain('Todo');
    expect(applied.state.files['index.html']).toBe(base.files['index.html']);
    // Second apply to the same prefix collides and changes nothing.
    const again = applyTemplateToProject(applied.state, 'todo-app', 'contoh/todo');
    expect(again.ok).toBe(false);
  });
});
