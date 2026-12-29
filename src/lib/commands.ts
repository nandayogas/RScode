/**
 * Command palette registry + fuzzy ranking (Phase 2). Pure module.
 */

export interface Command {
  id: string;
  title: string;
  category?: string;
  keywords?: string[];
  shortcut?: string;
  run: () => void;
}

/**
 * Fuzzy subsequence score. Returns null when `query` is not a subsequence of
 * `text`. Higher is better: exact/prefix/word-start matches and consecutive
 * runs score more; gaps are penalised lightly.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const t = text.toLowerCase();
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - (t.length - q.length);
  let score = 0;
  let ti = 0;
  let previousMatched = false;
  for (const ch of q) {
    let found = -1;
    for (let i = ti; i < t.length; i += 1) {
      if (t[i] === ch) {
        found = i;
        break;
      }
    }
    if (found === -1) return null;
    if (previousMatched && found === ti) score += 15;
    if (found === 0 || /[\s\-_/]/.test(t[found - 1] ?? '')) score += 10;
    score += 1;
    score -= Math.min(found - ti, 5);
    previousMatched = true;
    ti = found + 1;
  }
  if (t.includes(q)) score += 50;
  return score;
}

function commandScore(query: string, command: Command): number | null {
  const candidates = [command.title, command.category ?? '', ...(command.keywords ?? [])];
  let best: number | null = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const score = fuzzyScore(query, candidate);
    if (score !== null && (best === null || score > best)) best = score;
  }
  return best;
}

/** Filter + rank commands for a palette query. Empty query returns all, in registration order. */
export function filterCommands(commands: Command[], query: string): Command[] {
  if (!query.trim()) return [...commands];
  return commands
    .map((command, index) => ({ command, index, score: commandScore(query, command) }))
    .filter((entry): entry is { command: Command; index: number; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.command);
}

export class CommandRegistry {
  private commands = new Map<string, Command>();

  /** Register a command. Returns false (and keeps the original) on duplicate id. */
  register(command: Command): boolean {
    if (!command.id.trim() || !command.title.trim()) return false;
    if (this.commands.has(command.id)) return false;
    this.commands.set(command.id, command);
    return true;
  }

  unregister(id: string): boolean {
    return this.commands.delete(id);
  }

  get(id: string): Command | undefined {
    return this.commands.get(id);
  }

  list(): Command[] {
    return [...this.commands.values()];
  }

  filter(query: string): Command[] {
    return filterCommands(this.list(), query);
  }

  /** Execute by id. Returns false when the id is unknown. */
  execute(id: string): boolean {
    const command = this.commands.get(id);
    if (!command) return false;
    command.run();
    return true;
  }
}
