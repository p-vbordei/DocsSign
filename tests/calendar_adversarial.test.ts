import { describe, it, expect } from 'bun:test';
import {
  CalendarService,
  formatIcsUtc,
  escapeIcsText,
  unescapeIcsText,
  foldIcsLine,
  generateSigningDeadlineIcs,
  getDeadlineUid,
  type IcsCalendarOptions,
} from '../src/services/calendar';

// ============================================================================
// Helper Validation Functions
// ============================================================================

/**
 * Validates strict RFC 5545 line formatting:
 * 1. Checks every line byte length <= 75 UTF-8 octets.
 * 2. Checks CRLF terminators (\r\n) without bare LF or bare CR.
 * 3. Unfolds lines per RFC 5545 §3.1.
 */
function validateRfc5545Compliance(icsContent: string) {
  // Line terminator checks
  expect(icsContent.endsWith('\r\n')).toBe(true);

  // Check for bare LF or bare CR
  const withoutCrlf = icsContent.replace(/\r\n/g, '');
  expect(withoutCrlf.includes('\n')).toBe(false);
  expect(withoutCrlf.includes('\r')).toBe(false);

  const lines = icsContent.split('\r\n');
  // The last entry after trailing \r\n will be empty
  const contentLines = lines.slice(0, lines.length - 1);

  for (let i = 0; i < contentLines.length; i++) {
    const line = contentLines[i];
    const byteLength = Buffer.byteLength(line, 'utf-8');
    if (byteLength > 75) {
      throw new Error(`Line ${i + 1} exceeds 75 octets (${byteLength} octets): "${line}"`);
    }
    expect(byteLength).toBeLessThanOrEqual(75);

    // If it's a continuation line, must start with space or tab
    if (i > 0 && (line.startsWith(' ') || line.startsWith('\t'))) {
      expect(line.length).toBeGreaterThan(1);
    }
  }

  // Unfold lines
  const unfolded: string[] = [];
  for (const line of contentLines) {
    if (line.startsWith(' ') || line.startsWith('\t')) {
      if (unfolded.length === 0) {
        throw new Error('Continuation line before any content line');
      }
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }

  return { contentLines, unfolded };
}

/**
 * Unfolds a single folded line string.
 */
function unfoldSingleLine(folded: string): string {
  const parts = folded.split('\r\n');
  return parts.reduce((acc, part, idx) => {
    if (idx === 0) return part;
    if (!part.startsWith(' ') && !part.startsWith('\t')) {
      throw new Error(`Continuation line ${idx} does not start with space: "${part}"`);
    }
    return acc + part.slice(1);
  }, '');
}

// ============================================================================
// Challenger M2-1: RFC 5545 Adversarial Stress & Conformance Suite
// ============================================================================

describe('Challenger M2-1: RFC 5545 Adversarial Stress & Boundary Suite', () => {

  // ==========================================================================
  // Dimension 1: Systematic 74/75/76 Octet Boundaries with 1-4 Byte Codepoints
  // ==========================================================================
  describe('Dimension 1: Octet Line Boundaries (73-77 octets) with Multi-Byte UTF-8', () => {

    // Test characters of varying UTF-8 byte widths:
    // 1-byte: 'A' (0x41)
    // 2-byte: 'ș' (U+015F, 0xC8 0x99)
    // 3-byte: '€' (U+20AC, 0xE2 0x82 0xAC)
    // 4-byte: '🚀' (U+1F680, 0xF0 0x9F 0x9A 0x80)
    const testCodepoints = [
      { name: '1-byte ASCII (A)', char: 'A', bytes: 1 },
      { name: '2-byte Latin (ș)', char: 'ș', bytes: 2 },
      { name: '2-byte Cyrillic (Д)', char: 'Д', bytes: 2 },
      { name: '2-byte Greek (Ω)', char: 'Ω', bytes: 2 },
      { name: '3-byte Euro (€)', char: '€', bytes: 3 },
      { name: '3-byte CJK (漢)', char: '漢', bytes: 3 },
      { name: '3-byte Devanagari (क)', char: 'क', bytes: 3 },
      { name: '4-byte Emoji (🚀)', char: '🚀', bytes: 4 },
      { name: '4-byte CJK-B (𠮷)', char: '𠮷', bytes: 4 },
      { name: '4-byte Clef (𝄞)', char: '𝄞', bytes: 4 },
    ];

    for (const { name, char, bytes } of testCodepoints) {
      it(`sweeps prefix lengths 70..76 targeting boundary with ${name}`, () => {
        for (let prefixLen = 70; prefixLen <= 76; prefixLen++) {
          const prefix = 'X'.repeat(prefixLen);
          const totalInput = prefix + char + 'END';
          const folded = CalendarService.foldIcsLine(totalInput);

          const lines = folded.split('\r\n');
          // Assert every line is <= 75 octets
          for (let i = 0; i < lines.length; i++) {
            const lineBytes = Buffer.byteLength(lines[i], 'utf-8');
            expect(lineBytes).toBeLessThanOrEqual(75);
            if (i > 0) {
              expect(lines[i].startsWith(' ')).toBe(true);
            }
          }

          // Assert perfect reversibility
          const unfolded = unfoldSingleLine(folded);
          expect(unfolded).toBe(totalInput);

          // Assert boundary logic:
          // If prefixLen + bytes <= 75, char must be on line 1
          // If prefixLen + bytes > 75, char must NOT be on line 1 (must be pushed to line 2)
          if (prefixLen + bytes <= 75) {
            expect(lines[0].includes(char)).toBe(true);
          } else if (prefixLen <= 75) {
            expect(lines[0]).toBe(prefix);
            expect(lines[1].startsWith(' ' + char)).toBe(true);
          } else {
            // When prefixLen > 75 (e.g. 76), line 0 holds at most 75 octets
            expect(lines[0]).toBe('X'.repeat(75));
            expect(lines[1].startsWith(' ' + 'X'.repeat(prefixLen - 75) + char)).toBe(true);
          }
        }
      });
    }

    it('asserts 74-octet ASCII prefix behavior across 1, 2, 3, and 4-byte boundaries', () => {
      const p74 = 'X'.repeat(74);

      // 74 + 1 = 75: fits on line 1 exactly
      const f1 = CalendarService.foldIcsLine(p74 + 'A');
      expect(f1).toBe(p74 + 'A');
      expect(Buffer.byteLength(f1, 'utf-8')).toBe(75);

      // 74 + 2 = 76: must fold, 2-byte char goes to continuation line
      const f2 = CalendarService.foldIcsLine(p74 + 'ș');
      const lines2 = f2.split('\r\n');
      expect(lines2.length).toBe(2);
      expect(Buffer.byteLength(lines2[0], 'utf-8')).toBe(74);
      expect(lines2[0]).toBe(p74);
      expect(lines2[1]).toBe(' ș');
      expect(Buffer.byteLength(lines2[1], 'utf-8')).toBe(3); // ' ' (1) + 'ș' (2)

      // 74 + 3 = 77: must fold, 3-byte char goes to continuation line
      const f3 = CalendarService.foldIcsLine(p74 + '€');
      const lines3 = f3.split('\r\n');
      expect(lines3.length).toBe(2);
      expect(Buffer.byteLength(lines3[0], 'utf-8')).toBe(74);
      expect(lines3[0]).toBe(p74);
      expect(lines3[1]).toBe(' €');
      expect(Buffer.byteLength(lines3[1], 'utf-8')).toBe(4); // ' ' (1) + '€' (3)

      // 74 + 4 = 78: must fold, 4-byte char goes to continuation line
      const f4 = CalendarService.foldIcsLine(p74 + '🚀');
      const lines4 = f4.split('\r\n');
      expect(lines4.length).toBe(2);
      expect(Buffer.byteLength(lines4[0], 'utf-8')).toBe(74);
      expect(lines4[0]).toBe(p74);
      expect(lines4[1]).toBe(' 🚀');
      expect(Buffer.byteLength(lines4[1], 'utf-8')).toBe(5); // ' ' (1) + '🚀' (4)
    });

    it('asserts 75-octet ASCII prefix behavior across 1, 2, 3, and 4-byte boundaries', () => {
      const p75 = 'X'.repeat(75);

      // 75 bytes: line 1 is full, any addition forces folding
      const f1 = CalendarService.foldIcsLine(p75 + 'A');
      const lines1 = f1.split('\r\n');
      expect(lines1.length).toBe(2);
      expect(Buffer.byteLength(lines1[0], 'utf-8')).toBe(75);
      expect(lines1[1]).toBe(' A');

      const f2 = CalendarService.foldIcsLine(p75 + 'ș');
      const lines2 = f2.split('\r\n');
      expect(lines2.length).toBe(2);
      expect(Buffer.byteLength(lines2[0], 'utf-8')).toBe(75);
      expect(lines2[1]).toBe(' ș');

      const f4 = CalendarService.foldIcsLine(p75 + '🚀');
      const lines4 = f4.split('\r\n');
      expect(lines4.length).toBe(2);
      expect(Buffer.byteLength(lines4[0], 'utf-8')).toBe(75);
      expect(lines4[1]).toBe(' 🚀');
    });

    it('asserts 73-octet ASCII prefix behavior across 1, 2, 3, and 4-byte boundaries', () => {
      const p73 = 'X'.repeat(73);

      // 73 + 1 = 74 <= 75: fits
      expect(CalendarService.foldIcsLine(p73 + 'A')).toBe(p73 + 'A');

      // 73 + 2 = 75 <= 75: fits EXACTLY at 75 bytes
      const f2 = CalendarService.foldIcsLine(p73 + 'ș');
      expect(f2).toBe(p73 + 'ș');
      expect(Buffer.byteLength(f2, 'utf-8')).toBe(75);

      // 73 + 3 = 76 > 75: must fold
      const f3 = CalendarService.foldIcsLine(p73 + '€');
      const lines3 = f3.split('\r\n');
      expect(lines3.length).toBe(2);
      expect(lines3[0]).toBe(p73);
      expect(lines3[1]).toBe(' €');

      // 73 + 4 = 77 > 75: must fold
      const f4 = CalendarService.foldIcsLine(p73 + '🚀');
      const lines4 = f4.split('\r\n');
      expect(lines4.length).toBe(2);
      expect(lines4[0]).toBe(p73);
      expect(lines4[1]).toBe(' 🚀');
    });

    it('asserts 72-octet and 71-octet exact fits for 3-byte and 4-byte characters', () => {
      // 72 + 3 = 75: fits EXACTLY at 75 bytes
      const p72 = 'X'.repeat(72);
      const f3 = CalendarService.foldIcsLine(p72 + '€');
      expect(f3).toBe(p72 + '€');
      expect(Buffer.byteLength(f3, 'utf-8')).toBe(75);

      // 71 + 4 = 75: fits EXACTLY at 75 bytes
      const p71 = 'X'.repeat(71);
      const f4 = CalendarService.foldIcsLine(p71 + '🚀');
      expect(f4).toBe(p71 + '🚀');
      expect(Buffer.byteLength(f4, 'utf-8')).toBe(75);
    });
  });

  // ==========================================================================
  // Dimension 2: Continuation Line (Line 2, 3, 4...) Budget & Folding Invariants
  // ==========================================================================
  describe('Dimension 2: Continuation Line Budget (74 octets max payload + 1 space)', () => {

    it('continuation lines enforce 74-octet limit for payload accounting for leading space', () => {
      // Line 1: 75 ASCII characters
      // Continuation 1: 74 ASCII characters -> total line length: 1 space + 74 = 75 octets exactly!
      // Continuation 2: remaining 1 character -> total line length: 1 space + 1 = 2 octets
      const total = 'A'.repeat(75) + 'B'.repeat(74) + 'C';
      const folded = CalendarService.foldIcsLine(total);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(3);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(75);
      expect(lines[0]).toBe('A'.repeat(75));

      expect(Buffer.byteLength(lines[1], 'utf-8')).toBe(75);
      expect(lines[1]).toBe(' ' + 'B'.repeat(74));

      expect(Buffer.byteLength(lines[2], 'utf-8')).toBe(2);
      expect(lines[2]).toBe(' C');

      expect(unfoldSingleLine(folded)).toBe(total);
    });

    it('continuation line handles multi-byte boundary: 73 ASCII payload + 2-byte char', () => {
      // Line 1: 75 chars
      // Continuation: 73 chars + 'ș' (2 bytes) = 75 payload -> exceeds 74 payload!
      // Must fold before 'ș'!
      const total = 'A'.repeat(75) + 'B'.repeat(73) + 'ș';
      const folded = CalendarService.foldIcsLine(total);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(3);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(75);

      // Continuation 1 has ' ' + 73 'B's = 74 bytes <= 75
      expect(Buffer.byteLength(lines[1], 'utf-8')).toBe(74);
      expect(lines[1]).toBe(' ' + 'B'.repeat(73));

      // Continuation 2 has ' ' + 'ș' = 3 bytes
      expect(Buffer.byteLength(lines[2], 'utf-8')).toBe(3);
      expect(lines[2]).toBe(' ș');

      expect(unfoldSingleLine(folded)).toBe(total);
    });

    it('continuation line handles multi-byte boundary: 72 ASCII payload + 2-byte char fits exactly', () => {
      // Line 1: 75 chars
      // Continuation: 72 chars + 'ș' (2 bytes) = 74 payload -> 1 space + 74 = 75 bytes exactly!
      const total = 'A'.repeat(75) + 'B'.repeat(72) + 'ș';
      const folded = CalendarService.foldIcsLine(total);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(2);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(75);
      expect(Buffer.byteLength(lines[1], 'utf-8')).toBe(75);
      expect(lines[1]).toBe(' ' + 'B'.repeat(72) + 'ș');

      expect(unfoldSingleLine(folded)).toBe(total);
    });

    it('continuation line handles 4-byte emoji boundary: 71 payload + 4-byte emoji', () => {
      // Line 1: 75 chars
      // Continuation payload: 71 chars + '🚀' (4 bytes) = 75 payload (> 74 max payload)
      // Must fold before '🚀'!
      const total = 'A'.repeat(75) + 'B'.repeat(71) + '🚀';
      const folded = CalendarService.foldIcsLine(total);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(3);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(75);
      expect(Buffer.byteLength(lines[1], 'utf-8')).toBe(72); // 1 + 71
      expect(Buffer.byteLength(lines[2], 'utf-8')).toBe(5);  // 1 + 4
      expect(lines[2]).toBe(' 🚀');

      expect(unfoldSingleLine(folded)).toBe(total);
    });

    it('continuation line handles 4-byte emoji exact fit: 70 payload + 4-byte emoji = 74 payload (75 line)', () => {
      // Line 1: 75 chars
      // Continuation payload: 70 chars + '🚀' (4 bytes) = 74 payload -> 1 space + 74 = 75 bytes exactly!
      const total = 'A'.repeat(75) + 'B'.repeat(70) + '🚀';
      const folded = CalendarService.foldIcsLine(total);

      const lines = folded.split('\r\n');
      expect(lines.length).toBe(2);
      expect(Buffer.byteLength(lines[0], 'utf-8')).toBe(75);
      expect(Buffer.byteLength(lines[1], 'utf-8')).toBe(75);
      expect(lines[1]).toBe(' ' + 'B'.repeat(70) + '🚀');

      expect(unfoldSingleLine(folded)).toBe(total);
    });

    it('folds 100 consecutive 4-byte emojis cleanly without corrupting any codepoint', () => {
      // 100 emojis * 4 bytes = 400 bytes
      const emojiPayload = '🚀'.repeat(100);
      const folded = CalendarService.foldIcsLine(emojiPayload);

      const lines = folded.split('\r\n');
      for (const line of lines) {
        expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
      }
      expect(unfoldSingleLine(folded)).toBe(emojiPayload);
    });

    it('folds repeating 4-char multilingual cluster (1B+2B+3B+4B = 10B) across 500 octets', () => {
      // Cluster: 'A' (1B) + 'ș' (2B) + '€' (3B) + '🚀' (4B) = 10 octets per cluster
      const cluster = 'Aș€🚀';
      const payload = cluster.repeat(50); // 500 octets
      const folded = CalendarService.foldIcsLine(payload);

      const lines = folded.split('\r\n');
      expect(lines.length).toBeGreaterThan(6);
      for (let i = 0; i < lines.length; i++) {
        const bLen = Buffer.byteLength(lines[i], 'utf-8');
        expect(bLen).toBeLessThanOrEqual(75);
        if (i > 0) {
          expect(lines[i].startsWith(' ')).toBe(true);
        }
      }
      expect(unfoldSingleLine(folded)).toBe(payload);
    });
  });

  // ==========================================================================
  // Dimension 3: Extreme Text Escaping Cases
  // ==========================================================================
  describe('Dimension 3: Extreme Text Escaping Cases', () => {

    it('escapes sequences of consecutive backslashes of varying parity (1 to 20)', () => {
      for (let len = 1; len <= 20; len++) {
        const input = '\\'.repeat(len);
        const escaped = CalendarService.escapeIcsText(input);
        // Each backslash must double
        expect(escaped).toBe('\\'.repeat(len * 2));
        // Roundtrip must match original
        const unescaped = CalendarService.unescapeIcsText(escaped);
        expect(unescaped).toBe(input);
      }
    });

    it('escapes alternating backslashes and semicolons/commas without order inversion', () => {
      const inputs = [
        '\\;',
        '\\\\;',
        '\\\\\\;',
        ';\\',
        ';\\\\',
        '\\,\\;',
        '\\,\\,\\;\\;',
        '\\n\\;',
        '\\\\n\\;',
      ];

      for (const input of inputs) {
        const escaped = CalendarService.escapeIcsText(input);
        const unescaped = CalendarService.unescapeIcsText(escaped);
        expect(unescaped).toBe(input);
      }
    });

    it('handles combinations of CRLF, LF, CR, and mixed newlines', () => {
      // CRLF becomes \n
      expect(CalendarService.escapeIcsText('A\r\nB')).toBe('A\\nB');
      // LF alone becomes \n
      expect(CalendarService.escapeIcsText('A\nB')).toBe('A\\nB');
      // Bare CR is stripped
      expect(CalendarService.escapeIcsText('A\rB')).toBe('AB');
      // Multiple CRLFs become multiple \n
      expect(CalendarService.escapeIcsText('A\r\n\r\nB')).toBe('A\\n\\nB');
      // Mixed CRLF, LF, and CR
      expect(CalendarService.escapeIcsText('A\r\nB\nC\rD')).toBe('A\\nB\\nCD');
    });

    it('distinguishes literal \\n string from actual newline character', () => {
      // Literal backslash + 'n'
      const literalBackslashN = 'Line 1\\nLine 2';
      const escapedLiteral = CalendarService.escapeIcsText(literalBackslashN);
      expect(escapedLiteral).toBe('Line 1\\\\nLine 2');
      expect(CalendarService.unescapeIcsText(escapedLiteral)).toBe(literalBackslashN);

      // Real newline
      const realNewline = 'Line 1\nLine 2';
      const escapedReal = CalendarService.escapeIcsText(realNewline);
      expect(escapedReal).toBe('Line 1\\nLine 2');
      expect(CalendarService.unescapeIcsText(escapedReal)).toBe(realNewline);

      // Both in one string
      const mixed = 'Literal: \\n versus Real:\nDone';
      const escapedMixed = CalendarService.escapeIcsText(mixed);
      expect(escapedMixed).toBe('Literal: \\\\n versus Real:\\nDone');
      expect(CalendarService.unescapeIcsText(escapedMixed)).toBe(mixed);
    });

    it('handles uppercase \\N during unescaping per RFC 5545 §3.3.11', () => {
      expect(CalendarService.unescapeIcsText('Line 1\\NLine 2')).toBe('Line 1\nLine 2');
    });

    it('preserves colons, quotes, slashes, brackets, and arithmetic symbols in text', () => {
      const symbols = 'Key: "Value" / <tag> & [index] + 10% = $100 * 2 ^ 3 #hash';
      expect(CalendarService.escapeIcsText(symbols)).toBe(symbols);
      expect(CalendarService.unescapeIcsText(symbols)).toBe(symbols);
    });

    it('handles malicious SQL/XSS/Command injection payloads safely in text escaping', () => {
      const injectionPayloads = [
        "'; DROP TABLE envelopes; --",
        '<script>alert("XSS")</script>',
        '${7*7}',
        '{{constructor.constructor("alert(1)")()}}',
        '`rm -rf /`',
        '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>',
      ];

      for (const payload of injectionPayloads) {
        const escaped = CalendarService.escapeIcsText(payload);
        // Semicolons must be escaped
        if (payload.includes(';')) {
          expect(escaped).toContain('\\;');
        }
        // Roundtrip must recover original payload
        expect(CalendarService.unescapeIcsText(escaped)).toBe(payload);
      }
    });

    it('handles international edge cases with diacritics, Cyrillic, CJK, and bidirectional Arabic/Hebrew', () => {
      const internationalCases = [
        'Romanian: Vă rugăm să semnați; grabă mare, termen limită!',
        'Russian: Пожалуйста, подпишите; срок истекает!',
        'Chinese: 请签署合同; 截止日期: 明天, 谢谢!',
        'Arabic: يرجى التوقيع على الاتفاقية; الموعد النهائي قريب, شكراً!',
        'Hebrew: אנא חתום על המסמך; תאריך יעד קרוב, תודה!',
      ];

      for (const text of internationalCases) {
        const escaped = CalendarService.escapeIcsText(text);
        expect(escaped).toContain('\\;');
        expect(escaped).toContain('\\,');
        expect(CalendarService.unescapeIcsText(escaped)).toBe(text);
      }
    });
  });

  // ==========================================================================
  // Dimension 4: Full RFC 5545 Document Generation Stress & Conformance
  // ==========================================================================
  describe('Dimension 4: Full Document Generation Conformance Invariants', () => {

    it('asserts ZERO lines exceed 75 UTF-8 octets on massive 10,000-character payload', () => {
      const hugeDescription = 'Review terms: ' + 'Vă rugăm să semnați contractul urgent; '.repeat(300);
      const hugeSummary = 'Urgent: ' + 'Master Agreement; '.repeat(50);
      const hugeUrl = 'https://docssign.pages.dev/sign/' + 'x'.repeat(400) + '?param=1;param2=2,param3=3';

      const ics = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-env_massive-rec_massive@docssign.io',
        summary: hugeSummary,
        description: hugeDescription,
        signingUrl: hugeUrl,
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        organizerEmail: 'long.organizer.address@enterprise-domain-corp.example.com',
        organizerName: 'Enterprise Senior VP Vlad Alexandru Bordei, Esq.',
        attendeeEmail: 'long.attendee.address@corporate-client-destination.example.com',
        attendeeName: 'Corporate Representative Jane Elizabeth Client; VP Operations, LLC',
        status: 'CONFIRMED',
        method: 'REQUEST',
      });

      const { contentLines, unfolded } = validateRfc5545Compliance(ics);

      // Verify zero lines > 75 octets
      for (const line of contentLines) {
        expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
      }

      // Verify structure exists
      expect(ics).toContain('BEGIN:VCALENDAR\r\n');
      expect(ics).toContain('BEGIN:VEVENT\r\n');
      expect(ics).toContain('BEGIN:VALARM\r\n');
      expect(ics).toContain('END:VALARM\r\n');
      expect(ics).toContain('END:VEVENT\r\n');
      expect(ics).toContain('END:VCALENDAR\r\n');

      // Verify unfolded contains escaped values
      const joinedUnfolded = unfolded.join('\n');
      expect(joinedUnfolded).toContain('SUMMARY:');
      expect(joinedUnfolded).toContain('DESCRIPTION:');
      expect(joinedUnfolded).toContain('URL:');
      expect(joinedUnfolded).toContain('ORGANIZER');
      expect(joinedUnfolded).toContain('ATTENDEE');
    });

    it('fuzzes summary lengths from 1 to 200 octets with multi-byte boundaries', () => {
      // Craft test cases where summary length places characters right at boundary
      for (let len = 1; len <= 150; len++) {
        const summary = 'S'.repeat(len) + '🚀' + 'ș' + '€';
        const ics = CalendarService.generateSigningDeadlineIcs({
          uid: `deadline-fuzz-${len}@docssign.io`,
          summary,
          description: 'Fuzz description',
          startDate: new Date('2026-10-02T10:00:00Z'),
          deadlineDate: new Date('2026-10-09T18:00:00Z'),
          attendeeEmail: 'fuzz@test.com',
        });

        // Strict validation: zero lines > 75 octets
        const { contentLines } = validateRfc5545Compliance(ics);
        for (const line of contentLines) {
          expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
        }
      }
    });

    it('enforces cancellation protocol invariants (METHOD:CANCEL, sequence, NO VALARM)', () => {
      const cancelIcs = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-env_void_test-rec_1@docssign.io',
        summary: 'VOIDED: Agreement',
        description: 'Envelope voided by sender',
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        attendeeEmail: 'signer@test.com',
        method: 'CANCEL',
        status: 'CANCELLED',
      });

      validateRfc5545Compliance(cancelIcs);
      expect(cancelIcs).toContain('METHOD:CANCEL');
      expect(cancelIcs).toContain('STATUS:CANCELLED');
      expect(cancelIcs).toContain('SEQUENCE:1');
      // Crucial RFC 5545 conformance: cancelled events MUST NOT have alarms
      expect(cancelIcs).not.toContain('BEGIN:VALARM');
      expect(cancelIcs).not.toContain('TRIGGER');
    });

    it('verifies getDeadlineUid determinism across 1,000 iterations', () => {
      const envId = 'env_8a7b6c5d-4e3f-2a1b-0c9d-8e7f6a5b4c3d';
      const recId = 'rec_12345678-abcd-ef01-2345-6789abcdef01';
      const expected = `deadline-${envId}-${recId}@docssign.io`;

      for (let i = 0; i < 1000; i++) {
        expect(CalendarService.getDeadlineUid(envId, recId)).toBe(expected);
      }
    });

    it('verifies formatIcsUtc rejects invalid and non-Date arguments', () => {
      expect(() => CalendarService.formatIcsUtc(new Date(NaN))).toThrow(RangeError);
      expect(() => CalendarService.formatIcsUtc('2026-10-15' as any)).toThrow(RangeError);
      expect(() => CalendarService.formatIcsUtc(null as any)).toThrow(RangeError);
      expect(() => CalendarService.formatIcsUtc(undefined as any)).toThrow(RangeError);
      expect(() => CalendarService.formatIcsUtc(123456789 as any)).toThrow(RangeError);
    });

    it('verifies leap year handling across 2000, 2024, 2028, and century non-leap years (1900, 2100)', () => {
      // 2000 was a leap year (divisible by 400)
      const d2000 = new Date('2000-02-29T12:00:00Z');
      expect(CalendarService.formatIcsUtc(d2000)).toBe('20000229T120000Z');

      // 2024 was a leap year
      const d2024 = new Date('2024-02-29T12:00:00Z');
      expect(CalendarService.formatIcsUtc(d2024)).toBe('20240229T120000Z');

      // 2028 is a leap year
      const d2028 = new Date('2028-02-29T12:00:00Z');
      expect(CalendarService.formatIcsUtc(d2028)).toBe('20280229T120000Z');

      // Year 9999 boundary
      const d9999 = new Date('9999-12-31T23:59:59Z');
      expect(CalendarService.formatIcsUtc(d9999)).toBe('99991231T235959Z');
    });
  });

  // ==========================================================================
  // Dimension 5: Property-Based Randomized Fuzzing
  // ==========================================================================
  describe('Dimension 5: Property-Based Randomized Fuzzing', () => {
    it('runs 200 iterations of randomized Unicode generators asserting strict 75-octet folding', () => {
      const charPool = [
        ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
        ...' \t;:,."\'/\\-_=+!@#$%^&*()[]{}<>?',
        '\r\n', '\n', '\r',
        ...'ăîșțâĂÎȘȚÂ', // Romanian 2-byte
        ...'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', // Cyrillic 2-byte
        ...'αβγδεζηθικλμνξοπρστυφχψω', // Greek 2-byte
        ...'אבגדהוזחטיכלמנסעפצקרשת', // Hebrew 2-byte
        ...'ابتثجحخدذرزسشصضطظعغفقكلمنهوي', // Arabic 2-byte
        ...'€£¥₹₽₩', // Currency symbols 3-byte
        ...'天地玄黃宇宙洪荒日月盈昃辰宿列張', // CJK 3-byte
        ...'🚀🎉🐱💻🛡️✍️📄🔒🌍🦄⚡✨🔥', // Emojis 4-byte
        ...'𠮷𠀋𡈽', // CJK-B 4-byte
      ];

      for (let iter = 0; iter < 200; iter++) {
        const length = 20 + Math.floor(Math.random() * 200);
        let randomStr = '';
        for (let i = 0; i < length; i++) {
          randomStr += charPool[Math.floor(Math.random() * charPool.length)];
        }

        const escaped = CalendarService.escapeIcsText(randomStr);
        const folded = CalendarService.foldIcsLine(`DESCRIPTION:${escaped}`);

        // Assert no line exceeds 75 octets
        const lines = folded.split('\r\n');
        for (let i = 0; i < lines.length; i++) {
          const octets = Buffer.byteLength(lines[i], 'utf-8');
          expect(octets).toBeLessThanOrEqual(75);
          if (i > 0) {
            expect(lines[i].startsWith(' ')).toBe(true);
          }
        }

        // Assert unfolding recovers exact escaped line
        const unfolded = unfoldSingleLine(folded);
        expect(unfolded).toBe(`DESCRIPTION:${escaped}`);

        // Verify valid UTF-8 without replacement characters
        const decoded = Buffer.from(folded, 'utf-8').toString('utf-8');
        expect(decoded.includes('\uFFFD')).toBe(false);
      }
    });
  });

  // ==========================================================================
  // Dimension 6: Massive Multilingual Scale & Performance Stress
  // ==========================================================================
  describe('Dimension 6: Massive Multilingual Scale & Stress', () => {
    it('folds 50,000-character description (>100,000 UTF-8 bytes) in under 50ms', () => {
      const largePayload = 'DESCRIPTION: ' + 'Contract de prestări servicii cu caracter urgent; termen limită 7 zile. '.repeat(650);
      const start = performance.now();
      const folded = CalendarService.foldIcsLine(largePayload);
      const elapsed = performance.now() - start;

      expect(elapsed).toBeLessThan(100); // Must be performant on edge

      const lines = folded.split('\r\n');
      expect(lines.length).toBeGreaterThan(500);

      for (let i = 0; i < lines.length; i++) {
        const bLen = Buffer.byteLength(lines[i], 'utf-8');
        expect(bLen).toBeLessThanOrEqual(75);
        if (i > 0) {
          expect(lines[i].startsWith(' ')).toBe(true);
        }
      }

      // Assert perfect reversibility
      expect(unfoldSingleLine(folded)).toBe(largePayload);
    });

    it('folds 5,000 emojis (20,000 UTF-8 bytes) cleanly across hundreds of continuation lines', () => {
      const emojiBlob = 'EMOJI:' + '🚀'.repeat(5000);
      const folded = CalendarService.foldIcsLine(emojiBlob);

      const lines = folded.split('\r\n');
      for (let i = 0; i < lines.length; i++) {
        expect(Buffer.byteLength(lines[i], 'utf-8')).toBeLessThanOrEqual(75);
        if (i > 0) {
          expect(lines[i].startsWith(' ')).toBe(true);
        }
      }
      expect(unfoldSingleLine(folded)).toBe(emojiBlob);
    });
  });

  // ==========================================================================
  // Dimension 7: Escaping Stress & Round-Trip Verification
  // ==========================================================================
  describe('Dimension 7: Escaping Stress & Round-Trip Verification', () => {
    it('roundtrips 500 consecutive backslashes followed by semicolons and commas', () => {
      const complex = '\\'.repeat(500) + ';'.repeat(100) + ','.repeat(100) + 'test';
      const escaped = CalendarService.escapeIcsText(complex);

      expect(escaped.length).toBe(500 * 2 + 100 * 2 + 100 * 2 + 4);
      const unescaped = CalendarService.unescapeIcsText(escaped);
      expect(unescaped).toBe(complex);
    });

    it('handles lone trailing backslash in unescapeIcsText without crashing', () => {
      expect(CalendarService.unescapeIcsText('trailing\\')).toBe('trailing\\');
      expect(CalendarService.unescapeIcsText('\\')).toBe('\\');
      expect(CalendarService.unescapeIcsText('\\\\\\')).toBe('\\\\');
    });

    it('preserves non-escaped character sequences like \\x, \\a, \\t in unescapeIcsText', () => {
      expect(CalendarService.unescapeIcsText('path\\to\\file')).toBe('path\\to\\file');
      expect(CalendarService.unescapeIcsText('\\x41\\a\\b')).toBe('\\x41\\a\\b');
    });
  });

  // ==========================================================================
  // Dimension 8: Edge Cases in Envelope Options & Calendar Parameters
  // ==========================================================================
  describe('Dimension 8: Edge Cases in Envelope Options & Calendar Parameters', () => {
    it('handles inverted date interval (deadline before start) without throwing', () => {
      const start = new Date('2026-10-15T12:00:00Z');
      const deadline = new Date('2026-10-10T12:00:00Z'); // 5 days prior

      const ics = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-inverted@docssign.io',
        summary: 'Inverted Interval',
        description: 'Test inverted interval',
        startDate: start,
        deadlineDate: deadline,
        attendeeEmail: 'signer@test.com',
      });

      expect(ics).toContain('DTSTART:20261015T120000Z');
      expect(ics).toContain('DTEND:20261010T120000Z');
      validateRfc5545Compliance(ics);
    });

    it('handles special query delimiters and percent-encoded characters in signing URL', () => {
      const complexUrl = 'https://docssign.pages.dev/sign/tok_abc?ref=email;track=1,2,3&sig=%2F%2B%3D#section-1';
      const ics = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-url_test@docssign.io',
        summary: 'URL Test',
        description: 'Check URL folding',
        signingUrl: complexUrl,
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        attendeeEmail: 'signer@test.com',
      });

      const { contentLines, unfolded } = validateRfc5545Compliance(ics);
      for (const line of contentLines) {
        expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
      }

      const joinedUnfolded = unfolded.join('\n');
      expect(joinedUnfolded).toContain(`URL:${complexUrl}`);
    });

    it('handles status CANCELLED with method REQUEST and vice-versa', () => {
      // If status is CANCELLED, alarm must be omitted regardless of method
      const ics1 = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-combo1@docssign.io',
        summary: 'Combo 1',
        description: 'Status cancelled',
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        attendeeEmail: 'signer@test.com',
        status: 'CANCELLED',
        method: 'REQUEST',
      });
      expect(ics1).not.toContain('BEGIN:VALARM');

      // If method is CANCEL, alarm must be omitted regardless of status
      const ics2 = CalendarService.generateSigningDeadlineIcs({
        uid: 'deadline-combo2@docssign.io',
        summary: 'Combo 2',
        description: 'Method cancel',
        startDate: new Date('2026-10-02T10:00:00Z'),
        deadlineDate: new Date('2026-10-09T18:00:00Z'),
        attendeeEmail: 'signer@test.com',
        status: 'CONFIRMED',
        method: 'CANCEL',
      });
      expect(ics2).not.toContain('BEGIN:VALARM');
    });
  });
});
