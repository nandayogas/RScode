import { baseName, createFile, createFolder, normalizePath, parentPath, type ProjectState } from './fs';

export interface TerminalResult {
  state: ProjectState;
  cwd: string;
  output: string;
  clear?: boolean;
}

function resolve(cwd: string, input: string | undefined): string | null {
  if (!input || input === '.') return cwd;
  if (input === '/') return '';
  if (input === '..') return parentPath(cwd);
  if (input.startsWith('../')) return null;
  return normalizePath(cwd ? `${cwd}/${input}` : input);
}

export function runVirtualCommand(state: ProjectState, cwd: string, rawInput: string): TerminalResult {
  const input = rawInput.trim();
  if (!input) return { state, cwd, output: '' };
  const [command = '', ...args] = input.split(/\s+/);
  const arg = args.join(' ');

  switch (command) {
    case 'help':
      return { state, cwd, output: 'Perintah virtual: help, ls [folder], cd <folder|..|/>, pwd, cat <file>, echo <teks>, mkdir <folder>, touch <file>, clear\nIni terminal virtual di atas filesystem proyek, bukan shell Android.' };
    case 'pwd':
      return { state, cwd, output: `/${cwd}` };
    case 'clear':
      return { state, cwd, output: '', clear: true };
    case 'echo':
      return { state, cwd, output: arg };
    case 'ls': {
      const target = resolve(cwd, args[0]);
      if (target === null) return { state, cwd, output: 'ls: path tidak valid' };
      const prefix = target ? `${target}/` : '';
      const names = new Set<string>();
      for (const folder of state.folders) {
        if (folder.startsWith(prefix)) {
          const rest = folder.slice(prefix.length);
          if (rest && !rest.includes('/')) names.add(`${rest}/`);
        }
      }
      for (const file of Object.keys(state.files)) {
        if (file.startsWith(prefix)) {
          const rest = file.slice(prefix.length);
          if (rest && !rest.includes('/')) names.add(rest);
        }
      }
      return { state, cwd, output: [...names].sort().join('  ') || '(kosong)' };
    }
    case 'cd': {
      const target = resolve(cwd, args[0] ?? '/');
      if (target === null || (target !== '' && !state.folders.includes(target))) {
        return { state, cwd, output: `cd: folder tidak ditemukan: ${args[0] ?? ''}` };
      }
      return { state, cwd: target, output: '' };
    }
    case 'cat': {
      const target = resolve(cwd, args[0]);
      if (!target || state.files[target] === undefined) return { state, cwd, output: `cat: file tidak ditemukan: ${args[0] ?? ''}` };
      return { state, cwd, output: state.files[target] };
    }
    case 'mkdir': {
      const target = resolve(cwd, args[0]);
      if (!target) return { state, cwd, output: 'mkdir: path tidak valid' };
      const result = createFolder(state, target);
      return result.ok ? { state: result.state, cwd, output: `Folder dibuat: ${target}` } : { state, cwd, output: `mkdir: ${result.error}` };
    }
    case 'touch': {
      const target = resolve(cwd, args[0]);
      if (!target) return { state, cwd, output: 'touch: path tidak valid' };
      if (state.files[target] !== undefined) return { state, cwd, output: '' };
      const result = createFile(state, target, '');
      return result.ok ? { state: result.state, cwd, output: `File dibuat: ${baseName(target)}` } : { state, cwd, output: `touch: ${result.error}` };
    }
    default:
      return { state, cwd, output: `${command}: perintah tidak dikenal. Ketik "help".` };
  }
}
