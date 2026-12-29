import { describe, expect, it, vi } from 'vitest';
import { CommandRegistry, filterCommands, fuzzyScore, type Command } from './commands';

const commands: Command[] = [
  { id: 'file.new', title: 'File Baru', keywords: ['create', 'buat'], run: () => {} },
  { id: 'preview.open', title: 'Buka Preview', run: () => {} },
  { id: 'terminal.open', title: 'Buka Terminal Virtual', run: () => {} },
  { id: 'ai.open', title: 'Buka Panel AI', run: () => {} },
];

describe('fuzzyScore / filterCommands', () => {
  it('ranks prefix and exact matches first (success)', () => {
    expect(filterCommands(commands, 'buka p')[0]?.id).toBe('preview.open');
    expect(filterCommands(commands, 'File Baru')[0]?.id).toBe('file.new');
    expect(fuzzyScore('fb', 'File Baru')).not.toBeNull();
  });
  it('matches keywords and returns empty for no subsequence (failure)', () => {
    expect(filterCommands(commands, 'create')[0]?.id).toBe('file.new');
    expect(filterCommands(commands, 'zzzz')).toEqual([]);
    expect(fuzzyScore('xyz', 'File Baru')).toBeNull();
  });
  it('empty query returns all in order (edge)', () => {
    expect(filterCommands(commands, '  ').map((c) => c.id)).toEqual(commands.map((c) => c.id));
  });
});

describe('CommandRegistry', () => {
  it('registers, filters, executes (success)', () => {
    const registry = new CommandRegistry();
    const run = vi.fn();
    expect(registry.register({ id: 'x', title: 'X', run })).toBe(true);
    expect(registry.execute('x')).toBe(true);
    expect(run).toHaveBeenCalledOnce();
    expect(registry.filter('x')).toHaveLength(1);
  });
  it('rejects duplicate/invalid ids and unknown execution (failure/edge)', () => {
    const registry = new CommandRegistry();
    registry.register({ id: 'x', title: 'X', run: () => {} });
    expect(registry.register({ id: 'x', title: 'Lain', run: () => {} })).toBe(false);
    expect(registry.register({ id: ' ', title: 'Kosong', run: () => {} })).toBe(false);
    expect(registry.execute('tidak-ada')).toBe(false);
    expect(registry.unregister('x')).toBe(true);
    expect(registry.list()).toEqual([]);
  });
});
