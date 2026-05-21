/**
 * Surgical markdown editing operations.
 * Pure functions: take content strings + parameters, return modified strings.
 */

import { parseCurrentSprint, parseBacklog, parseDelivered } from './md-parser.mjs';
import { PATTERNS } from './constants.mjs';

/**
 * Replace a range of lines in content.
 * @param {string} content
 * @param {number} startLine - 0-indexed
 * @param {number} endLine - 0-indexed (inclusive)
 * @param {string[]} newLines - Replacement lines
 * @returns {string}
 */
export function replaceLines(content, startLine, endLine, newLines) {
  const lines = content.split('\n');
  lines.splice(startLine, endLine - startLine + 1, ...newLines);
  return lines.join('\n');
}

/**
 * Mark a ticket as done in CURRENT-SPRINT.md.
 * Updates: checkbox, status, adds completed date, updates metrics.
 * @param {string} content - CURRENT-SPRINT.md content
 * @param {string} ticketId
 * @param {object} opts
 * @param {string} [opts.actual] - Actual hours (e.g. "10h")
 * @param {string} [opts.date] - Completion date (default: today)
 * @returns {string} Updated content
 */
export function markTicketDone(content, ticketId, opts = {}) {
  const lines = content.split('\n');
  const date = opts.date || new Date().toISOString().split('T')[0];
  const upper = ticketId.toUpperCase();
  let ticketStartLine = -1;
  let ticketEndLine = -1;
  let statusLineIdx = -1;

  // Find the ticket line
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const match = trimmed.match(PATTERNS.ticketLine);
    if (match && match[3].toUpperCase() === upper) {
      ticketStartLine = i;
      // Change [ ] to [x]
      lines[i] = lines[i].replace(/\[\s\]/, '[x]');
      // Add ✅ if not present
      if (!lines[i].includes('✅')) {
        lines[i] = lines[i].trimEnd() + ' ✅';
      }

      // Scan sub-lines
      const indent = lines[i].match(/^(\s*)/)[1].length;
      for (let j = i + 1; j < lines.length; j++) {
        const subTrimmed = lines[j].trim();
        if (subTrimmed === '') {
          if (j + 1 < lines.length && lines[j + 1].trim() === '') break;
          continue;
        }
        const subIndent = lines[j].match(/^(\s*)/)[1].length;
        if (subIndent <= indent && subTrimmed !== '') break;
        ticketEndLine = j;

        if (subTrimmed.match(PATTERNS.statusLine)) {
          statusLineIdx = j;
        }
      }
      if (ticketEndLine === -1) ticketEndLine = i;
      break;
    }
  }

  if (ticketStartLine === -1) {
    throw new Error(`Ticket ${ticketId} not found in current sprint.`);
  }

  // Update status line
  const indent = '   ';
  if (statusLineIdx >= 0) {
    lines[statusLineIdx] = `${indent}- **Status:** ✅ COMPLETE - DEPLOYED`;
  }

  // Add completed date after status
  const insertIdx = statusLineIdx >= 0 ? statusLineIdx + 1 : ticketEndLine + 1;
  const newSubLines = [`${indent}- **Completed:** ${date}`];
  if (opts.actual) {
    newSubLines.push(`${indent}- **Actual:** ${opts.actual}`);
  }
  lines.splice(insertIdx, 0, ...newSubLines);

  // Update metrics table
  const result = updateMetrics(lines.join('\n'));
  return result;
}

/**
 * Recalculate and update the metrics table in CURRENT-SPRINT.md.
 * @param {string} content
 * @returns {string}
 */
export function updateMetrics(content) {
  const sprint = parseCurrentSprint(content);
  const total = sprint.tickets.length;
  const done = sprint.tickets.filter(t => t.done).length;
  const inProgress = sprint.tickets.filter(t => !t.done && t.status && t.status.toUpperCase().includes('PROGRESS')).length;
  const remaining = total - done;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  // Sum actual hours from completed tickets
  const actualSum = sprint.tickets.reduce((sum, t) => {
    if (t.done && t.actualHours) return sum + t.actualHours;
    return sum;
  }, 0);
  const actualStr = actualSum > 0 ? `${actualSum}h` : '0h';

  const lines = content.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const metricsMatch = trimmed.match(PATTERNS.metricsRow);
    if (metricsMatch) {
      const key = metricsMatch[1].trim().toLowerCase();
      if (key === 'actual') {
        lines[i] = lines[i].replace(/\|[^|]+\|$/, `| ${actualStr} |`);
      } else if (key === 'completed') {
        lines[i] = lines[i].replace(/\|[^|]+\|$/, `| ${done}/${total} tickets |`);
      } else if (key === 'in progress') {
        lines[i] = lines[i].replace(/\|[^|]+\|$/, `| ${inProgress} |`);
      } else if (key === 'remaining') {
        lines[i] = lines[i].replace(/\|[^|]+\|$/, `| ${remaining} |`);
      } else if (key === 'completion rate') {
        lines[i] = lines[i].replace(/\|[^|]+\|$/, `| ${pct}% |`);
      }
    }
  }

  // Update status if 100%
  if (done === total && total > 0) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].match(/^\*\*Status:\*\*/)) {
        lines[i] = '**Status:** COMPLETE';
        break;
      }
    }
  }

  return lines.join('\n');
}

