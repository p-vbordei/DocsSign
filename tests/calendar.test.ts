import { describe, it, expect } from 'bun:test';
import { CalendarService, type IcsCalendarOptions } from '../src/services/calendar';

// ============================================================================
// RFC 5545 Validation Helper
// ============================================================================

/**
 * Validates strict RFC 5545 syntax:
 * 1. CRLF line endings throughout.
 * 2. Every raw line <= 75 UTF-8 octets.
 * 3. Unfolds lines (continuation lines starting with space or tab).
 * 4. Extracts properties into a key-value multimap.
 */
function parseAndValidateIcs(icsContent: string) {
  // Check CRLF line breaks
  expect(icsContent).toContain('\r\n');
  const rawLines = icsContent.split('\r\n');

  // Verify no raw line exceeds 75 UTF-8 octets (RFC 5545 §3.1)
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (line.length === 0 && i === rawLines.length - 1) continue; // Trailing empty line is valid
    const octetLength = Buffer.byteLength(line, 'utf-8');
    expect(octetLength).toBeLessThanOrEqual(75);
  }

  // Unfold lines: continuation lines start with space or tab
  const unfolded: string[] = [];
  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      unfolded.push(line);
    }
  }

  // Extract properties
  const properties = new Map<string, string[]>();
  for (const line of unfolded) {
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim();
      const val = line.slice(colonIdx + 1).trim();
      const existing = properties.get(key) || [];
      existing.push(val);
      properties.set(key, existing);
    }
  }

  return { rawLines, unfolded, properties };
}

// ============================================================================
// Master Unit Test Suite: CalendarService
// ============================================================================

