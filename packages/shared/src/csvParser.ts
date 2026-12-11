import { MAX_RECIPIENTS_PER_BATCH, MAX_UPLOAD_BYTES } from './constants.js';
import type { CsvParseResult, ParsedRecipient } from './types.js';

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function parseCsvRow(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === ',' || ch === ';') && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function isValidEmailSyntax(email: string): boolean {
  if (!email || email.length > 320) return false;
  if (email.includes('..')) return false;
  return EMAIL_REGEX.test(email);
}

/**
 * Parses CSV or TXT lead lists into validated, deduplicated recipients.
 * Supports:
 * - CSV with headers (e.g., email,name or first_name,email)
 * - Headerless CSV (email[,name])
 * - Plain TXT files with one email per line or comma/semicolon-delimited emails
 */
export function parseRecipientContent(content: string): CsvParseResult {
  if (typeof content !== 'string') {
    throw new Error('File content must be a valid UTF-8 string');
  }

  const byteLength = new TextEncoder().encode(content).byteLength;
  if (byteLength > MAX_UPLOAD_BYTES) {
    throw new Error(`Upload exceeds maximum allowed size of ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB`);
  }

  const normalized = content.replace(/^\uFEFF/, '');
  const rawLines = normalized.split(/\r?\n/);

  const validRecipients: ParsedRecipient[] = [];
  const invalidEntries: Array<{ raw: string; reason: string; line: number }> = [];
  const seen = new Set<string>();
  let duplicateCount = 0;
  let totalProcessed = 0;

  let emailColIndex = -1;
  let nameColIndex = -1;
  let headerChecked = false;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const lineNum = idx + 1;
    const trimmedLine = rawLines[idx].trim();
    if (!trimmedLine) continue;

    const cells = parseCsvRow(trimmedLine);

    if (!headerChecked) {
      headerChecked = true;
      const lowerCells = cells.map((c) => c.toLowerCase().replace(/[^a-z0-9_]/g, ''));
      const foundEmailCol = lowerCells.findIndex((c) =>
        ['email', 'emailaddress', 'mail', 'recipient', 'e_mail'].includes(c),
      );
      if (foundEmailCol !== -1) {
        emailColIndex = foundEmailCol;
        nameColIndex = lowerCells.findIndex((c) =>
          ['name', 'fullname', 'firstname', 'contactname'].includes(c),
        );
        continue;
      }
      // Also skip generic header line like "email, name" if any cell equals "email"
    }

    // If header had an email column, extract from that column
    if (emailColIndex !== -1) {
      totalProcessed++;
      const rawEmail = (cells[emailColIndex] ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase();
      const rawName = nameColIndex !== -1 ? (cells[nameColIndex] ?? '').trim() : undefined;

      if (!rawEmail) {
        invalidEntries.push({ raw: trimmedLine, reason: 'Empty email column', line: lineNum });
        continue;
      }

      if (!isValidEmailSyntax(rawEmail)) {
        invalidEntries.push({ raw: rawEmail, reason: 'Invalid email syntax', line: lineNum });
        continue;
      }

      if (seen.has(rawEmail)) {
        duplicateCount++;
        continue;
      }

      if (validRecipients.length >= MAX_RECIPIENTS_PER_BATCH) {
        throw new Error(`Batch exceeds maximum of ${MAX_RECIPIENTS_PER_BATCH} unique recipients`);
      }

      seen.add(rawEmail);
      validRecipients.push(rawName ? { email: rawEmail, name: rawName } : { email: rawEmail });
      continue;
    }

    // Headerless mode: could be "email,name" or multiple emails separated by comma/semicolon in a TXT file
    // Heuristic: if first cell is a valid email and second cell doesn't contain '@' (likely a name), treat row as (email, name)
    if (cells.length === 2 && isValidEmailSyntax(cells[0].toLowerCase()) && !cells[1].includes('@')) {
      totalProcessed++;
      const email = cells[0].toLowerCase();
      const name = cells[1].trim() || undefined;
      if (seen.has(email)) {
        duplicateCount++;
      } else {
        if (validRecipients.length >= MAX_RECIPIENTS_PER_BATCH) {
          throw new Error(`Batch exceeds maximum of ${MAX_RECIPIENTS_PER_BATCH} unique recipients`);
        }
        seen.add(email);
        validRecipients.push(name ? { email, name } : { email });
      }
      continue;
    }

    // Otherwise check each cell (or whitespace-separated tokens if single cell)
    const tokens =
      cells.length === 1 && /\s+/.test(cells[0])
        ? cells[0].split(/\s+/).filter(Boolean)
        : cells.filter(Boolean);

    for (const token of tokens) {
      totalProcessed++;
      const candidate = token.trim().replace(/^<|>$/g, '').toLowerCase();
      if (!isValidEmailSyntax(candidate)) {
        invalidEntries.push({ raw: token, reason: 'Invalid email syntax', line: lineNum });
        continue;
      }
      if (seen.has(candidate)) {
        duplicateCount++;
        continue;
      }
      if (validRecipients.length >= MAX_RECIPIENTS_PER_BATCH) {
        throw new Error(`Batch exceeds maximum of ${MAX_RECIPIENTS_PER_BATCH} unique recipients`);
      }
      seen.add(candidate);
      validRecipients.push({ email: candidate });
    }
  }

  return {
    validRecipients,
    invalidEntries,
    duplicateCount,
    totalProcessed,
  };
}
