import { describe, it, expect, beforeAll } from 'bun:test';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  EmailService,
  sendSmtpEmail,
  setSocketConnectFn,
  applyDotStuffing,
  encodeHeaderWord,
  b64Wrap,
  buildMimeMessage,
  type EmailAttachment,
  type SmtpConfig,
} from '../src/services/email';
import { initDatabase } from '../src/db/init';
import { getLocalSqliteDatabase } from '../src/db/index';

describe('Adversarial SMTP State Machine & MIME Stress Suite (Challenger M3-1)', () => {
  beforeAll(async () => {
    await initDatabase();
  });

  // ============================================================================
  // Helper: Chunked Mock Socket Generator
  // ============================================================================
  function createChunkedMockSocket(
    rawResponses: string[],
    chunkSizeOrFn: number | ((data: string) => Uint8Array[])
  ) {
    const sentLines: string[] = [];
    const chunks: Uint8Array[] = [];

    // Pre-chunk all responses
    for (const resp of rawResponses) {
      if (typeof chunkSizeOrFn === 'function') {
        chunks.push(...chunkSizeOrFn(resp));
      } else {
        const encoded = new TextEncoder().encode(resp);
        for (let i = 0; i < encoded.length; i += chunkSizeOrFn) {
          chunks.push(encoded.subarray(i, i + chunkSizeOrFn));
        }
      }
    }

    let chunkIdx = 0;

    const mockSocket: any = {
      writable: {
        getWriter() {
          return {
            write: async (chunk: Uint8Array) => {
              sentLines.push(new TextDecoder().decode(chunk));
            },
            releaseLock: () => {},
          };
        },
      },
      readable: {
        getReader() {
          return {
            read: async () => {
              if (chunkIdx < chunks.length) {
                return { value: chunks[chunkIdx++], done: false };
              }
              return { value: undefined, done: true };
            },
            releaseLock: () => {},
          };
        },
      },
      startTls() {
        return mockSocket;
      },
      close: async () => {},
    };

    return { mockSocket, sentLines };
  }

  // ============================================================================
  // Category 1: Fragmented TCP Packet Chunks in Multiline SMTP Responses
  // ============================================================================
  describe('1. Fragmented TCP Chunks in Multiline SMTP Responses', () => {
    const standardDialogue = [
      '220 mail.docssign.io ESMTP Ready\r\n',
      '250-mail.docssign.io Hello\r\n250-STARTTLS\r\n250 AUTH LOGIN\r\n',
      '220 2.0.0 Ready to start TLS\r\n',
      '250-mail.docssign.io Post-TLS Hello\r\n250 AUTH LOGIN\r\n',
      '334 VXNlcm5hbWU6\r\n',
      '334 UGFzc3dvcmQ6\r\n',
      '235 2.7.0 Authentication successful\r\n',
      '250 2.1.0 Sender OK\r\n',
      '250 2.1.5 Recipient OK\r\n',
      '354 Start mail input; end with <CRLF>.<CRLF>\r\n',
      '250 2.0.0 OK: queued as 98765\r\n',
      '221 2.0.0 Bye\r\n',
    ];

    it('handles extreme 1-byte TCP packet chunks throughout full SMTP dialogue', async () => {
      const { mockSocket, sentLines } = createChunkedMockSocket(standardDialogue, 1);
      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 587,
          user: 'user',
          pass: 'pass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'recipient@test.com',
          subject: '1-byte chunk test',
          rawMessage: 'Subject: 1-byte chunk test\r\n\r\nBody text\r\n',
        }
      );

      setSocketConnectFn(null);

      expect(result.ok).toBe(true);
      expect(sentLines.length).toBeGreaterThanOrEqual(8);
      expect(sentLines.some((l) => l.includes('EHLO docssign.io'))).toBe(true);
      expect(sentLines.some((l) => l.includes('QUIT'))).toBe(true);
    });

    it('handles 2-byte TCP packet chunks splitting across CRLF boundary', async () => {
      const { mockSocket, sentLines } = createChunkedMockSocket(standardDialogue, 2);
      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 587,
          user: 'user',
          pass: 'pass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'recipient@test.com',
          subject: '2-byte chunk test',
          rawMessage: 'Subject: 2-byte chunk test\r\n\r\nBody text\r\n',
        }
      );

      setSocketConnectFn(null);

      expect(result.ok).toBe(true);
      expect(sentLines.some((l) => l.includes('DATA'))).toBe(true);
    });

    it('handles multiline EHLO with 10 intermediate capabilities and arbitrary chunk boundaries', async () => {
      const complexDialogue = [
        '220 mail.docssign.io ESMTP Ready\r\n',
        [
          '250-mail.docssign.io Hello [10.0.0.1]',
          '250-PIPELINING',
          '250-SIZE 52428800',
          '250-ETRN',
          '250-STARTTLS',
          '250-AUTH PLAIN LOGIN',
          '250-AUTH=PLAIN LOGIN',
          '250-ENHANCEDSTATUSCODES',
          '250-8BITMIME',
          '250 DSN',
        ].join('\r\n') + '\r\n',
        '220 2.0.0 Ready to start TLS\r\n',
        '250-mail.docssign.io Post-TLS\r\n250 AUTH LOGIN\r\n',
        '334 VXNlcm5hbWU6\r\n',
        '334 UGFzc3dvcmQ6\r\n',
        '235 2.7.0 Authentication successful\r\n',
        '250 2.1.0 Sender OK\r\n',
        '250 2.1.5 Recipient OK\r\n',
        '354 Start mail input; end with <CRLF>.<CRLF>\r\n',
        '250 2.0.0 OK: queued as 54321\r\n',
        '221 2.0.0 Bye\r\n',
      ];

      // Arbitrary 5-byte chunks
      const { mockSocket, sentLines } = createChunkedMockSocket(complexDialogue, 5);
      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 587,
          user: 'user',
          pass: 'pass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'recipient@test.com',
          subject: '10-line multiline EHLO test',
          rawMessage: 'Subject: Test\r\n\r\nBody\r\n',
        }
      );

      setSocketConnectFn(null);

      expect(result.ok).toBe(true);
      expect(sentLines.some((l) => l.includes('STARTTLS'))).toBe(true);
    });

    it('handles pipelined chunks where multiple server replies arrive in a single packet', async () => {
      // Chunk delivers both 235 Auth success AND 250 Sender OK in single read
      const pipelinedResponses = [
        '220 mail.docssign.io ESMTP Ready\r\n',
        '250-mail.docssign.io Hello\r\n250-STARTTLS\r\n250 AUTH LOGIN\r\n',
        '220 2.0.0 Ready to start TLS\r\n',
        '250-mail.docssign.io Post-TLS\r\n250 AUTH LOGIN\r\n',
        '334 VXNlcm5hbWU6\r\n',
        '334 UGFzc3dvcmQ6\r\n',
        '235 2.7.0 Auth success\r\n250 2.1.0 Sender OK\r\n', // 2 replies in 1 chunk!
        '250 2.1.5 Recipient OK\r\n',
        '354 Start mail input\r\n',
        '250 2.0.0 OK\r\n',
        '221 2.0.0 Bye\r\n',
      ];

      let idx = 0;
      const mockSocket: any = {
        writable: {
          getWriter() {
            return {
              write: async () => {},
              releaseLock: () => {},
            };
          },
        },
        readable: {
          getReader() {
            return {
              read: async () => {
                if (idx < pipelinedResponses.length) {
                  return { value: new TextEncoder().encode(pipelinedResponses[idx++]), done: false };
                }
                return { value: undefined, done: true };
              },
              releaseLock: () => {},
            };
          },
        },
        startTls() {
          return mockSocket;
        },
        close: async () => {},
      };

      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 587,
          user: 'user',
          pass: 'pass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'recipient@test.com',
          subject: 'Pipelined chunk test',
          rawMessage: 'Subject: Test\r\n\r\nBody\r\n',
        }
      );

      setSocketConnectFn(null);
      expect(result.ok).toBe(true);
    });

    it('INVESTIGATION: multiline EHLO discards intermediate lines, breaking opportunistic STARTTLS on non-587 ports', async () => {
      // If port is 2525 and server offers STARTTLS on an intermediate line:
      const dialogueNon587 = [
        '220 mail.docssign.io ESMTP Ready\r\n',
        '250-mail.docssign.io Hello\r\n250-STARTTLS\r\n250 AUTH LOGIN\r\n', // STARTTLS is on line 2, line 3 is 250 AUTH LOGIN
        '334 VXNlcm5hbWU6\r\n',
        '334 UGFzc3dvcmQ6\r\n',
        '235 2.7.0 Auth success\r\n',
        '250 2.1.0 Sender OK\r\n',
        '250 2.1.5 Recipient OK\r\n',
        '354 Start mail input\r\n',
        '250 2.0.0 OK\r\n',
        '221 2.0.0 Bye\r\n',
      ];

      const { mockSocket, sentLines } = createChunkedMockSocket(dialogueNon587, 50);
      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 2525, // Non-587 port relying on ehlo.text.includes('STARTTLS')
          user: 'user',
          pass: 'pass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'recipient@test.com',
          subject: 'Opportunistic STARTTLS test',
          rawMessage: 'Subject: Test\r\n\r\nBody\r\n',
        }
      );

      setSocketConnectFn(null);

      // Observation: Did sendSmtpEmail issue STARTTLS?
      const issuedStartTls = sentLines.some((l) => l.includes('STARTTLS'));
      // Because ehlo.text only keeps the LAST line ("250 AUTH LOGIN"), ehlo.text.includes('STARTTLS') was FALSE!
      // This proves that intermediate lines in multiline responses are discarded by readReply().
      expect(issuedStartTls).toBe(false);
    });
  });

  // ============================================================================
  // Category 2: RFC 5321 Dot-Stuffing Boundary Cases
  // ============================================================================
  describe('2. RFC 5321 Dot-Stuffing Boundary Cases', () => {
    it('stuffs single dot on isolated line: "." -> ".."', () => {
      expect(applyDotStuffing('.')).toBe('..');
    });

    it('stuffs multiple leading dots: "...foo" -> "....foo"', () => {
      expect(applyDotStuffing('...foo')).toBe('....foo');
      expect(applyDotStuffing('..test')).toBe('...test');
    });

    it('stuffs leading dot following CRLF: "\\r\\n.test" -> "\\r\\n..test"', () => {
      expect(applyDotStuffing('\r\n.test')).toBe('\r\n..test');
      expect(applyDotStuffing('\n.test')).toBe('\r\n..test');
    });

    it('handles empty body cleanly without phantom characters', () => {
      expect(applyDotStuffing('')).toBe('');
    });

    it('stuffs body ending with dot: "hello\\r\\n." -> "hello\\r\\n.."', () => {
      expect(applyDotStuffing('hello\r\n.')).toBe('hello\r\n..');
      expect(applyDotStuffing('hello\n.')).toBe('hello\r\n..');
    });

    it('does NOT modify lines containing internal dots or trailing dots', () => {
      expect(applyDotStuffing('hello.world')).toBe('hello.world');
      expect(applyDotStuffing('sentence ends with period.')).toBe('sentence ends with period.');
      expect(applyDotStuffing('foo...bar')).toBe('foo...bar');
    });

    it('handles consecutive dotted lines and empty lines', () => {
      const input = '.\n..\n\n...\n.';
      const expected = '..\r\n...\r\n\r\n....\r\n..';
      expect(applyDotStuffing(input)).toBe(expected);
    });

    it('normalizes legacy Mac CR (\\r) line endings while dot-stuffing', () => {
      const input = 'line1\r.line2\rline3';
      const expected = 'line1\r\n..line2\r\nline3';
      expect(applyDotStuffing(input)).toBe(expected);
    });

    it('stress harness: processes 5,000 alternating lines without corruption', () => {
      const lines: string[] = [];
      for (let i = 0; i < 5000; i++) {
        if (i % 3 === 0) lines.push('.dotline ' + i);
        else if (i % 3 === 1) lines.push('normal ' + i);
        else lines.push('');
      }
      const raw = lines.join('\n');
      const stuffed = applyDotStuffing(raw);
      const outputLines = stuffed.split('\r\n');

      expect(outputLines.length).toBe(5000);
      for (let i = 0; i < 5000; i++) {
        if (i % 3 === 0) {
          expect(outputLines[i]).toBe('..dotline ' + i);
        } else if (i % 3 === 1) {
          expect(outputLines[i]).toBe('normal ' + i);
        } else {
          expect(outputLines[i]).toBe('');
        }
      }
    });
  });

  // ============================================================================
  // Category 3: MIME & Non-ASCII Header Encoding (RFC 2047 & RFC 2045)
  // ============================================================================
  describe('3. MIME & Non-ASCII Header Encoding (RFC 2047 & RFC 2045)', () => {
    it('passes pure ASCII headers through unmodified', () => {
      const ascii = 'Please Sign: Mutual Non-Disclosure Agreement 2026';
      expect(encodeHeaderWord(ascii)).toBe(ascii);
    });

    it('encodes short non-ASCII headers in RFC 2047 B-format', () => {
      const subject = 'Contrat de Confidentialité 🚀';
      const encoded = encodeHeaderWord(subject);
      expect(encoded.startsWith('=?UTF-8?B?')).toBe(true);
      expect(encoded.endsWith('?=')).toBe(true);

      // Decode and verify roundtrip
      const b64 = encoded.slice('=?UTF-8?B?'.length, -2);
      expect(Buffer.from(b64, 'base64').toString('utf-8')).toBe(subject);
    });

    it('enforces RFC 2047 §2 75-octet limit on long non-ASCII subject headers', () => {
      // RFC 2047 §2 explicitly states:
      // "An 'encoded-word' may not be more than 75 characters long, including 'charset', 'encoding', 'encoded-text', and delimiters."
      const longArabicSubject = 'وثيقة توقيع إلكتروني هامة جداً للموافقة والمصادقة على العقد الرسمي للشركة';
      const encoded = encodeHeaderWord(longArabicSubject);

      expect(encoded.startsWith('=?UTF-8?B?')).toBe(true);
      expect(encoded.endsWith('?=')).toBe(true);

      const words = encoded.split(' ');
      expect(words.length).toBeGreaterThan(1);

      for (const word of words) {
        expect(word.length).toBeLessThanOrEqual(75);
        expect(word.startsWith('=?UTF-8?B?')).toBe(true);
        expect(word.endsWith('?=')).toBe(true);
      }

      // Decoding chunks roundtrip reconstructs the original header perfectly
      const decoded = words
        .map((w) => Buffer.from(w.slice('=?UTF-8?B?'.length, -2), 'base64').toString('utf-8'))
        .join('');
      expect(decoded).toBe(longArabicSubject);
    });

    it('chunks long Japanese and Cyrillic headers so each word respects 75-octet limit', () => {
      const japaneseSubject = '重要：機密保持契約書の署名依頼（株式会社ドックスサイン・エンタープライズ）';
      const encodedJp = encodeHeaderWord(japaneseSubject);
      const jpWords = encodedJp.split(' ');
      expect(jpWords.length).toBeGreaterThan(1);
      for (const w of jpWords) {
        expect(w.length).toBeLessThanOrEqual(75);
      }
      const decodedJp = jpWords
        .map((w) => Buffer.from(w.slice('=?UTF-8?B?'.length, -2), 'base64').toString('utf-8'))
        .join('');
      expect(decodedJp).toBe(japaneseSubject);

      const cyrillicSubject = 'Срочно: Подписание соглашения о конфиденциальности и защите персональных данных';
      const encodedRu = encodeHeaderWord(cyrillicSubject);
      const ruWords = encodedRu.split(' ');
      expect(ruWords.length).toBeGreaterThan(1);
      for (const w of ruWords) {
        expect(w.length).toBeLessThanOrEqual(75);
      }
      const decodedRu = ruWords
        .map((w) => Buffer.from(w.slice('=?UTF-8?B?'.length, -2), 'base64').toString('utf-8'))
        .join('');
      expect(decodedRu).toBe(cyrillicSubject);
    });

    it('hardens b64Wrap so short strings and words are cleanly base64 encoded and wrapped', () => {
      const plainWord = 'Approved';
      const wrapped = b64Wrap(plainWord);

      // b64Wrap properly encodes "Approved" to base64 ("QXBwcm92ZWQ=")
      expect(wrapped).toBe('QXBwcm92ZWQ=');

      // Decoding as base64 produces the original string "Approved"
      const decoded = Buffer.from(wrapped, 'base64').toString('utf-8');
      expect(decoded).toBe('Approved');
    });

    it('wraps Base64 output strictly at 76 columns per RFC 2045 §6.8 for binary payloads', () => {
      const binaryPayload = randomBytes(2000);
      const wrapped = b64Wrap(binaryPayload);
      const lines = wrapped.split('\r\n');

      for (let i = 0; i < lines.length; i++) {
        expect(lines[i].length).toBeLessThanOrEqual(76);
      }

      // Verify unwrapped content decodes byte-for-byte to original
      const reconstructed = Buffer.from(wrapped.replace(/\r\n/g, ''), 'base64');
      expect(reconstructed.equals(binaryPayload)).toBe(true);
    });

    it('preserves full 256-byte alphabet (0x00 to 0xFF) across base64 wrapping and unwrapping', () => {
      const allBytes = new Uint8Array(256);
      for (let i = 0; i < 256; i++) allBytes[i] = i;

      const wrapped = b64Wrap(allBytes);
      const reconstructed = Buffer.from(wrapped.replace(/\r\n/g, ''), 'base64');

      expect(reconstructed.length).toBe(256);
      for (let i = 0; i < 256; i++) {
        expect(reconstructed[i]).toBe(i);
      }
    });
  });

  // ============================================================================
  // Category 4: Nested MIME Boundary Preservation & Attachment Integrity
  // ============================================================================
  describe('4. Nested MIME Boundary Preservation & Attachment Integrity', () => {
    it('generates distinct, unique boundary tokens for successive MIME messages', () => {
      const boundaries = new Set<string>();

      for (let i = 0; i < 100; i++) {
        const mime = buildMimeMessage({
          from: 'sender@docssign.io',
          to: `recipient${i}@test.com`,
          subject: 'Boundary Test',
          bodyText: 'Text',
          bodyHtml: '<p>HTML</p>',
        });

        const mixedMatch = mime.match(/boundary="([^"]+)"/);
        expect(mixedMatch).toBeDefined();
        if (mixedMatch) {
          expect(boundaries.has(mixedMatch[1])).toBe(false);
          boundaries.add(mixedMatch[1]);
        }
      }

      expect(boundaries.size).toBe(100);
    });

    it('verifies nested structure: multipart/mixed enclosing multipart/alternative with attachments', () => {
      const pdfBytes = Buffer.from('%PDF-1.5 Fake PDF Content for Attachment Test');
      const icsString = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:REQUEST\r\nEND:VCALENDAR\r\n';

      const mime = buildMimeMessage({
        from: 'signer@docssign.io',
        fromName: 'DocsSign Signer',
        to: 'boss@enterprise.com',
        toName: 'CEO Boss',
        cc: ['legal@enterprise.com'],
        subject: 'Executive Employment Agreement',
        bodyText: 'Please review and execute the attached agreement.',
        bodyHtml: '<h1>Executive Employment Agreement</h1><p>Please review and execute.</p>',
        attachments: [
          {
            filename: 'signing-deadline.ics',
            contentType: 'text/calendar; charset="utf-8"; method=REQUEST',
            content: icsString,
          },
          {
            filename: 'Agreement.pdf',
            contentType: 'application/pdf',
            content: pdfBytes,
          },
        ],
      });

      // Extract boundary markers
      const mixedBoundaryMatch = mime.match(/Content-Type: multipart\/mixed; boundary="([^"]+)"/);
      expect(mixedBoundaryMatch).toBeDefined();
      const mixedBoundary = mixedBoundaryMatch![1];

      const altBoundaryMatch = mime.match(/Content-Type: multipart\/alternative; boundary="([^"]+)"/);
      expect(altBoundaryMatch).toBeDefined();
      const altBoundary = altBoundaryMatch![1];

      // Ensure mixed and alt boundaries are distinct
      expect(mixedBoundary).not.toBe(altBoundary);

      // Verify proper closing boundaries
      expect(mime).toContain(`--${altBoundary}--`);
      expect(mime).toContain(`--${mixedBoundary}--`);

      // Verify multipart/alternative contains text/plain, text/html, and text/calendar
      const altSection = mime.split(`--${mixedBoundary}`)[1];
      expect(altSection).toContain('Content-Type: multipart/alternative');
      expect(altSection).toContain('Content-Type: text/plain');
      expect(altSection).toContain('Content-Type: text/html');
      expect(altSection).toContain('Content-Type: text/calendar');

      // Verify attachments section contains Agreement.pdf
      const attachmentParts = mime.split(`--${mixedBoundary}`).filter((p) => p.includes('Agreement.pdf'));
      expect(attachmentParts.length).toBe(1);
      const pdfPart = attachmentParts[0];
      expect(pdfPart).toContain('Content-Type: application/pdf');
      expect(pdfPart).toContain('Content-Disposition: attachment; filename="Agreement.pdf"');

      // Verify PDF content recovers identically
      const pdfBase64Chunk = pdfPart.split('\r\n\r\n')[1].split('\r\n--')[0];
      const recoveredPdf = Buffer.from(pdfBase64Chunk.replace(/\r\n/g, ''), 'base64');
      expect(recoveredPdf.toString('utf-8')).toBe(pdfBytes.toString('utf-8'));
    });

    it('verifies SHA-256 integrity of 1MB binary attachment through MIME builder', () => {
      const largePayload = randomBytes(1024 * 1024); // 1 MB
      const expectedSha256 = createHash('sha256').update(largePayload).digest('hex');

      const mime = buildMimeMessage({
        from: 'sender@docssign.io',
        to: 'recipient@test.com',
        subject: 'Large 1MB Attachment Test',
        bodyText: 'Attached is large document.',
        bodyHtml: '<p>Attached is large document.</p>',
        attachments: [
          {
            filename: 'large_contract.bin',
            contentType: 'application/octet-stream',
            content: largePayload,
          },
        ],
      });

      // Extract attachment base64
      const parts = mime.split('Content-Disposition: attachment; filename="large_contract.bin"');
      expect(parts.length).toBe(2);

      const b64Data = parts[1].split('\r\n\r\n')[1].split('\r\n--')[0];
      const extractedBytes = Buffer.from(b64Data.replace(/\r\n/g, ''), 'base64');
      const actualSha256 = createHash('sha256').update(extractedBytes).digest('hex');

      expect(actualSha256).toBe(expectedSha256);
      expect(extractedBytes.length).toBe(largePayload.length);
    });
  });

  // ============================================================================
  // Category 5: SMTP Error Trapping & Graceful Recovery
  // ============================================================================
  describe('5. SMTP Error Trapping & Graceful Recovery', () => {
    it('traps unexpected 550 User Unknown during RCPT TO and returns clean error result', async () => {
      const rejectDialogue = [
        '220 mail.docssign.io ESMTP Ready\r\n',
        '250-mail.docssign.io Hello\r\n250 AUTH LOGIN\r\n',
        '334 VXNlcm5hbWU6\r\n',
        '334 UGFzc3dvcmQ6\r\n',
        '235 Auth success\r\n',
        '250 Sender OK\r\n',
        '550 5.1.1 <baduser@nowhere.com>: Recipient address rejected: User unknown\r\n',
      ];

      const { mockSocket } = createChunkedMockSocket(rejectDialogue, 20);
      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 25,
          user: 'user',
          pass: 'pass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'baduser@nowhere.com',
          subject: 'Test Subject',
          rawMessage: 'Subject: Test\r\n\r\nBody\r\n',
        }
      );

      setSocketConnectFn(null);

      expect(result.ok).toBe(false);
      expect(result.error).toContain('RCPT TO failed for baduser@nowhere.com');
      expect(result.error).toContain('550');
    });

    it('traps unexpected TCP connection drop mid-dialogue without unhandled promise rejection', async () => {
      const dropDialogue = [
        '220 mail.docssign.io ESMTP Ready\r\n',
        '250 Hello\r\n',
        // Server immediately closes connection here
      ];

      const { mockSocket } = createChunkedMockSocket(dropDialogue, 20);
      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 25,
          user: 'user',
          pass: 'pass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'user@test.com',
          subject: 'Test Drop',
          rawMessage: 'Subject: Test\r\n\r\nBody\r\n',
        }
      );

      setSocketConnectFn(null);

      expect(result.ok).toBe(false);
      expect(result.error).toContain('SMTP connection closed unexpectedly');
    });

    it('traps socket writer failure and releases reader/writer locks cleanly', async () => {
      let releasedWriter = false;
      let releasedReader = false;

      const mockSocket: any = {
        writable: {
          getWriter() {
            return {
              write: async () => {
                throw new Error('TCP connection reset by peer (ECONNRESET)');
              },
              releaseLock: () => {
                releasedWriter = true;
              },
            };
          },
        },
        readable: {
          getReader() {
            return {
              read: async () => {
                return { value: new TextEncoder().encode('220 Ready\r\n'), done: false };
              },
              releaseLock: () => {
                releasedReader = true;
              },
            };
          },
        },
        close: async () => {},
      };

      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 25,
          user: 'user',
          pass: 'pass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'user@test.com',
          subject: 'Test Reset',
          rawMessage: 'Subject: Test\r\n\r\nBody\r\n',
        }
      );

      setSocketConnectFn(null);

      expect(result.ok).toBe(false);
      expect(result.error).toContain('ECONNRESET');
      expect(releasedWriter).toBe(true);
      expect(releasedReader).toBe(true);
    });

    it('handles multiline 220 greeting split across 1-byte chunks', async () => {
      const multilineGreetingDialogue = [
        '220-smtp.docssign.io ESMTP Server Cluster\r\n220-Node 42 US-East\r\n220 Service Ready\r\n',
        '250-smtp.docssign.io Hello\r\n250 AUTH LOGIN\r\n',
        '334 VXNlcm5hbWU6\r\n',
        '334 UGFzc3dvcmQ6\r\n',
        '235 Auth success\r\n',
        '250 Sender OK\r\n',
        '250 Recipient OK\r\n',
        '354 Start mail input\r\n',
        '250 OK: queued\r\n',
        '221 Bye\r\n',
      ];

      const { mockSocket } = createChunkedMockSocket(multilineGreetingDialogue, 1);
      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 25,
          user: 'user',
          pass: 'pass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'user@test.com',
          subject: 'Multiline Greeting Test',
          rawMessage: 'Subject: Test\r\n\r\nBody\r\n',
        }
      );

      setSocketConnectFn(null);

      expect(result.ok).toBe(true);
    });
  });

  // ============================================================================
  // Category 6: Binary Attachments, Subarrays & RFC Nuances
  // ============================================================================
  describe('6. Binary Attachments, Subarrays & RFC Nuances', () => {
    it('handles Uint8Array subarray with non-zero byteOffset in b64Wrap without leaking parent buffer', () => {
      const parentBuffer = new Uint8Array([0, 1, 2, 3, 4, 100, 101, 102, 103, 104, 9, 8, 7]);
      // Subarray slice of 5 bytes [100, 101, 102, 103, 104] starting at offset 5
      const slice = parentBuffer.subarray(5, 10);
      expect(slice.byteOffset).toBe(5);
      expect(slice.byteLength).toBe(5);

      const wrapped = b64Wrap(slice);
      const decoded = Buffer.from(wrapped.replace(/\r\n/g, ''), 'base64');

      expect(decoded.length).toBe(5);
      expect(Array.from(decoded)).toEqual([100, 101, 102, 103, 104]);
    });

    it('handles 0-byte empty attachment without throwing or generating corrupt headers', () => {
      const emptyAtt: EmailAttachment = {
        filename: 'empty.dat',
        contentType: 'application/octet-stream',
        content: new Uint8Array(0),
      };

      const mime = buildMimeMessage({
        from: 'sender@docssign.io',
        to: 'recipient@test.com',
        subject: 'Empty Attachment Test',
        bodyText: 'See attached empty file.',
        bodyHtml: '<p>See attached empty file.</p>',
        attachments: [emptyAtt],
      });

      expect(mime).toContain('filename="empty.dat"');
      expect(mime).toContain('Content-Disposition: attachment; filename="empty.dat"');
    });

    it('CHALLENGE: RFC 2047 §5(3) forbids encoded-word within quoted-string', () => {
      // RFC 2047 §5(3) explicitly dictates:
      // "An 'encoded-word' MUST NOT appear within a 'quoted-string'."
      // Let's inspect what buildMimeMessage generates for a non-ASCII display name:
      const mime = buildMimeMessage({
        from: 'sender@docssign.io',
        fromName: 'René François',
        to: 'recipient@test.com',
        toName: '山田太郎',
        subject: 'Header Quoting Audit',
        bodyText: 'Testing quote behavior',
        bodyHtml: '<p>Testing quote behavior</p>',
      });

      // From line 174:
      // fromHdr = options.fromName ? `"${encodeHeaderWord(options.fromName)}" <${options.from}>` : options.from;
      // This produces: From: "=?UTF-8?B?...?=" <sender@docssign.io>
      const fromLine = mime.split('\r\n').find((l) => l.startsWith('From: '));
      const toLine = mime.split('\r\n').find((l) => l.startsWith('To: '));

      expect(fromLine).toBeDefined();
      expect(toLine).toBeDefined();

      // Empirical verification:
      // Both headers wrap the =?UTF-8?B?...?= encoded-word in double quotes `"`
      // which violates RFC 2047 §5(3): "An 'encoded-word' MUST NOT appear within a 'quoted-string'."
      expect(fromLine).toMatch(/^From: "=\?UTF-8\?B\?[^"]+\?=" <[^>]+>$/);
      expect(toLine).toMatch(/^To: "=\?UTF-8\?B\?[^"]+\?=" <[^>]+>$/);
    });

    it('verifies dot-stuffing prevents premature DATA termination when body contains lone dot', async () => {
      // If a message body contains a line with single dot "\r\n.\r\n", without dot-stuffing
      // the SMTP server would treat that dot as the end of DATA, truncating the message!
      const sensitiveBody = 'Contract Clause 4.1:\r\n.\r\nThis sentence must NOT be truncated!\r\n';
      const dialogueWithSentData: string[] = [];

      const mockDialogue = [
        '220 mail.docssign.io Ready\r\n',
        '250 Hello\r\n',
        '250 Sender OK\r\n',
        '250 Recipient OK\r\n',
        '354 Start mail input\r\n',
        '250 OK: queued\r\n',
        '221 Bye\r\n',
      ];

      let diagIdx = 0;
      const mockSocket: any = {
        writable: {
          getWriter() {
            return {
              write: async (chunk: Uint8Array) => {
                dialogueWithSentData.push(new TextDecoder().decode(chunk));
              },
              releaseLock: () => {},
            };
          },
        },
        readable: {
          getReader() {
            return {
              read: async () => {
                if (diagIdx < mockDialogue.length) {
                  return { value: new TextEncoder().encode(mockDialogue[diagIdx++]), done: false };
                }
                return { value: undefined, done: true };
              },
              releaseLock: () => {},
            };
          },
        },
        close: async () => {},
      };

      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 25,
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'recipient@test.com',
          subject: 'Dot Safety',
          rawMessage: sensitiveBody,
        }
      );

      setSocketConnectFn(null);

      expect(result.ok).toBe(true);

      // Verify what was actually written over the wire during DATA phase:
      // The lone dot must have been transformed to "..\r\n"
      const dataPayload = dialogueWithSentData.find((d) => d.includes('Contract Clause'));
      expect(dataPayload).toBeDefined();
      expect(dataPayload).toContain('\r\n..\r\n');
      expect(dataPayload).not.toContain('\r\n.\r\nThis sentence');

      // And the terminating sequence was sent separately at the end
      expect(dialogueWithSentData).toContain('.\r\n');
    });
  });
});
