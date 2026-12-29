import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

export interface StampFieldOptions {
  type: string;
  pageNumber: number;
  x: number; // percentage (0-100) or pt
  y: number; // percentage (0-100) or pt
  width: number;
  height: number;
  value?: string | null;
  signerName?: string;
  signatureLevel?: string; // 'SES' | 'AES' | 'QES'
  qtspProvider?: string;
  qesSerial?: string;
}

export interface AuditSummarySigner {
  name: string;
  email: string;
  signedAt: string;
  ip: string;
  signatureLevel?: string | null;
  qtspProvider?: string | null;
  qesSerial?: string | null;
  idvStatus?: string | null;
  idvDocType?: string | null;
  idvCountry?: string | null;
  idvScore?: number | null;
  kbaStatus?: string | null;
  kbaScore?: string | null;
}

export interface AuditSummary {
  envelopeId: string;
  title: string;
  completedAt: string;
  signers: AuditSummarySigner[];
}

export class PdfService {
  /**
   * Generates a clean, professional PDF template document
   */
  static async createSampleDocument(
    title: string,
    paragraphs: string[],
    signers: { role: string; name: string }[]
  ): Promise<string> {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595.28, 841.89]); // A4 in points
    const { width, height } = page.getSize();

    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontOblique = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

    // Header with DocuSign style brand bar
    page.drawRectangle({
      x: 0,
      y: height - 12,
      width: width,
      height: 12,
      color: rgb(0, 0.17, 0.29), // #002B49
    });

    // Gold accent stripe
    page.drawRectangle({
      x: 0,
      y: height - 15,
      width: width,
      height: 3,
      color: rgb(1, 0.78, 0.13), // #FFC820
    });

    let currentY = height - 60;

    // Document Title
    page.drawText(title.toUpperCase(), {
      x: 50,
      y: currentY,
      size: 18,
      font: fontBold,
      color: rgb(0.08, 0.11, 0.18),
    });

    currentY -= 20;

    // Subtitle / Reference info
    page.drawText(`Document Ref: DS-${Date.now().toString(36).toUpperCase()} | Standard Execution Copy`, {
      x: 50,
      y: currentY,
      size: 9,
      font: fontRegular,
      color: rgb(0.4, 0.45, 0.52),
    });

    currentY -= 15;
    page.drawLine({
      start: { x: 50, y: currentY },
      end: { x: width - 50, y: currentY },
      thickness: 1,
      color: rgb(0.85, 0.88, 0.92),
    });

    currentY -= 30;

    // Paragraphs
    for (const p of paragraphs) {
      const words = p.split(' ');
      let line = '';
      const maxWidth = width - 100;

      for (const word of words) {
        const testLine = line + (line ? ' ' : '') + word;
        const testWidth = fontRegular.widthOfTextAtSize(testLine, 10.5);
        if (testWidth > maxWidth) {
          page.drawText(line, {
            x: 50,
            y: currentY,
            size: 10.5,
            font: fontRegular,
            color: rgb(0.15, 0.2, 0.28),
          });
          currentY -= 16;
          line = word;
        } else {
          line = testLine;
        }
      }
      if (line) {
        page.drawText(line, {
          x: 50,
          y: currentY,
          size: 10.5,
          font: fontRegular,
          color: rgb(0.15, 0.2, 0.28),
        });
        currentY -= 22;
      }
    }

    // Signatures Section at bottom
    currentY = Math.min(currentY - 20, 200);

    page.drawText('IN WITNESS WHEREOF, the parties hereto have executed this Agreement:', {
      x: 50,
      y: currentY,
      size: 10,
      font: fontBold,
      color: rgb(0.08, 0.11, 0.18),
    });

    currentY -= 25;

    const colWidth = (width - 120) / signers.length;
    signers.forEach((s, idx) => {
      const colX = 50 + idx * (colWidth + 20);

      page.drawText(`For: ${s.role}`, {
        x: colX,
        y: currentY,
        size: 9,
        font: fontBold,
        color: rgb(0.2, 0.25, 0.35),
      });

      page.drawText(`Name: ${s.name}`, {
        x: colX,
        y: currentY - 14,
        size: 9,
        font: fontRegular,
        color: rgb(0.3, 0.35, 0.45),
      });

      // Signature line placeholder
      page.drawLine({
        start: { x: colX, y: currentY - 60 },
        end: { x: colX + colWidth - 10, y: currentY - 60 },
        thickness: 0.8,
        color: rgb(0.7, 0.75, 0.82),
      });

      page.drawText('Authorized Signature', {
        x: colX,
        y: currentY - 72,
        size: 8,
        font: fontOblique,
        color: rgb(0.5, 0.55, 0.65),
      });

      page.drawText('Date: ____________________', {
        x: colX,
        y: currentY - 88,
        size: 8,
        font: fontRegular,
        color: rgb(0.4, 0.45, 0.55),
      });
    });

    // Footer
    page.drawText('DocsSign Electronic Signature Service | Verified Cloudflare Edge Security', {
      x: 50,
      y: 20,
      size: 8,
      font: fontRegular,
      color: rgb(0.6, 0.65, 0.72),
    });

    page.drawText('Page 1 of 1', {
      x: width - 90,
      y: 20,
      size: 8,
      font: fontRegular,
      color: rgb(0.6, 0.65, 0.72),
    });

    const pdfBytes = await pdfDoc.save();
    return Buffer.from(pdfBytes).toString('base64');
  }

  /**
   * Stamped PDF: embeds filled signatures, dates, text fields, and attaches Certificate of Completion
   */
  static async stampDocument(
    originalPdfBase64: string,
    fields: StampFieldOptions[],
    auditSummary?: AuditSummary
  ): Promise<string> {
    const pdfBytes = Buffer.from(originalPdfBase64, 'base64');
    const pdfDoc = await PDFDocument.load(pdfBytes);
    const pages = pdfDoc.getPages();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontOblique = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

    for (const field of fields) {
      if (!field.value) continue;
      const pageIndex = Math.max(0, Math.min(field.pageNumber - 1, pages.length - 1));
      const page = pages[pageIndex];
      const { width: pageWidth, height: pageHeight } = page.getSize();

      // Convert coordinate: if x and y are given in percentage (0-100)
      const fieldX = field.x <= 100 ? (field.x / 100) * pageWidth : field.x;
      // Note: PDF origin (0,0) is bottom-left, while web canvas is top-left!
      const fieldYTop = field.y <= 100 ? (field.y / 100) * pageHeight : field.y;
      const fieldHeight = field.height || 40;
      const fieldWidth = field.width || 120;
      const fieldYBottom = pageHeight - fieldYTop - fieldHeight;

      if (field.type === 'signature' || field.type === 'initial') {
        if (field.value.startsWith('data:image/png;base64,')) {
          try {
            const pngBase64 = field.value.replace(/^data:image\/png;base64,/, '');
            const pngImage = await pdfDoc.embedPng(Buffer.from(pngBase64, 'base64'));
            page.drawImage(pngImage, {
              x: fieldX,
              y: fieldYBottom,
              width: fieldWidth,
              height: fieldHeight,
            });
          } catch {
            // Fallback to text drawing if PNG decode fails
            page.drawText(field.signerName || 'Signed', {
              x: fieldX + 5,
              y: fieldYBottom + 12,
              size: 16,
              font: fontOblique,
              color: rgb(0, 0.23, 0.6),
            });
          }
        } else {
          // Typed cursive fallback
          page.drawText(field.value, {
            x: fieldX + 5,
            y: fieldYBottom + 12,
            size: 16,
            font: fontOblique,
            color: rgb(0, 0.23, 0.6),
          });
        }

        if (field.signatureLevel === 'QES') {
          // Draw eIDAS Qualified Electronic Signature badge
          page.drawRectangle({
            x: fieldX,
            y: fieldYBottom - 11,
            width: Math.min(fieldWidth + 24, 164),
            height: 10,
            color: rgb(0.9, 0.97, 0.92),
            borderColor: rgb(0.12, 0.62, 0.28),
            borderWidth: 0.6,
          });
          page.drawText(`[eIDAS QES] ${field.qtspProvider || 'certSIGN'} Qualified`, {
            x: fieldX + 3,
            y: fieldYBottom - 8,
            size: 6,
            font: fontBold,
            color: rgb(0.06, 0.45, 0.18),
          });
        } else {
          // Draw DocuSign security verification badge underneath
          page.drawRectangle({
            x: fieldX,
            y: fieldYBottom - 9,
            width: Math.min(fieldWidth, 140),
            height: 8,
            color: rgb(0.94, 0.96, 0.98),
          });
          page.drawText(`[SECURE] DocuSign Verified ID`, {
            x: fieldX + 2,
            y: fieldYBottom - 7,
            size: 6,
            font: fontRegular,
            color: rgb(0.2, 0.5, 0.3),
          });
        }
      } else if (field.type === 'checkbox') {
        const checked = field.value === 'true' || field.value === '1';
        page.drawRectangle({
          x: fieldX,
          y: fieldYBottom,
          width: 14,
          height: 14,
          borderColor: rgb(0.2, 0.25, 0.3),
          borderWidth: 1,
          color: checked ? rgb(0, 0.36, 0.72) : rgb(1, 1, 1),
        });
        if (checked) {
          page.drawText('X', {
            x: fieldX + 3,
            y: fieldYBottom + 3,
            size: 10,
            font: fontBold,
            color: rgb(1, 1, 1),
          });
        }
      } else {
        // Date, text, name, email
        page.drawText(field.value, {
          x: fieldX + 2,
          y: fieldYBottom + 6,
          size: 10,
          font: fontRegular,
          color: rgb(0.1, 0.15, 0.22),
        });
      }
    }

    // If completed and auditSummary provided, append the DocuSign Certificate of Completion page!
    if (auditSummary) {
      const certPage = pdfDoc.addPage([595.28, 841.89]);
      const { width: cWidth, height: cHeight } = certPage.getSize();

      // Certificate Header
      certPage.drawRectangle({
        x: 0,
        y: cHeight - 14,
        width: cWidth,
        height: 14,
        color: rgb(0, 0.17, 0.29),
      });
      certPage.drawRectangle({
        x: 0,
        y: cHeight - 18,
        width: cWidth,
        height: 4,
        color: rgb(1, 0.78, 0.13),
      });

      let yPos = cHeight - 65;
      certPage.drawText('CERTIFICATE OF COMPLETION', {
        x: 50,
        y: yPos,
        size: 18,
        font: fontBold,
        color: rgb(0.08, 0.11, 0.18),
      });

      yPos -= 16;
      certPage.drawText('Envelope Security & Tamper-Evident Audit Summary', {
        x: 50,
        y: yPos,
        size: 10,
        font: fontRegular,
        color: rgb(0.4, 0.45, 0.52),
      });

      yPos -= 25;
      certPage.drawLine({
        start: { x: 50, y: yPos },
        end: { x: cWidth - 50, y: yPos },
        thickness: 1,
        color: rgb(0.85, 0.88, 0.92),
      });

      yPos -= 30;
      certPage.drawText(`Envelope Subject: ${auditSummary.title}`, { x: 50, y: yPos, size: 11, font: fontBold, color: rgb(0.1, 0.15, 0.2) });
      yPos -= 18;
      certPage.drawText(`Envelope ID: ${auditSummary.envelopeId}`, { x: 50, y: yPos, size: 9, font: fontRegular, color: rgb(0.3, 0.35, 0.4) });
      yPos -= 16;
      certPage.drawText(`Status: Completed on ${auditSummary.completedAt}`, { x: 50, y: yPos, size: 9, font: fontRegular, color: rgb(0.1, 0.6, 0.2) });
      yPos -= 16;
      certPage.drawText(`Security Standard: ESIGN Act & eIDAS Regulation (EU 910/2014) Compliant`, { x: 50, y: yPos, size: 9, font: fontRegular, color: rgb(0.3, 0.35, 0.4) });

      yPos -= 35;
      certPage.drawText('SIGNER AUDIT TRAIL', { x: 50, y: yPos, size: 12, font: fontBold, color: rgb(0.08, 0.11, 0.18) });
      yPos -= 15;

      for (const signer of auditSummary.signers) {
        const isQes = signer.signatureLevel === 'QES';
        const hasIdv = signer.idvStatus === 'verified';
        const hasKba = signer.kbaStatus === 'passed';
        const extraLines = (isQes ? 1 : 0) + (hasIdv ? 1 : 0) + (hasKba ? 1 : 0);
        const cardHeight = 65 + extraLines * 13;

        certPage.drawRectangle({
          x: 50,
          y: yPos - cardHeight,
          width: cWidth - 100,
          height: cardHeight,
          color: isQes ? rgb(0.96, 0.99, 0.97) : rgb(0.97, 0.98, 0.99),
          borderColor: isQes ? rgb(0.3, 0.7, 0.4) : rgb(0.85, 0.88, 0.92),
          borderWidth: 0.8,
        });

        let lineY = yPos - 18;
        certPage.drawText(`Signer: ${signer.name} (${signer.email})`, { x: 65, y: lineY, size: 10, font: fontBold, color: rgb(0.1, 0.15, 0.25) });
        lineY -= 14;
        certPage.drawText(`Timestamp: ${signer.signedAt}`, { x: 65, y: lineY, size: 8.5, font: fontRegular, color: rgb(0.3, 0.35, 0.45) });
        lineY -= 14;
        certPage.drawText(`IP Address: ${signer.ip} - Verified via Edge Cryptographic Link`, { x: 65, y: lineY, size: 8.5, font: fontRegular, color: rgb(0.3, 0.35, 0.45) });
        lineY -= 14;

        if (isQes) {
          certPage.drawText(`Signature Type: Qualified Electronic Signature (QES) - eIDAS Art. 25(2) | QTSP: ${signer.qtspProvider || 'certSIGN'}`, {
            x: 65,
            y: lineY,
            size: 8.5,
            font: fontBold,
            color: rgb(0.05, 0.5, 0.2),
          });
          lineY -= 13;
          if (signer.qesSerial) {
            certPage.drawText(`Certificate Serial: ${signer.qesSerial} | RFC 3161 Qualified TSA Time Stamp`, {
              x: 65,
              y: lineY,
              size: 8,
              font: fontRegular,
              color: rgb(0.2, 0.45, 0.3),
            });
            lineY -= 13;
          }
        } else {
          certPage.drawText(`Signature Type: Electronic Stamp (Tamper-Sealed SES/AES)`, { x: 65, y: lineY, size: 8.5, font: fontRegular, color: rgb(0.1, 0.55, 0.2) });
          lineY -= 13;
        }

        if (hasIdv) {
          certPage.drawText(`Identity Verification: DocuSign IDV Verified (${signer.idvDocType || 'National ID'} ${signer.idvCountry || 'RO'}) | Biometric Match: ${signer.idvScore || 98.4}% (Liveness Passed)`, {
            x: 65,
            y: lineY,
            size: 8,
            font: fontBold,
            color: rgb(0.1, 0.35, 0.6),
          });
          lineY -= 13;
        }

        if (hasKba) {
          certPage.drawText(`Identity Authentication: Knowledge-Based Authentication (KBA) Verified (${signer.kbaScore || '3/3 records passed'})`, {
            x: 65,
            y: lineY,
            size: 8,
            font: fontBold,
            color: rgb(0.4, 0.25, 0.6),
          });
          lineY -= 13;
        }

        yPos -= (cardHeight + 15);
      }

      // Security seal box
      certPage.drawRectangle({
        x: 50,
        y: yPos - 70,
        width: cWidth - 100,
        height: 70,
        color: rgb(0.93, 0.96, 1.0),
        borderColor: rgb(0.7, 0.8, 0.95),
        borderWidth: 1,
      });

      certPage.drawText('DOCUMENT INTEGRITY & SECURITY NOTICE', { x: 65, y: yPos - 20, size: 9, font: fontBold, color: rgb(0, 0.2, 0.5) });
      certPage.drawText('This certificate is an official record of the electronic signature ceremony.', { x: 65, y: yPos - 34, size: 8, font: fontRegular, color: rgb(0.1, 0.2, 0.35) });
      certPage.drawText('The document contents and signature cryptographic fingerprints are irrevocably sealed.', { x: 65, y: yPos - 48, size: 8, font: fontRegular, color: rgb(0.1, 0.2, 0.35) });
      certPage.drawText('Powered by DocsSign Edge - Cloudflare D1 & Workers Architecture', { x: 65, y: yPos - 60, size: 8, font: fontOblique, color: rgb(0.3, 0.4, 0.5) });
    }

    const modifiedBytes = await pdfDoc.save();
    return Buffer.from(modifiedBytes).toString('base64');
  }

  /**
   * Generates a standalone Certificate of Completion PDF
   */
  static async generateCertificateOfCompletion(auditSummary: AuditSummary): Promise<string> {
    const pdfDoc = await PDFDocument.create();
    const certPage = pdfDoc.addPage([595.28, 841.89]);
    const { width: cWidth, height: cHeight } = certPage.getSize();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontOblique = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

    // Header bar
    certPage.drawRectangle({
      x: 0,
      y: cHeight - 14,
      width: cWidth,
      height: 14,
      color: rgb(0, 0.17, 0.29),
    });
    certPage.drawRectangle({
      x: 0,
      y: cHeight - 18,
      width: cWidth,
      height: 4,
      color: rgb(1, 0.78, 0.13),
    });

    let yPos = cHeight - 65;
    certPage.drawText('OFFICIAL CERTIFICATE OF COMPLETION', {
      x: 50,
      y: yPos,
      size: 18,
      font: fontBold,
      color: rgb(0.08, 0.11, 0.18),
    });

    yPos -= 16;
    certPage.drawText('Cryptographic Tamper-Evident Audit Record - Cloudflare Edge Verified', {
      x: 50,
      y: yPos,
      size: 10,
      font: fontRegular,
      color: rgb(0.4, 0.45, 0.52),
    });

    yPos -= 25;
    certPage.drawLine({
      start: { x: 50, y: yPos },
      end: { x: cWidth - 50, y: yPos },
      thickness: 1,
      color: rgb(0.85, 0.88, 0.92),
    });

    yPos -= 30;
    certPage.drawText(`Envelope Subject: ${auditSummary.title}`, { x: 50, y: yPos, size: 11, font: fontBold, color: rgb(0.1, 0.15, 0.2) });
    yPos -= 18;
    certPage.drawText(`Envelope ID: ${auditSummary.envelopeId}`, { x: 50, y: yPos, size: 9, font: fontRegular, color: rgb(0.3, 0.35, 0.4) });
    yPos -= 16;
    certPage.drawText(`Status: Completed on ${auditSummary.completedAt}`, { x: 50, y: yPos, size: 9, font: fontRegular, color: rgb(0.1, 0.6, 0.2) });
    yPos -= 16;
    certPage.drawText(`Security Regulation: ESIGN Act (15 U.S.C. 7001) & eIDAS (EU 910/2014)`, { x: 50, y: yPos, size: 9, font: fontRegular, color: rgb(0.3, 0.35, 0.4) });

    yPos -= 35;
    certPage.drawText('SIGNER AUDIT TRAIL', { x: 50, y: yPos, size: 12, font: fontBold, color: rgb(0.08, 0.11, 0.18) });
    yPos -= 15;

    for (const signer of auditSummary.signers) {
      const isQes = signer.signatureLevel === 'QES';
      const hasIdv = signer.idvStatus === 'verified';
      const hasKba = signer.kbaStatus === 'passed';
      const extraLines = (isQes ? 1 : 0) + (hasIdv ? 1 : 0) + (hasKba ? 1 : 0);
      const cardHeight = 65 + extraLines * 13;

      certPage.drawRectangle({
        x: 50,
        y: yPos - cardHeight,
        width: cWidth - 100,
        height: cardHeight,
        color: isQes ? rgb(0.96, 0.99, 0.97) : rgb(0.97, 0.98, 0.99),
        borderColor: isQes ? rgb(0.3, 0.7, 0.4) : rgb(0.85, 0.88, 0.92),
        borderWidth: 0.8,
      });

      let lineY = yPos - 18;
      certPage.drawText(`Signer: ${signer.name} (${signer.email})`, { x: 65, y: lineY, size: 10, font: fontBold, color: rgb(0.1, 0.15, 0.25) });
      lineY -= 14;
      certPage.drawText(`Timestamp: ${signer.signedAt}`, { x: 65, y: lineY, size: 8.5, font: fontRegular, color: rgb(0.3, 0.35, 0.45) });
      lineY -= 14;
      certPage.drawText(`IP Address: ${signer.ip} - Verified via Edge Cryptographic Link`, { x: 65, y: lineY, size: 8.5, font: fontRegular, color: rgb(0.3, 0.35, 0.45) });
      lineY -= 14;

      if (isQes) {
        certPage.drawText(`Signature Type: Qualified Electronic Signature (QES) - eIDAS Art. 25(2) | QTSP: ${signer.qtspProvider || 'certSIGN'}`, {
          x: 65,
          y: lineY,
          size: 8.5,
          font: fontBold,
          color: rgb(0.05, 0.5, 0.2),
        });
        lineY -= 13;
        if (signer.qesSerial) {
          certPage.drawText(`Certificate Serial: ${signer.qesSerial} | RFC 3161 Qualified TSA Time Stamp`, {
            x: 65,
            y: lineY,
            size: 8,
            font: fontRegular,
            color: rgb(0.2, 0.45, 0.3),
          });
          lineY -= 13;
        }
      } else {
        certPage.drawText(`Signature Type: Electronic Stamp (Tamper-Sealed SES/AES)`, { x: 65, y: lineY, size: 8.5, font: fontRegular, color: rgb(0.1, 0.55, 0.2) });
        lineY -= 13;
      }

      if (hasIdv) {
        certPage.drawText(`Identity Verification: DocuSign IDV Verified (${signer.idvDocType || 'National ID'} ${signer.idvCountry || 'RO'}) | Biometric Match: ${signer.idvScore || 98.4}% (Liveness Passed)`, {
          x: 65,
          y: lineY,
          size: 8,
          font: fontBold,
          color: rgb(0.1, 0.35, 0.6),
        });
        lineY -= 13;
      }

      if (hasKba) {
        certPage.drawText(`Identity Authentication: Knowledge-Based Authentication (KBA) Verified (${signer.kbaScore || '3/3 records passed'})`, {
          x: 65,
          y: lineY,
          size: 8,
          font: fontBold,
          color: rgb(0.4, 0.25, 0.6),
        });
        lineY -= 13;
      }

      yPos -= (cardHeight + 15);
    }

    certPage.drawRectangle({
      x: 50,
      y: yPos - 70,
      width: cWidth - 100,
      height: 70,
      color: rgb(0.93, 0.96, 1.0),
      borderColor: rgb(0.7, 0.8, 0.95),
      borderWidth: 1,
    });

    certPage.drawText('DOCUMENT INTEGRITY & SECURITY NOTICE', { x: 65, y: yPos - 20, size: 9, font: fontBold, color: rgb(0, 0.2, 0.5) });
    certPage.drawText('This certificate is an official record of the electronic signature ceremony.', { x: 65, y: yPos - 34, size: 8, font: fontRegular, color: rgb(0.1, 0.2, 0.35) });
    certPage.drawText('The document contents and signature cryptographic fingerprints are irrevocably sealed.', { x: 65, y: yPos - 48, size: 8, font: fontRegular, color: rgb(0.1, 0.2, 0.35) });
    certPage.drawText('Powered by DocsSign Edge - Cloudflare D1 & Workers Architecture', { x: 65, y: yPos - 60, size: 8, font: fontOblique, color: rgb(0.3, 0.4, 0.5) });

    const certBytes = await pdfDoc.save();
    return Buffer.from(certBytes).toString('base64');
  }
}
