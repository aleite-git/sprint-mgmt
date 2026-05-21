/**
 * ticket move <ID> <target> — Transfer a ticket between markdown files.
 * Target: backlog | groomed | current | delivered
 */

import { readFileSync, writeFileSync } from 'fs';
import { removeTicket, insertBacklogTicket, insertCurrentSprintTicket } from '../lib/md-writer.mjs';
import { findTicket, readFile } from '../lib/md-parser.mjs';
import { FILES, SCOPES } from '../lib/constants.mjs';

/**
 * @param {string} id - Ticket ID
 * @param {string} target - Target scope
 * @param {object} flags
 * @returns {string}
 */
export function ticketMove(id, target, flags = {}) {
  if (!SCOPES.includes(target)) {
    throw new Error(`Invalid target: ${target}. Use: ${SCOPES.join(', ')}`);
  }

  // Find ticket across all files
  const files = {};
  const filePaths = {};
  for (const scope of SCOPES) {
    const fp = flags[`${scope}File`] || FILES[scope];
    filePaths[scope] = fp;
    files[scope] = readFile(fp);
  }

  const ticket = findTicket(id, files);
  if (!ticket) {
    throw new Error(`Ticket ${id} not found in any file.`);
  }

  if (ticket.scope === target) {
    return `Ticket ${id} is already in ${target}.`;
  }

  // Remove from source — capture full multiline block (problem, scope, etc.)
  const sourceFile = filePaths[ticket.scope];
  const sourceContent = readFileSync(sourceFile, 'utf8');
  const { content: updatedSource, removed } = removeTicket(sourceContent, id);
  writeFileSync(sourceFile, updatedSource);

  // Add to target
  if (target === 'backlog') {
    // For backlog we still rebuild from scratch (preserves section + format)
    const targetContent = readFileSync(filePaths.backlog, 'utf8');
    const updated = insertBacklogTicket(targetContent, id, ticket.title, {
      section: flags.section || 'Development Tools',
      priority: ticket.priority,
      hours: ticket.hours || ticket.effort,
    });
    writeFileSync(filePaths.backlog, updated);
  } else if (target === 'current') {
    // Insert into the numbered Sprint Backlog list, preserving multiline detail
    const targetContent = readFileSync(filePaths.current, 'utf8');
    const updated = insertCurrentSprintTicket(targetContent, removed, ticket);
    writeFileSync(filePaths.current, updated);
  } else {
    // For groomed/delivered, append the full block at the end (better than
    // a one-liner; future improvement: insert into the proper sprint section)
    const targetFile = filePaths[target];
    const targetContent = readFileSync(targetFile, 'utf8');
    writeFileSync(targetFile, targetContent.replace(/\n*$/, '\n\n') + removed + '\n');
  }

  return `✓ ${id} moved from ${ticket.scope} → ${target}`;
}
