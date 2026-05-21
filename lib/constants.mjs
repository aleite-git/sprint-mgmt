import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { existsSync, readFileSync } from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ----------------------------------------------------------------------
// Path resolution for sprint-mgmt — works whether the tool is:
//
//   1. Installed at the project's own scripts/sprint-mgmt/ (legacy
//      in-repo pattern), OR
//   2. Installed globally / cloned standalone and invoked from any
//      project's directory, OR
//   3. Pointed at an arbitrary directory via env var.
//
// Resolution order (first match wins):
//   1. SPRINT_MGMT_PROJECT_ROOT env var (absolute path)
//   2. Nearest `.sprint-mgmt.config.json` walking up from
//      process.cwd() — its `projectRoot` key sets PROJECT_ROOT;
//      `files` key per-file overrides.
//   3. cwd, if it looks like a sprint-mgmt project (i.e. contains
//      at least one of the 4 default BACKLOG-* files). Lets the CLI
//      Just Work when invoked from a project root with no config.
//   4. Legacy fallback: 3-levels-up from this file. Preserves the
//      in-repo install convention (`<project>/scripts/sprint-mgmt/lib/`)
//      so existing setups keep working without changes.
// ----------------------------------------------------------------------

const DEFAULT_FILES = {
  backlog: 'BACKLOG.md',
  groomed: 'BACKLOG-GROOMED.md',
  current: 'CURRENT-SPRINT.md',
  delivered: 'BACKLOG-DELIVERED.md',
};

const CONFIG_FILENAME = '.sprint-mgmt.config.json';

/** Walk up from start dir looking for the config file. */
function findConfigFile(startDir) {
  let dir = startDir;
  for (let i = 0; i < 32; i++) {
    const candidate = resolve(dir, CONFIG_FILENAME);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

function readConfig(configPath) {
  try {
    return JSON.parse(readFileSync(configPath, 'utf-8'));
  } catch {
    return {};
  }
}

function looksLikeProjectRoot(dir) {
  return Object.values(DEFAULT_FILES).some((name) =>
    existsSync(resolve(dir, name)),
  );
}

function resolveProjectRoot() {
  // 1. Env override
  if (process.env.SPRINT_MGMT_PROJECT_ROOT) {
    return resolve(process.env.SPRINT_MGMT_PROJECT_ROOT);
  }

  // 2. Config file (walk up from cwd)
  const configPath = findConfigFile(process.cwd());
  if (configPath) {
    const config = readConfig(configPath);
    if (config.projectRoot) {
      return resolve(dirname(configPath), config.projectRoot);
    }
    return dirname(configPath);
  }

  // 3. cwd if it looks like a sprint-mgmt project
  if (looksLikeProjectRoot(process.cwd())) {
    return process.cwd();
  }

  // 4. Legacy fallback (in-repo install)
  return resolve(__dirname, '..', '..', '..');
}

function resolveFiles(projectRoot) {
  const configPath = findConfigFile(projectRoot);
  const config = configPath ? readConfig(configPath) : {};
  const overrides = (config && config.files) || {};

  const merged = { ...DEFAULT_FILES, ...overrides };
  return {
    backlog:   resolve(projectRoot, merged.backlog),
    groomed:   resolve(projectRoot, merged.groomed),
    current:   resolve(projectRoot, merged.current),
    delivered: resolve(projectRoot, merged.delivered),
  };
}

/** Project root (resolved via the 4-tier order above) */
export const PROJECT_ROOT = resolveProjectRoot();

/** Markdown file paths */
export const FILES = resolveFiles(PROJECT_ROOT);

/** Scope labels used in CLI commands */
export const SCOPES = ['backlog', 'groomed', 'current', 'delivered'];

/** Regex patterns for parsing markdown files */
export const PATTERNS = {
  /** Matches sprint header: # Sprint 30: Sprint Management Tooling */
  sprintHeader: /^#\s+Sprint\s+(\d+):\s+(.+)$/,

  /** Matches a ticket line (checkbox format):
   *  - [ ] **TICKET-ID** or - [x] **TICKET-ID** or 1. [ ] **TICKET-ID**
   *  Prefix is `[A-Z][A-Z0-9]*` so prefixes containing digits (e.g. I18N) parse
   *  correctly. The bare `[A-Z]+` form rejected I18N-013 silently.
   *  Optional middle segment `(?:-[A-Z][A-Z0-9]*)*` accepts subnamespaced IDs
   *  like `QUAL-C-051` and `BUG-C-061` without breaking single-segment IDs. */
  ticketLine: /^(\s*)(?:-|\d+\.)\s+\[([x ])\]\s+\*\*([A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*-\d+[a-z]?(?:-P\d+)?)\*\*\s*[-:–]\s*(.+)$/i,

  /** Matches completed ticket in delivered file:
   *  1. ✅ **TICKET-ID** - Title (Xh) - **PX** */
  deliveredTicket: /^(\s*)\d+\.\s+✅\s+\*\*([A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*-\d+[a-z]?(?:-P\d+)?)\*\*\s*[-–]\s*(.+)$/i,

  /** Matches status line:   - **Status:** IN PROGRESS */
  statusLine: /^\s+-\s+\*\*Status:\*\*\s*(.+)$/i,

  /** Matches effort:  **EFFORT: 10** */
  effortInline: /\*\*EFFORT:\s*(\d+)\*\*/i,

  /** Matches priority inline: **P1** or **PX** */
  priorityInline: /\*\*(P[0-3])\*\*/i,

  /** Matches hours: (Xh) or (X-Yh) or (X hours) */
  hoursInline: /\((\d+(?:-\d+)?)\s*h(?:ours?)?\)/i,

  /** Matches sprint metadata lines */
  sprintStatus: /^\*\*Status:\*\*\s*(.+)$/,
  sprintStartDate: /^\*\*Sprint Start Date:\*\*\s*(.+)$/,
  sprintEndDate: /^\*\*Sprint End Date:\*\*\s*(.+)$/,
  sprintPlanned: /^\*\*Total Planned:\*\*\s*(.+)$/,
  sprintTheme: /^\*\*Theme:\*\*\s*(.+)$/,

  /** Matches metrics table row: | **Actual** | 0h | */
  metricsRow: /^\|\s*\*\*(\w[\w\s]*)\*\*\s*\|\s*(.+?)\s*\|$/,

  /** Matches markdown section header: ## Section Name */
  sectionHeader: /^##\s+(.+)$/,

  /** Matches numbered section: ### 1. Category Name (Xh) */
  numberedSection: /^###\s+\d+\.\s+(.+)$/,

  /** Matches completed date:   - **Completed:** YYYY-MM-DD */
  completedDate: /^\s+-\s+\*\*Completed:\*\*\s*(.+)$/i,

  /** Matches branch line:   - **Branch:** feat/xxx */
  branchLine: /^\s+-\s+\*\*Branch:\*\*\s*(.+)$/i,
};
