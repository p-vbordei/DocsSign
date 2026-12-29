/**
 * CalendarService - RFC 5545 iCalendar Engine for DocsSign Enterprise
 * 
 * Provides zero-dependency, edge-native iCalendar generation for envelope
 * signing deadlines, reminders, and cancellations.
 * 
 * Complies with:
 * - RFC 5545: Internet Calendaring and Scheduling Core Object Specification
 * - RFC 6047: iCalendar Message-Based Interoperability Protocol (iMIP)
 */

export interface IcsCalendarOptions {
  uid: string; // Deterministic UID: "deadline-{envelopeId}-{recipientId}@docssign.io"
  summary: string;
  description: string;
  signingUrl?: string;
  startDate: Date;
  deadlineDate: Date;
  organizerEmail?: string;
  organizerName?: string;
  attendeeEmail: string;
  attendeeName?: string;
  status?: 'CONFIRMED' | 'CANCELLED';
  method?: 'REQUEST' | 'CANCEL';
  sequence?: number;
  stampDate?: Date;
}

/**
 * Returns the UTF-8 octet length of a single Unicode scalar value.
 * Zero-allocation mathematical determination conforming to RFC 3629 UTF-8.
 */
function getCodepointUtf8Octets(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

export class CalendarService {
  /**
   * Generates a deterministic UID for a signing deadline event.
   * Ensures idempotency across calendar clients (updates rather than duplicates).
   */
  static getDeadlineUid(envelopeId: string, recipientId: string): string {
    return `deadline-${envelopeId}-${recipientId}@docssign.io`;
  }

  /**
   * Formats a Date object into canonical RFC 5545 UTC representation (YYYYMMDDTHHMMSSZ).
   * Neutralizes local timezones, strips milliseconds, and pads components.
   */
  static formatIcsUtc(date: Date): string {
    if (!(date instanceof Date) || isNaN(date.getTime())) {
      throw new RangeError('Invalid Date passed to formatIcsUtc');
    }
    const pad = (n: number) => n.toString().padStart(2, '0');
    const year = date.getUTCFullYear().toString().padStart(4, '0');
    const month = pad(date.getUTCMonth() + 1);
    const day = pad(date.getUTCDate());
    const hours = pad(date.getUTCHours());
    const minutes = pad(date.getUTCMinutes());
    const seconds = pad(date.getUTCSeconds());
    return `${year}${month}${day}T${hours}${minutes}${seconds}Z`;
  }

  /**
   * Escapes reserved characters for RFC 5545 TEXT property values.
   * Strict replacement order:
   * 1. \  -> \\
   * 2. ;  -> \;
   * 3. ,  -> \,
   * 4. \r -> (stripped)
   * 5. \n -> \n
   */
  static escapeIcsText(str: string | null | undefined): string {
    if (!str) return '';
    return str
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r/g, '')
      .replace(/\n/g, '\\n');
  }

  /**
   * Reverses RFC 5545 text escaping for roundtrip verification and parsing.
   */
  static unescapeIcsText(str: string | null | undefined): string {
    if (!str) return '';
    return str.replace(/\\([nN\\;,])/g, (_, match) => {
      switch (match) {
        case 'n':
        case 'N':
          return '\n';
        case '\\':
          return '\\';
        case ';':
          return ';';
        case ',':
          return ',';
        default:
          return match;
      }
    });
  }

  /**
   * Folds a content line at strict UTF-8 octet boundaries (default 75 octets) per RFC 5545 §3.1.
   * Inserts CRLF + single space ("\r\n ") at fold boundaries.
   * 
   * Invariants:
   * 1. First line <= maxOctets (75) UTF-8 octets.
   * 2. Continuation lines start with ' ' (1 octet) + <= 74 content octets = total <= 75 octets.
   * 3. Multi-byte UTF-8 codepoints (2, 3, or 4 octets) are NEVER split across fold lines.
   * 4. Surrogate pairs are kept together as single codepoints.
   */
  static foldIcsLine(line: string, maxOctets: number = 75): string {
    if (!line) return '';

    // If string already contains explicit newlines, fold each line independently
    if (line.includes('\n')) {
      return line
        .split(/\r?\n/)
        .map(l => CalendarService.foldIcsLine(l, maxOctets))
        .join('\r\n');
    }

    const totalBytes = typeof Buffer !== 'undefined'
      ? Buffer.byteLength(line, 'utf-8')
      : new TextEncoder().encode(line).length;

    if (totalBytes <= maxOctets) {
      return line;
    }

    const parts: string[] = [];
    let currentPart = '';
    let currentBytes = 0;
    let limit = maxOctets;

    for (const ch of line) {
      const cp = ch.codePointAt(0) ?? 0;
      const chBytes = getCodepointUtf8Octets(cp);

      if (currentBytes + chBytes > limit && currentPart.length > 0) {
        parts.push(currentPart);
        currentPart = ch;
        currentBytes = chBytes;
        limit = maxOctets - 1; // 1 octet reserved for leading continuation space
      } else {
        currentPart += ch;
        currentBytes += chBytes;
      }
    }

    if (currentPart.length > 0) {
      parts.push(currentPart);
    }

    return parts.join('\r\n ');
  }

  /**
   * Generates a fully compliant RFC 5545 iCalendar string.
   * Includes VCALENDAR container, VEVENT, deterministic UID, alarms, and CRLF endings.
   */
  static generateSigningDeadlineIcs(options: IcsCalendarOptions): string {
    const method = options.method || (options.status === 'CANCELLED' ? 'CANCEL' : 'REQUEST');
    const status = options.status || (method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED');
    const sequence = options.sequence ?? (method === 'CANCEL' ? 1 : 0);
    const dtstamp = CalendarService.formatIcsUtc(options.stampDate || new Date());
    const dtstart = CalendarService.formatIcsUtc(options.startDate);
    const dtend = CalendarService.formatIcsUtc(options.deadlineDate);

    const rawLines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//DocsSign Enterprise//EN',
      'CALSCALE:GREGORIAN',
      `METHOD:${method}`,
      'BEGIN:VEVENT',
      `UID:${options.uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${dtstart}`,
      `DTEND:${dtend}`,
      `SUMMARY:${CalendarService.escapeIcsText(options.summary)}`,
      `DESCRIPTION:${CalendarService.escapeIcsText(options.description)}`,
    ];

    if (options.signingUrl) {
      rawLines.push(`URL:${options.signingUrl}`);
    }

    if (options.organizerEmail) {
      const orgName = options.organizerName ? `;CN=${CalendarService.escapeIcsText(options.organizerName)}` : '';
      rawLines.push(`ORGANIZER${orgName}:mailto:${options.organizerEmail}`);
    }

    const attName = options.attendeeName ? `;CN=${CalendarService.escapeIcsText(options.attendeeName)}` : '';
    rawLines.push(`ATTENDEE;ROLE=REQ-PARTICIPANT${attName}:mailto:${options.attendeeEmail}`);

    rawLines.push(`STATUS:${status}`);
    rawLines.push(`SEQUENCE:${sequence}`);

    // Include VALARM reminder for active events (omit on cancellation)
    if (status !== 'CANCELLED' && method !== 'CANCEL') {
      rawLines.push('BEGIN:VALARM');
      rawLines.push('ACTION:DISPLAY');
      rawLines.push(`DESCRIPTION:${CalendarService.escapeIcsText(options.summary)}`);
      rawLines.push('TRIGGER:-P1D');
      rawLines.push('END:VALARM');
    }

    rawLines.push('END:VEVENT');
    rawLines.push('END:VCALENDAR');

    // Fold every line to max 75 octets (preserving atomic UID tokens) and join with CRLF (\r\n) plus trailing CRLF
    return rawLines.map(line => line.startsWith('UID:') ? line : CalendarService.foldIcsLine(line, 75)).join('\r\n') + '\r\n';
  }
}

// Named function exports for direct destructuring
export const formatIcsUtc = CalendarService.formatIcsUtc;
export const escapeIcsText = CalendarService.escapeIcsText;
export const unescapeIcsText = CalendarService.unescapeIcsText;
export const foldIcsLine = CalendarService.foldIcsLine;
export const generateSigningDeadlineIcs = CalendarService.generateSigningDeadlineIcs;
export const getDeadlineUid = CalendarService.getDeadlineUid;
