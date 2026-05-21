/**
 * sprint close — Finalize current sprint and append to BACKLOG-DELIVERED.md.
 * Also marks completed tickets in BACKLOG.md as done and re-tags the
 * matching sprint heading in BACKLOG-GROOMED.md from (GROOMED) → (DELIVERED).
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { parseCurrentSprint } from '../lib/md-parser.mjs';
import { appendDeliveredSprint, retagGroomedSprintAsDelivered, setSprintEndDateAndDuration, setSprintStatus } from '../lib/md-writer.mjs';
import { FILES } from '../lib/constants.mjs';

/**
 * Remove delivered tickets from BACKLOG.md entirely.
 * A ticket block starts with `- [ ] **ID**` or `- [x] **ID**` and includes
 * all indented continuation lines below it (sub-bullets, descriptions).
 * @param {string} content - BACKLOG.md content
 * @param {string[]} ticketIds - IDs of delivered tickets to remove
 * @returns {{ updated: string, removed: string[] }}
 */
function removeDeliveredFromBacklog(content, ticketIds) {
  const removed = [];
  const idSet = new Set(ticketIds.map(id => id.toUpperCase()));
  const lines = content.split('\n');
  const output = [];
  let skipping = false;

  for (let i = 0; i < lines.length; i++) {
    // Match ticket line: - [ ] **TICKET-ID** or - [x] **TICKET-ID**
    const match = lines[i].match(/^(\s*-\s+)\[[ x]\]\s+\*\*([A-Z][A-Z0-9]*-\d+[a-z]?(?:-P\d+)?)\*\*/i);
    if (match && idSet.has(match[2].toUpperCase())) {
      skipping = true;
      removed.push(match[2]);
      continue;
    }

    // If we're skipping, check if this line is a continuation (indented sub-bullet or blank)
    if (skipping) {
      // Continuation: indented line (starts with spaces/tabs then -) or blank line
      const isContinuation = /^\s{2,}/.test(lines[i]);
      const isBlank = lines[i].trim() === '';
      if (isContinuation) continue;
      // Blank line after ticket block — skip it too (cosmetic)
      if (isBlank) {
        skipping = false;
        continue;
      }
      // Non-indented, non-blank — stop skipping
      skipping = false;
    }

    output.push(lines[i]);
  }

  return { updated: output.join('\n'), removed };
}

/**
 * @param {object} flags
 * @returns {string}
 */
export function sprintClose(flags = {}) {
  const currentPath = flags.currentFile || FILES.current;
  const deliveredPath = flags.deliveredFile || FILES.delivered;
  const backlogPath = flags.backlogFile || FILES.backlog;
  const groomedPath = flags.groomedFile || FILES.groomed;
  const date = flags.date || new Date().toISOString().split('T')[0];

  const currentContent = readFileSync(currentPath, 'utf8');
  const sprint = parseCurrentSprint(currentContent);

  if (sprint.tickets.length === 0) {
    throw new Error('No tickets in current sprint.');
  }

  const incomplete = sprint.tickets.filter(t => !t.done);
  if (incomplete.length > 0 && !flags.force) {
    throw new Error(
      `Sprint has ${incomplete.length} incomplete ticket(s): ${incomplete.map(t => t.id).join(', ')}. Use --force to close anyway.`
    );
  }

  // Update current sprint status + fill in End Date + Duration (the latter
  // two were left as TBD prior to 2026-05-12).
  let updatedCurrent = setSprintStatus(currentContent, 'COMPLETE');
  updatedCurrent = setSprintEndDateAndDuration(updatedCurrent, date);
  writeFileSync(currentPath, updatedCurrent);

  // Append to delivered
  const deliveredContent = readFileSync(deliveredPath, 'utf8');
  const updatedDelivered = appendDeliveredSprint(deliveredContent, sprint, date);
  writeFileSync(deliveredPath, updatedDelivered);

  // Remove delivered tickets from BACKLOG.md (they live in BACKLOG-DELIVERED.md now)
  const doneIds = sprint.tickets.filter(t => t.done).map(t => t.id);
  let backlogNote = '';
  if (existsSync(backlogPath) && doneIds.length > 0) {
    const backlogContent = readFileSync(backlogPath, 'utf8');
    const { updated, removed } = removeDeliveredFromBacklog(backlogContent, doneIds);
    if (removed.length > 0) {
      writeFileSync(backlogPath, updated);
      backlogNote = ` (${removed.length} delivered ticket(s) removed from BACKLOG.md)`;
    }
  }

  // Re-tag the sprint heading in BACKLOG-GROOMED.md so the file reflects
  // post-close reality (Sprint <N> (GROOMED) → Sprint <N> (DELIVERED)).
  let groomedNote = '';
  if (existsSync(groomedPath)) {
    const groomedContent = readFileSync(groomedPath, 'utf8');
    const { content: updatedGroomed, retagged } = retagGroomedSprintAsDelivered(groomedContent, sprint.number);
    if (retagged) {
      writeFileSync(groomedPath, updatedGroomed);
      groomedNote = ` (BACKLOG-GROOMED.md re-tagged (GROOMED) → (DELIVERED))`;
    }
  }

  const done = sprint.tickets.filter(t => t.done).length;
  return `✓ Sprint ${sprint.number} closed (${done}/${sprint.tickets.length} tickets delivered)${backlogNote}${groomedNote}`;
}