/**
 * Insert a new ticket into BACKLOG.md under specified section.
 * @param {string} content - BACKLOG.md content
 * @param {string} ticketId
 * @param {string} title
 * @param {object} opts
 * @param {string} [opts.section] - Section name (e.g. "Development Tools")
 * @param {string} [opts.priority] - Priority (P0-P3)
 * @param {string} [opts.hours] - Estimated hours
 * @returns {string}
 */
export function insertBacklogTicket(content, ticketId, title, opts = {}) {
  const lines = content.split('\n');
  const section = opts.section || 'Development Tools';
  const priority = opts.priority || 'P3';
  const hours = opts.hours || 'TBD';
  const date = new Date().toISOString().split('T')[0];

  // Find the section
  let sectionLine = -1;
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].trim().match(PATTERNS.sectionHeader);
    if (match && match[1].trim() === section) {
      sectionLine = i;
      break;
    }
  }

  if (sectionLine === -1) {
    throw new Error(`Section "${section}" not found in BACKLOG.md`);
  }

  // Find last ticket in section (or next section boundary / ---)
  let insertAt = sectionLine + 1;
  for (let i = sectionLine + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.match(PATTERNS.sectionHeader) || trimmed === '---') {
      insertAt = i;
      break;
    }
    if (trimmed.match(PATTERNS.ticketLine)) {
      // Find end of this ticket's sub-items
      for (let j = i + 1; j < lines.length; j++) {
        const subTrimmed = lines[j].trim();
        if (subTrimmed === '' || subTrimmed.match(PATTERNS.ticketLine) || subTrimmed === '---' || subTrimmed.match(PATTERNS.sectionHeader)) {
          insertAt = j;
          break;
        }
      }
    }
  }

  const ticketLines = [
    '',
    `- [ ] **${ticketId}**: ${title} (${hours} hours)`,
    `  - **Priority:** ${priority}`,
    `  - **Created:** ${date}`,
  ];

  lines.splice(insertAt, 0, ...ticketLines);
  return lines.join('\n');
}

/**
 * Insert a ticket block into CURRENT-SPRINT.md's numbered Sprint Backlog list.
 *
 * Preserves the full multiline block (problem, scope, reproduction, etc.)
 * and rewrites the lead line to match the numbered-list format used by
 * CURRENT-SPRINT.md (`N. [ ] **ID** - Title - **PX** - **EFFORT: N**`).
 *
 * Falls back to appending below the last numbered item, before the `---`
 * separator that closes the Sprint Backlog section.
 *
 * @param {string} content - CURRENT-SPRINT.md content
 * @param {string} removedBlock - Multiline ticket block from removeTicket()
 * @param {object} ticket - Parsed ticket from findTicket()
 * @returns {string}
 */
