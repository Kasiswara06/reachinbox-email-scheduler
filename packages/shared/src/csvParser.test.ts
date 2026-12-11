import { describe, expect, it } from 'vitest';
import { parseRecipientContent } from './csvParser.js';

describe('parseRecipientContent', () => {
  it('parses CSV with header, deduplicates, and rejects invalid emails', () => {
    const csv = [
      'name,email',
      'Alice,Alice@Example.com',
      'Bob,bob@example.com',
      'Alice Dup,alice@example.com',
      'Bad User,not-an-email',
      'Empty,',
    ].join('\n');

    const result = parseRecipientContent(csv);
    expect(result.validRecipients).toEqual([
      { email: 'alice@example.com', name: 'Alice' },
      { email: 'bob@example.com', name: 'Bob' },
    ]);
    expect(result.duplicateCount).toBe(1);
    expect(result.invalidEntries).toHaveLength(2);
    expect(result.totalProcessed).toBe(5);
  });

  it('parses TXT file with newline and comma separated emails', () => {
    const txt = 'user1@test.io, user2@test.io\nUSER1@TEST.IO\ninvalid@@test.io';
    const result = parseRecipientContent(txt);

    expect(result.validRecipients).toEqual([
      { email: 'user1@test.io' },
      { email: 'user2@test.io' },
    ]);
    expect(result.duplicateCount).toBe(1);
    expect(result.invalidEntries).toHaveLength(1);
  });
});