describe('CalendarService Subsystem - RFC 5545 Compliance Suite', () => {

  // --------------------------------------------------------------------------
  // 1. Date-Time Formatting (CalendarService.formatIcsUtc)
  // --------------------------------------------------------------------------
  describe('1. Date-Time Formatting (formatIcsUtc)', () => {
    it('formats standard UTC ISO dates into canonical YYYYMMDDTHHMMSSZ', () => {
      const d1 = new Date('2026-10-15T14:30:45.000Z');
      expect(CalendarService.formatIcsUtc(d1)).toBe('20261015T143045Z');

      const d2 = new Date('2026-01-01T00:00:00.000Z');
      expect(CalendarService.formatIcsUtc(d2)).toBe('20260101T000000Z');
    });

    it('correctly zero-pads single-digit month, day, hour, minute, and second', () => {
      const d1 = new Date('2026-04-05T06:07:08.000Z');
      expect(CalendarService.formatIcsUtc(d1)).toBe('20260405T060708Z');

      const d2 = new Date('2026-09-09T09:09:09.000Z');
      expect(CalendarService.formatIcsUtc(d2)).toBe('20260909T090909Z');
    });

    it('handles leap year date boundaries (Feb 29)', () => {
      // Leap day on leap year 2028
      const leapDay = new Date('2028-02-29T23:59:59.000Z');
      expect(CalendarService.formatIcsUtc(leapDay)).toBe('20280229T235959Z');

      const leapDayStart = new Date('2028-02-29T00:00:00.000Z');
      expect(CalendarService.formatIcsUtc(leapDayStart)).toBe('20280229T000000Z');

      // Non-leap year Feb 28
      const nonLeapDay = new Date('2027-02-28T23:59:59.000Z');
      expect(CalendarService.formatIcsUtc(nonLeapDay)).toBe('20270228T235959Z');
    });

    it('handles year-end and year-start transitions', () => {
      const yearEnd = new Date('2026-12-31T23:59:59.000Z');
      expect(CalendarService.formatIcsUtc(yearEnd)).toBe('20261231T235959Z');

      const yearStart = new Date('2027-01-01T00:00:00.000Z');
      expect(CalendarService.formatIcsUtc(yearStart)).toBe('20270101T000000Z');
    });

    it('converts non-UTC localized time zones to exact UTC instant', () => {
      // 16:30:45 in UTC+2 is 14:30:45 UTC
      const withPlusOffset = new Date('2026-10-15T16:30:45+02:00');
      expect(CalendarService.formatIcsUtc(withPlusOffset)).toBe('20261015T143045Z');

      // 09:30:45 in UTC-5 is 14:30:45 UTC
      const withMinusOffset = new Date('2026-10-15T09:30:45-05:00');
      expect(CalendarService.formatIcsUtc(withMinusOffset)).toBe('20261015T143045Z');
    });

    it('omits sub-second milliseconds cleanly without fractional values', () => {
      const withMs1 = new Date('2026-10-15T14:30:45.999Z');
      expect(CalendarService.formatIcsUtc(withMs1)).toBe('20261015T143045Z');

      const withMs2 = new Date('2026-10-15T14:30:45.001Z');
      expect(CalendarService.formatIcsUtc(withMs2)).toBe('20261015T143045Z');
    });

    it('handles Unix epoch and far future dates', () => {
      const epoch = new Date('1970-01-01T00:00:00.000Z');
      expect(CalendarService.formatIcsUtc(epoch)).toBe('19700101T000000Z');

      const future = new Date('2099-12-31T23:59:59.000Z');
      expect(CalendarService.formatIcsUtc(future)).toBe('20991231T235959Z');
    });

    it('strictly satisfies RFC 5545 DATE-TIME regex pattern', () => {
      const rfc5545Regex = /^\d{4}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3])[0-5]\d[0-5]\dZ$/;
      const formatted = CalendarService.formatIcsUtc(new Date());
      expect(formatted).toMatch(rfc5545Regex);
    });

    it('throws RangeError on invalid Date input', () => {
      expect(() => CalendarService.formatIcsUtc(new Date('invalid'))).toThrow(RangeError);
      expect(() => CalendarService.formatIcsUtc({} as any)).toThrow(RangeError);
    });
  });

  // --------------------------------------------------------------------------
  // 2. Text Property Escaping (CalendarService.escapeIcsText & unescapeIcsText)
  // --------------------------------------------------------------------------
  describe('2. Text Property Escaping (escapeIcsText)', () => {
    it('escapes semicolons with backslash (\\;)', () => {
      expect(CalendarService.escapeIcsText('Services; LLC')).toBe('Services\\; LLC');
      expect(CalendarService.escapeIcsText('A;B;C')).toBe('A\\;B\\;C');
    });

    it('escapes commas with backslash (\\,)', () => {
      expect(CalendarService.escapeIcsText('Boston, MA')).toBe('Boston\\, MA');
      expect(CalendarService.escapeIcsText('1,2,3')).toBe('1\\,2\\,3');
    });

    it('escapes backslashes with double backslash (\\\\)', () => {
      expect(CalendarService.escapeIcsText('C:\\Documents')).toBe('C:\\\\Documents');
      expect(CalendarService.escapeIcsText('\\')).toBe('\\\\');
    });

    it('converts LF and CRLF newlines to literal \\n and strips bare carriage returns', () => {
      expect(CalendarService.escapeIcsText('Line 1\nLine 2')).toBe('Line 1\\nLine 2');
      expect(CalendarService.escapeIcsText('Line 1\r\nLine 2')).toBe('Line 1\\nLine 2');
      expect(CalendarService.escapeIcsText('Line 1\rLine 2')).toBe('Line 1Line 2');
    });

    it('enforces correct replacement order preventing double escaping', () => {
      const complex = 'Path\\\\with\\semicolon; and, comma, and\r\nnewlines';
      const escaped = CalendarService.escapeIcsText(complex);

      expect(escaped).toContain('\\\\\\\\'); // \\ -> \\\\
      expect(escaped).toContain('\\;');
      expect(escaped).toContain('\\,');
      expect(escaped).toContain('\\n');
      expect(escaped).not.toContain('\r');
      expect(escaped).toBe('Path\\\\\\\\with\\\\semicolon\\; and\\, comma\\, and\\nnewlines');
    });

    it('preserves non-special punctuation (colons, quotes, hyphens)', () => {
      expect(CalendarService.escapeIcsText('Please Sign: Document #45')).toBe('Please Sign: Document #45');
      expect(CalendarService.escapeIcsText('"Important Agreement"')).toBe('"Important Agreement"');
      expect(CalendarService.escapeIcsText('user-id_test@domain.com')).toBe('user-id_test@domain.com');
    });

    it('preserves international UTF-8 characters without corruption', () => {
      // Romanian diacritics
      const ro = 'Contract de colaborare; Vă rugăm să semnați, mulțumim!\nDată: 15 Oct';
      const escapedRo = CalendarService.escapeIcsText(ro);
      expect(escapedRo).toContain('Vă rugăm să semnați\\, mulțumim!\\nDată: 15 Oct');
      expect(escapedRo).toContain('\\;');

      // Cyrillic
      const ru = 'Договор; пожалуйста, подпишите\nСрок: 7 дней';
      const escapedRu = CalendarService.escapeIcsText(ru);
      expect(escapedRu).toContain('Договор\\; пожалуйста\\, подпишите\\nСрок: 7 дней');

      // East Asian
      const ja = '契約書; ご確認をお願いします、よろしくお願いいたします';
      const escapedJa = CalendarService.escapeIcsText(ja);
      expect(escapedJa).toContain('契約書\\; ご確認をお願いします、よろしくお願いいたします');

      // Emojis
      const emoji = '✍️ Please sign: Document 📄, urgent!';
      const escapedEmoji = CalendarService.escapeIcsText(emoji);
      expect(escapedEmoji).toContain('✍️ Please sign: Document 📄\\, urgent!');
    });

    it('handles empty string and whitespace-only edge cases', () => {
      expect(CalendarService.escapeIcsText('')).toBe('');
      expect(CalendarService.escapeIcsText('   ')).toBe('   ');
      expect(CalendarService.escapeIcsText('\n')).toBe('\\n');
      expect(CalendarService.escapeIcsText(null)).toBe('');
      expect(CalendarService.escapeIcsText(undefined)).toBe('');
    });

    it('escapes complex signing ceremony URLs containing query delimiters', () => {
      const url = 'https://docssign.pages.dev/sign/tok_123?ref=mail,source=sec;type=pdf';
      const escaped = CalendarService.escapeIcsText(url);
      expect(escaped).toBe('https://docssign.pages.dev/sign/tok_123?ref=mail\\,source=sec\\;type=pdf');
    });

    it('unescapeIcsText accurately reverses escaped characters', () => {
      const original = 'Test with \\ backslash, ; semicolon, and , comma\nand newline';
      const escaped = CalendarService.escapeIcsText(original);
      const unescaped = CalendarService.unescapeIcsText(escaped);
      expect(unescaped).toBe(original);
      expect(CalendarService.unescapeIcsText('')).toBe('');
      expect(CalendarService.unescapeIcsText(null)).toBe('');
    });
  });

  // --------------------------------------------------------------------------
  // 3. RFC 5545 75-Octet Line Folding (CalendarService.foldIcsLine)
  // --------------------------------------------------------------------------
  describe('3. RFC 5545 75-Octet Line Folding (foldIcsLine)', () => {
    it('leaves lines under or equal to 75 octets untouched', () => {
      const shortLine = 'SUMMARY:Please sign agreement';
      expect(CalendarService.foldIcsLine(shortLine)).toBe(shortLine);

      // Exactly 75 ASCII characters
      const exact75 = 'A'.repeat(75);
      expect(Buffer.byteLength(exact75, 'utf-8')).toBe(75);
      expect(CalendarService.foldIcsLine(exact75)).toBe(exact75);
    });

    it('folds 76-octet ASCII line into 2 lines with CRLF space (\\r\\n )', () => {
      const line76 = 'A'.repeat(76);
      const folded = CalendarService.foldIcsLine(line76);

      expect(folded).toContain('\r\n ');
      const parts = folded.split('\r\n');
      expect(parts.length).toBe(2);
      expect(parts[0]).toBe('A'.repeat(75));
      expect(parts[1]).toBe(' A'); // Leading space + remaining 1 char
      expect(Buffer.byteLength(parts[0], 'utf-8')).toBe(75);
      expect(Buffer.byteLength(parts[1], 'utf-8')).toBe(2);
    });

    it('folds 100-character line at octet 75 with continuation space', () => {
      const longLine = 'DESCRIPTION:' + 'A'.repeat(88); // 12 + 88 = 100 chars
      const folded = CalendarService.foldIcsLine(longLine);

      expect(folded).toContain('\r\n ');
      const lines = folded.split('\r\n');
      expect(lines.length).toBe(2);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(75);
      expect(Buffer.byteLength(lines[1], 'utf-8')).toBe(26); // 1 space + 25 chars
      expect(lines[1].startsWith(' ')).toBe(true);
    });

    it('folds long payloads across multiple continuation lines accounting for leading space', () => {
      // 250 ASCII characters
      const longLine = 'NOTE:' + 'X'.repeat(245);
      const folded = CalendarService.foldIcsLine(longLine);

      const lines = folded.split('\r\n');
      expect(lines.length).toBeGreaterThanOrEqual(4);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
        if (i > 0) {
          expect(line.startsWith(' ')).toBe(true);
        }
      }
    });

    it('prevents splitting 2-byte UTF-8 codepoints across 74/75 byte boundary', () => {
      // Romanian 'ș' is 2 bytes (0xC8 0x99).
      // Prefix of 74 ASCII bytes + 'ș' = 76 bytes.
      // Line 1 must end at byte 74. Line 2 must start with ' ' + 'ș'.
      const prefix74 = 'X'.repeat(74);
      const testLine = prefix74 + 'ș' + 'suffix';
      const folded = CalendarService.foldIcsLine(testLine);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(2);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(74);
      expect(lines[0]).toBe(prefix74);
      expect(lines[1].startsWith(' ș')).toBe(true);
      expect(Buffer.byteLength(lines[1], 'utf-8')).toBeLessThanOrEqual(75);
    });

    it('fits 2-byte UTF-8 codepoint exactly when ending at byte 75', () => {
      // Prefix of 73 ASCII bytes + 'ș' (2 bytes) = 75 bytes exactly.
      const prefix73 = 'X'.repeat(73);
      const testLine = prefix73 + 'ș' + 'suffix';
      const folded = CalendarService.foldIcsLine(testLine);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(2);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(75);
      expect(lines[0]).toBe(prefix73 + 'ș');
      expect(lines[1]).toBe(' suffix');
    });

    it('prevents splitting 3-byte UTF-8 codepoints across byte boundaries', () => {
      // Euro symbol '€' is 3 bytes (0xE2 0x82 0xAC).
      // Prefix 73 bytes + '€' = 76 bytes (> 75).
      const prefix73 = 'X'.repeat(73);
      const testLine = prefix73 + '€' + 'price';
      const folded = CalendarService.foldIcsLine(testLine);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(2);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(73);
      expect(lines[1].startsWith(' €')).toBe(true);
      expect(Buffer.byteLength(lines[1], 'utf-8')).toBeLessThanOrEqual(75);
    });

    it('prevents splitting 4-byte UTF-8 codepoints (emojis) across byte boundaries', () => {
      // Emoji 🚀 is 4 bytes (0xF0 0x9F 0x9A 0x80).
      // 'SUMMARY:' is 8 bytes. Add 65 'X's -> 73 bytes.
      // 73 + 4 = 77 bytes. Must fold before 🚀.
      const prefix = 'SUMMARY:' + 'X'.repeat(65); // 73 bytes
      const testLine = prefix + '🚀' + 'Additional text after emoji';
      const folded = CalendarService.foldIcsLine(testLine);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(2);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(73);
      expect(lines[0]).toBe(prefix);
      expect(lines[1].startsWith(' 🚀')).toBe(true);
      expect(Buffer.byteLength(lines[1], 'utf-8')).toBeLessThanOrEqual(75);
    });

    it('verifies perfect round-trip reversibility via unfolding', () => {
      const testCases = [
        'A'.repeat(76),
        'DESCRIPTION:' + 'A'.repeat(150),
        'SUMMARY:' + 'X'.repeat(65) + '🚀' + 'Additional text after emoji',
        'CONTRACT:' + 'Vă rugăm să semnați contractul urgent '.repeat(5),
      ];

      for (const original of testCases) {
        const folded = CalendarService.foldIcsLine(original);
        const unfolded = folded.split('\r\n').reduce((acc, l, idx) => {
          if (idx === 0) return l;
          return acc + l.slice(1);
        }, '');
        expect(unfolded).toBe(original);
      }
    });

    it('supports custom maxOctets parameter', () => {
      const line = 'A'.repeat(50);
      const folded = CalendarService.foldIcsLine(line, 30);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(2);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(30);
      expect(Buffer.byteLength(lines[1], 'utf-8')).toBe(21); // 1 space + 20 chars
    });

    it('handles empty string cleanly', () => {
      expect(CalendarService.foldIcsLine('')).toBe('');
    });
  });

  // --------------------------------------------------------------------------
  // 4. Signing Deadline iCalendar Generation (generateSigningDeadlineIcs)
  // --------------------------------------------------------------------------
  describe('4. Signing Deadline iCalendar Generation (generateSigningDeadlineIcs)', () => {
    it('generates fully compliant RFC 5545 VCALENDAR and VEVENT with all options', () => {
      const startDate = new Date('2026-10-02T10:00:00.000Z');
      const deadlineDate = new Date('2026-10-09T18:00:00.000Z');

      const options: IcsCalendarOptions = {
        uid: 'deadline-env_123-rec_456@docssign.io',
        summary: 'Please Sign: Master Services Agreement',
        description: 'Please review and execute the contract.\nSign here: https://docssign.pages.dev/sign/tok_abc',
        signingUrl: 'https://docssign.pages.dev/sign/tok_abc',
        startDate,
        deadlineDate,
        organizerEmail: 'vlad.bordei@docssign.io',
        organizerName: 'Vlad Bordei',
        attendeeEmail: 'signer@client.com',
        attendeeName: 'Jane Client',
        status: 'CONFIRMED',
        method: 'REQUEST',
      };

      const ics = CalendarService.generateSigningDeadlineIcs(options);
      const { properties, rawLines } = parseAndValidateIcs(ics);

      // Core envelope structure
      expect(ics).toContain('BEGIN:VCALENDAR');
      expect(ics).toContain('VERSION:2.0');
      expect(ics).toContain('PRODID:-//DocsSign Enterprise//EN');
      expect(ics).toContain('CALSCALE:GREGORIAN');
      expect(ics).toContain('METHOD:REQUEST');
      expect(ics).toContain('BEGIN:VEVENT');
      expect(ics).toContain('UID:deadline-env_123-rec_456@docssign.io');
      expect(ics).toContain('DTSTART:20261002T100000Z');
      expect(ics).toContain('DTEND:20261009T180000Z');
      expect(ics).toContain('STATUS:CONFIRMED');
      expect(ics).toContain('END:VEVENT');
      expect(ics).toContain('END:VCALENDAR');

      // Summary and description
      expect(ics).toContain('SUMMARY:Please Sign: Master Services Agreement');
      expect(ics).toContain('https://docssign.pages.dev/sign/tok_abc');

      // Organizer & Attendee
      expect(ics).toContain('ORGANIZER;CN=Vlad Bordei:mailto:vlad.bordei@docssign.io');
      expect(ics).toContain('ATTENDEE;ROLE=REQ-PARTICIPANT;CN=Jane Client:mailto:signer@client.com');

      // Reminder alarm
      expect(ics).toContain('BEGIN:VALARM');
      expect(ics).toContain('TRIGGER:-P1D');
      expect(ics).toContain('ACTION:DISPLAY');
      expect(ics).toContain('END:VALARM');
    });

    it('generates valid minimal document when optional fields are omitted', () => {
      const startDate = new Date('2026-10-02T10:00:00.000Z');
      const deadlineDate = new Date('2026-10-09T18:00:00.000Z');

      const minimalOptions: IcsCalendarOptions = {
        uid: 'deadline-env_min-rec_min@docssign.io',
        summary: 'Minimal Signing Deadline',
        description: 'Sign document',
        signingUrl: 'https://docssign.pages.dev/sign/tok_min',
        startDate,
        deadlineDate,
        attendeeEmail: 'signer@minimal.com',
      };

      const ics = CalendarService.generateSigningDeadlineIcs(minimalOptions);
      const { properties } = parseAndValidateIcs(ics);

      expect(ics).toContain('BEGIN:VCALENDAR');
      expect(ics).toContain('METHOD:REQUEST');
      expect(ics).toContain('STATUS:CONFIRMED');
      expect(ics).not.toContain('ORGANIZER'); // No organizer provided
      expect(ics).toContain('ATTENDEE;ROLE=REQ-PARTICIPANT:mailto:signer@minimal.com');
      expect(ics).toContain('BEGIN:VALARM');
    });

    it('supports organizer without name and attendee without name', () => {
      const ics = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-env_no_names@docssign.io',
        summary: 'Test Envelope',
        description: 'Test Description',
        signingUrl: 'https://docssign.pages.dev/sign/test',
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        organizerEmail: 'admin@docssign.io',
        attendeeEmail: 'user@client.com',
      });

      expect(ics).toContain('ORGANIZER:mailto:admin@docssign.io');
      expect(ics).toContain('ATTENDEE;ROLE=REQ-PARTICIPANT:mailto:user@client.com');
    });

    it('generates valid cancellation event with METHOD:CANCEL and STATUS:CANCELLED and omits VALARM', () => {
      const cancelOptions: IcsCalendarOptions = {
        uid: 'deadline-env_void-rec_1@docssign.io',
        summary: 'CANCELLED: Master Services Agreement',
        description: 'Envelope has been voided by sender.',
        signingUrl: 'https://docssign.pages.dev/sign/void',
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        attendeeEmail: 'signer@test.com',
        method: 'CANCEL',
        status: 'CANCELLED',
      };

      const cancelIcs = CalendarService.generateSigningDeadlineIcs(cancelOptions);
      const { properties } = parseAndValidateIcs(cancelIcs);

      expect(cancelIcs).toContain('METHOD:CANCEL');
      expect(cancelIcs).toContain('STATUS:CANCELLED');
      expect(cancelIcs).toContain('UID:deadline-env_void-rec_1@docssign.io');
      // Alarms must be omitted on cancellation events
      expect(cancelIcs).not.toContain('BEGIN:VALARM');
      expect(cancelIcs).not.toContain('TRIGGER:-P1D');
    });

    it('guarantees deterministic UID stability across repeated calls', () => {
      const baseOptions: IcsCalendarOptions = {
        uid: 'deadline-env_stable-rec_stable@docssign.io',
        summary: 'Stable Envelope',
        description: 'Desc',
        signingUrl: 'https://docssign.pages.dev/sign/stable',
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        attendeeEmail: 'signer@test.com',
      };

      const ics1 = CalendarService.generateSigningDeadlineIcs(baseOptions);
      const ics2 = CalendarService.generateSigningDeadlineIcs(baseOptions);

      const uid1 = ics1.match(/UID:(.+)\r\n/)?.[1];
      const uid2 = ics2.match(/UID:(.+)\r\n/)?.[1];
      expect(uid1).toBe('deadline-env_stable-rec_stable@docssign.io');
      expect(uid1).toBe(uid2);
    });

    it('enforces strict CRLF (\\r\\n) line delimiters throughout entire document', () => {
      const ics = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-env_crlf@docssign.io',
        summary: 'CRLF Test',
        description: 'Testing line breaks',
        signingUrl: 'https://docssign.pages.dev/sign/crlf',
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        attendeeEmail: 'signer@test.com',
      });

      expect(ics).toContain('\r\n');
      // No bare LF without preceding CR
      const bareLf = ics.replace(/\r\n/g, '').includes('\n');
      expect(bareLf).toBe(false);
      // Ends with CRLF
      expect(ics.endsWith('\r\n')).toBe(true);
    });

    it('enforces global 75-octet line folding across entire generated document', () => {
      // Extremely long summary and description exceeding 150 octets
      const ics = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-env_long_fold@docssign.io',
        summary: 'Please Sign Immediately: ' + 'Very Important Contract '.repeat(5),
        description: 'Detailed instructions for signing ceremony:\n' + 'Step instructions text '.repeat(10) + '\nDirect URL: https://docssign.pages.dev/sign/extremely_long_token_hash_with_many_security_parameters_and_verification_keys',
        signingUrl: 'https://docssign.pages.dev/sign/extremely_long_token_hash_with_many_security_parameters_and_verification_keys',
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        organizerEmail: 'vlad.bordei@docssign.io',
        organizerName: 'Vlad Alexandru Bordei Enterprise Signer',
        attendeeEmail: 'signer.long.name@corporate-client-enterprise-domain.com',
        attendeeName: 'Jane Elizabeth Client-Representative Senior VP',
      });

      const { rawLines } = parseAndValidateIcs(ics);
      for (const line of rawLines) {
        expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
      }
    });

    it('properly escapes special characters in summary, description, and attendee names', () => {
      const ics = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-env_escape@docssign.io',
        summary: 'Sign: Consulting; Services, LLC',
        description: 'Line 1: Review\nLine 2: Sign \\ stamp, then submit.',
        signingUrl: 'https://docssign.pages.dev/sign/test?a=1,b=2;c=3',
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        attendeeName: 'Doe, Jane; VP',
        attendeeEmail: 'jane@test.com',
      });

      const { unfolded } = parseAndValidateIcs(ics);
      const joined = unfolded.join('\n');

      expect(joined).toContain('SUMMARY:Sign: Consulting\\; Services\\, LLC');
      expect(joined).toContain('DESCRIPTION:Line 1: Review\\nLine 2: Sign \\\\ stamp\\, then submit.');
      expect(joined).toContain('CN=Doe\\, Jane\\; VP');
    });

    it('getDeadlineUid generates canonical envelope-recipient identifier', () => {
      expect(CalendarService.getDeadlineUid('env_101', 'rec_202')).toBe('deadline-env_101-rec_202@docssign.io');
    });
  });

  // --------------------------------------------------------------------------
  // 5. Alignment with E2E Requirements Tests (R3 Specification)
  // --------------------------------------------------------------------------
  describe('5. Alignment with E2E Requirements Tests (R3 Specification)', () => {
    it('T1-R3-01: CalendarService formats canonical UTC date-times (YYYYMMDDTHHMMSSZ)', () => {
      const testDate = new Date('2026-10-15T14:30:45.000Z');
      expect(CalendarService.formatIcsUtc(testDate)).toBe('20261015T143045Z');

      const testDate2 = new Date('2026-01-01T00:00:00.000Z');
      expect(CalendarService.formatIcsUtc(testDate2)).toBe('20260101T000000Z');
    });

    it('T1-R3-02: CalendarService escapes RFC 5545 special text characters', () => {
      const input = 'Contract for Consulting; Services, LLC\nLine 2 with \\ backslash';
      const escaped = CalendarService.escapeIcsText(input);

      expect(escaped).toContain('\\;');
      expect(escaped).toContain('\\,');
      expect(escaped).toContain('\\\\');
      expect(escaped).toContain('\\n');
      expect(escaped).not.toContain('\r');
    });

    it('T1-R3-03: CalendarService folds lines at strict 75-octet boundaries with CRLF space', () => {
      const longLine = 'DESCRIPTION:' + 'A'.repeat(88);
      const folded = CalendarService.foldIcsLine(longLine);

      expect(folded).toContain('\r\n ');
      const lines = folded.split('\r\n');
      for (const line of lines) {
        expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
      }
    });

    it('T1-R3-04: CalendarService generates valid RFC 5545 VCALENDAR and VEVENT structure', () => {
      const now = new Date('2026-10-02T10:00:00Z');
      const deadline = new Date('2026-10-09T18:00:00Z');

      const ics = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-env_abc-rec_123@docssign.io',
        summary: 'Please Sign: Master Services Agreement',
        description: 'Please review and sign the MSA by the deadline.\nSign here: https://docssign.pages.dev/sign/tok_abc',
        signingUrl: 'https://docssign.pages.dev/sign/tok_abc',
        startDate: now,
        deadlineDate: deadline,
        organizerEmail: 'vlad.bordei@docssign.io',
        organizerName: 'Vlad Bordei',
        attendeeEmail: 'signer@client.com',
        attendeeName: 'Jane Client',
        status: 'CONFIRMED',
        method: 'REQUEST',
      });

      const { properties } = parseAndValidateIcs(ics);

      expect(ics).toContain('BEGIN:VCALENDAR');
      expect(ics).toContain('VERSION:2.0');
      expect(ics).toContain('METHOD:REQUEST');
      expect(ics).toContain('BEGIN:VEVENT');
      expect(ics).toContain('UID:deadline-env_abc-rec_123@docssign.io');
      expect(ics).toContain('SUMMARY:Please Sign: Master Services Agreement');
      expect(ics).toContain('STATUS:CONFIRMED');
      expect(ics).toContain('https://docssign.pages.dev/sign/tok_abc');
      expect(ics).toContain('DTEND:20261009T180000Z');
      expect(ics).toContain('ATTENDEE');
      expect(ics).toContain('signer@client.com');
      expect(ics).toContain('END:VEVENT');
      expect(ics).toContain('END:VCALENDAR');
    });

    it('T1-R3-05: CalendarService includes VALARM reminder and supports METHOD:CANCEL', () => {
      const now = new Date('2026-10-02T10:00:00Z');
      const deadline = new Date('2026-10-09T18:00:00Z');

      // Check alarm on active request
      const activeIcs = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-env_alarm-rec_1@docssign.io',
        summary: 'Sign Agreement',
        description: 'Sign deadline approaching',
        signingUrl: 'https://docssign.pages.dev/sign/test',
        startDate: now,
        deadlineDate: deadline,
        attendeeEmail: 'signer@test.com',
        method: 'REQUEST',
        status: 'CONFIRMED',
      });
      expect(activeIcs).toContain('BEGIN:VALARM');
      expect(activeIcs).toContain('TRIGGER:-P1D');
      expect(activeIcs).toContain('END:VALARM');

      // Check cancellation format
      const cancelIcs = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-env_alarm-rec_1@docssign.io',
        summary: 'CANCELLED: Sign Agreement',
        description: 'Envelope has been voided by sender.',
        signingUrl: 'https://docssign.pages.dev/sign/test',
        startDate: now,
        deadlineDate: deadline,
        attendeeEmail: 'signer@test.com',
        method: 'CANCEL',
        status: 'CANCELLED',
      });
      expect(cancelIcs).toContain('METHOD:CANCEL');
      expect(cancelIcs).toContain('STATUS:CANCELLED');
    });

    it('T2-R3-01: Line folding handles multi-byte UTF-8 codepoints at the 74th/75th octet boundary without corruption', () => {
      const prefix = 'SUMMARY:' + 'X'.repeat(65); // 73 octets
      const testLine = prefix + '🚀' + 'Additional text after emoji';

      const folded = CalendarService.foldIcsLine(testLine);
      expect(folded).toContain('\r\n ');

      const lines = folded.split('\r\n');
      for (const line of lines) {
        expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
      }

      const unfolded = lines.reduce((acc, l, idx) => {
        if (idx === 0) return l;
        return acc + l.slice(1);
      }, '');
      expect(unfolded).toBe(testLine);
    });

    it('T2-R3-02: Escaping order correctly handles consecutive backslashes and semicolons', () => {
      const complexInput = 'Path\\\\with\\semicolon; and, comma, and\r\nnewlines';
      const escaped = CalendarService.escapeIcsText(complexInput);

      expect(escaped).toContain('\\\\');
      expect(escaped).toContain('\\;');
      expect(escaped).toContain('\\,');
      expect(escaped).toContain('\\n');
      expect(escaped).not.toContain('\r');
    });

    it('T2-R3-03: Calendar deadline correctly handles leap year and year-end dates', () => {
      const leapDate = new Date('2028-02-29T23:59:59.000Z');
      expect(CalendarService.formatIcsUtc(leapDate)).toBe('20280229T235959Z');

      const yearEndDate = new Date('2026-12-31T23:59:59.000Z');
      expect(CalendarService.formatIcsUtc(yearEndDate)).toBe('20261231T235959Z');
    });
  });

  // --------------------------------------------------------------------------
  // 6. Adversarial Stress & RFC 5545 Edge Cases
  // --------------------------------------------------------------------------
  describe('6. Adversarial Stress & RFC 5545 Edge Cases', () => {
    it('folds 10KB massive description with thousands of multi-byte characters without stack overflow', () => {
      const massiveText = 'DESCRIPTION:' + 'Vă rugăm să semnați contractul urgent: '.repeat(200);
      const folded = CalendarService.foldIcsLine(massiveText);

      const lines = folded.split('\r\n');
      expect(lines.length).toBeGreaterThan(50);
      for (const line of lines) {
        expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
      }

      // Verify uncorrupted unfolding
      const unfolded = lines.reduce((acc, l, idx) => {
        if (idx === 0) return l;
        return acc + l.slice(1);
      }, '');
      expect(unfolded).toBe(massiveText);
    });

    it('handles zero-duration milestone events where startDate equals deadlineDate', () => {
      const instant = new Date('2026-10-15T12:00:00Z');
      const ics = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-instant@docssign.io',
        summary: 'Instant Milestone Deadline',
        description: 'Instant event',
        signingUrl: 'https://docssign.pages.dev/sign/instant',
        startDate: instant,
        deadlineDate: instant,
        attendeeEmail: 'signer@test.com',
      });

      expect(ics).toContain('DTSTART:20261015T120000Z');
      expect(ics).toContain('DTEND:20261015T120000Z');
    });
  });
});