export function insertCurrentSprintTicket(content, removedBlock, ticket) {
  const lines = content.split('\n');

  // Locate the Sprint Backlog section
  let backlogStart = -1;
  let backlogEnd = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === '## Sprint Backlog') {
      backlogStart = i;
      // End of section = first standalone `---` after backlogStart
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trim() === '---') {
          backlogEnd = j;
          break;
        }
      }
      break;
    }
  }

  if (backlogStart === -1 || backlogEnd === -1) {
    throw new Error('Sprint Backlog section not found in CURRENT-SPRINT.md');
  }

  // Find highest existing ticket number to assign next
  let maxNumber = 0;
  for (let i = backlogStart + 1; i < backlogEnd; i++) {
    const numMatch = lines[i].match(/^(\d+)\.\s+\[/);
    if (numMatch) {
      const n = parseInt(numMatch[1], 10);
      if (n > maxNumber) maxNumber = n;
    }
  }
  const nextNumber = maxNumber + 1;

  // Rewrite the first line of the removed block into numbered-list format.
  // Strip trailing `(N hours)` and any existing priority/effort markers from
  // the title so they don't end up duplicated alongside the canonical fields.
  const blockLines = removedBlock.split('\n');
  const firstLine = blockLines[0];
  const checkbox = firstLine.includes('[x]') ? '[x]' : '[ ]';
  const cleanTitle = (ticket.title || '')
    .replace(/\s*\(\d+(?:-\d+)?\s*h(?:ours?)?\)\s*$/i, '')
    .replace(/\s*-\s*\*\*P\d\*\*.*$/i, '')
    .replace(/\s*-\s*\*\*EFFORT:\s*\d+\*\*.*$/i, '')
    .trim();
  // Try to recover priority from sub-bullets if not parsed (BACKLOG bullets
  // often put it as `  - **Priority:** P1` rather than inline).
  let priorityValue = ticket.priority;
  if (!priorityValue) {
    for (const sub of blockLines.slice(1)) {
      const m = sub.match(/^\s+-\s+\*\*Priority:\*\*\s*(P[0-3])/i);
      if (m) { priorityValue = m[1]; break; }
    }
  }
  const priority = priorityValue ? ` - **${priorityValue}**` : '';
  const effort = ticket.hours
    ? ` - **EFFORT: ${ticket.hours}**`
    : ticket.effort
      ? ` - **EFFORT: ${ticket.effort}**`
      : '';
  const newFirstLine = `${nextNumber}. ${checkbox} **${ticket.id}** - ${cleanTitle}${priority}${effort}`;

  // Re-indent sub-bullets to 3 spaces (CURRENT-SPRINT.md convention) instead
  // of the 2 spaces used in BACKLOG.md. Skip Priority/Created fields — they're
  // now redundant (priority is in the lead line, sprint context implies date).
  const reindented = [newFirstLine];
  let originalIndent = null;
  for (let i = 1; i < blockLines.length; i++) {
    const sub = blockLines[i];
    if (sub.trim() === '') {
      reindented.push('');
      continue;
    }
    // Skip top-level Priority and Created sub-bullets — redundant in current sprint format
    if (/^\s+-\s+\*\*(Priority|Created):\*\*/i.test(sub)) {
      continue;
    }
    const m = sub.match(/^(\s*)/);
    if (originalIndent === null && m[1].length > 0) {
      originalIndent = m[1].length;
    }
    if (originalIndent !== null) {
      const stripped = sub.slice(originalIndent);
      const extraIndent = sub.length - sub.trimStart().length - originalIndent;
      reindented.push('   ' + ' '.repeat(Math.max(0, extraIndent)) + stripped.trimStart());
    } else {
      reindented.push(sub);
    }
  }

  // Ensure a `- **Status:** NOT STARTED` line exists right after the lead line
  const hasStatus = reindented.some(l => /^\s+-\s+\*\*Status:\*\*/.test(l));
  if (!hasStatus) {
    reindented.splice(1, 0, '   - **Status:** NOT STARTED');
  }

  // Strip trailing blank lines from the block to avoid double-blank gaps
  while (reindented.length > 0 && reindented[reindented.length - 1].trim() === '') {
    reindented.pop();
  }

  // Insert before the closing `---`, preceded by exactly one blank line
  const insertAt = backlogEnd;
  // Look back at the line before backlogEnd; if it's already blank, don't add another
  const prevBlank = insertAt > 0 && lines[insertAt - 1].trim() === '';
  const blockWithSpacing = prevBlank ? [...reindented, ''] : ['', ...reindented, ''];
  lines.splice(insertAt, 0, ...blockWithSpacing);

  return lines.join('\n');
}

/**
 * Remove a ticket from a file by ID.
 * @param {string} content
 * @param {string} ticketId
 * @returns {{ content: string, removed: string }} Updated content + removed text
 */
export function removeTicket(content, ticketId) {
  const lines = content.split('\n');
  const upper = ticketId.toUpperCase();

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const match = trimmed.match(PATTERNS.ticketLine);
    if (match && match[3].toUpperCase() === upper) {
      const indent = lines[i].match(/^(\s*)/)[1].length;
      let endLine = i;

      // Find end of ticket block
      for (let j = i + 1; j < lines.length; j++) {
        const subTrimmed = lines[j].trim();
        if (subTrimmed === '') {
          endLine = j;
          break;
        }
        const subIndent = lines[j].match(/^(\s*)/)[1].length;
        if (subIndent <= indent && subTrimmed !== '') break;
        endLine = j;
      }

      const removed = lines.slice(i, endLine + 1).join('\n');
      lines.splice(i, endLine - i + 1);
      return { content: lines.join('\n'), removed };
    }
  }

  throw new Error(`Ticket ${ticketId} not found.`);
}

/**
 * Set the sprint-level status field.
 * @param {string} content
 * @param {string} newStatus
 * @returns {string}
 */
export function setSprintStatus(content, newStatus) {
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].match(/^\*\*Status:\*\*/)) {
      lines[i] = `**Status:** ${newStatus}`;
      break;
    }
  }
  return lines.join('\n');
}

/**
 * Fill in Sprint End Date + Sprint Duration in CURRENT-SPRINT.md header.
 * Both fields ship as `TBD` from the sprint-start template and stayed that
 * way through close until 2026-05-12 — `sprint close` only touched
 * `**Status:**`. This helper closes that gap.
 *
 * Reads `**Sprint Start Date:**` from the same header to compute Duration
 * as a calendar-day count (e.g. `3d` for 2026-05-08 → 2026-05-11). If
 * Start Date is missing or unparseable, Duration is left as-is.
 *
 * Idempotent at the field level: rewrites whether the fields currently
 * say `TBD` or already have a value. Only meaningful at close time.
 * @param {string} content
 * @param {string} endDateIso - YYYY-MM-DD
 * @returns {string}
 */
export function setSprintEndDateAndDuration(content, endDateIso) {
  const lines = content.split('\n');

  let startDateIso = null;
  for (const line of lines) {
    const m = line.match(/^\*\*Sprint Start Date:\*\*\s*(\d{4}-\d{2}-\d{2})/);
    if (m) {
      startDateIso = m[1];
      break;
    }
  }

  let durationStr = null;
  if (startDateIso) {
    const start = Date.parse(startDateIso + 'T00:00:00Z');
    const end = Date.parse(endDateIso + 'T00:00:00Z');
    if (!isNaN(start) && !isNaN(end) && end >= start) {
      const days = Math.round((end - start) / 86400000);
      durationStr = `${days}d`;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].match(/^\*\*Sprint End Date:\*\*/)) {
      lines[i] = `**Sprint End Date:** ${endDateIso}`;
    } else if (durationStr && lines[i].match(/^\*\*Sprint Duration:\*\*/)) {
      lines[i] = `**Sprint Duration:** ${durationStr}`;
    }
  }
  return lines.join('\n');
}

/**
 * Re-tag a sprint heading in BACKLOG-GROOMED.md from (GROOMED) → (DELIVERED).
 * Matches the heading `## Sprint <N> (GROOMED) — …` and rewrites the tag in
 * place, leaving the rest of the line and the section body untouched. No-op
 * if the heading is missing or already tagged something other than (GROOMED).
 * @param {string} content
 * @param {number} sprintNumber
 * @returns {{ content: string, retagged: boolean }}
 */
export function retagGroomedSprintAsDelivered(content, sprintNumber) {
  const lines = content.split('\n');
  const pattern = new RegExp(`^(##\\s+Sprint\\s+${sprintNumber}\\s+)\\(GROOMED\\)(.*)$`);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(pattern);
    if (m) {
      lines[i] = `${m[1]}(DELIVERED)${m[2]}`;
      return { content: lines.join('\n'), retagged: true };
    }
  }
  return { content, retagged: false };
}

/**
 * Append a sprint section to BACKLOG-DELIVERED.md.
 * @param {string} content - BACKLOG-DELIVERED.md content
 * @param {object} sprint - Sprint data from parseCurrentSprint
 * @param {string} date - Completion date
 * @returns {string}
 */
export function appendDeliveredSprint(content, sprint, date) {
  const lines = content.split('\n');

  // Update totals in header
  const delivered = parseDelivered(content);
  const newSprintCount = delivered.totalSprints + 1;
  const newTicketCount = sprint.tickets.length;

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].match(/\*\*Total Sprints Completed:\*\*/)) {
      lines[i] = `**Total Sprints Completed:** ${newSprintCount} sprints`;
    }
  }

  // Build sprint section
  const sprintSection = [
    '',
    `## Sprint ${sprint.number}: ${sprint.title} ✅ COMPLETE`,
    '',
    `**Completed:** ${date}`,
    `**Status:** ✅ **COMPLETE** (${newTicketCount}/${newTicketCount} tickets delivered)`,
    '',
    `### Completed Items (Sprint ${sprint.number})`,
    '',
  ];

  sprint.tickets.forEach((t, idx) => {
    const effort = t.effort ? ` (${t.effort}h)` : '';
    const prio = t.priority ? ` - **${t.priority}**` : '';
    sprintSection.push(`${idx + 1}. ✅ **${t.id}** - ${t.title}${effort}${prio}`);
  });

  sprintSection.push('', '---');

  // Insert after the first --- (after header)
  let insertAt = -1;
  let dashCount = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      dashCount++;
      if (dashCount === 1) {
        insertAt = i + 1;
        break;
      }
    }
  }

  if (insertAt === -1) insertAt = lines.length;
  lines.splice(insertAt, 0, ...sprintSection);
  return lines.join('\n');
}
