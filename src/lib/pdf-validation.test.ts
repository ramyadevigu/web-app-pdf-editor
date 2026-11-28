import { describe, expect, it } from "vitest";
import {
  getPdfLoadErrorMessage,
  MAX_PDF_BYTES,
  PdfValidationError,
  validatePdfSignature,
  validatePdfUpload,
} from "./pdf-validation";

describe("validatePdfSignature", () => {
  it("accepts a PDF signature", () => {
    const bytes = new TextEncoder().encode("%PDF-1.7");
    expect(() => validatePdfSignature(bytes, bytes.byteLength)).not.toThrow();
  });

  it("rejects an empty file", () => {
    expect(() => validatePdfSignature(new Uint8Array(), 0)).toThrow(
      PdfValidationError,
    );
  });

  it("rejects oversized files", () => {
    expect(() =>
      validatePdfSignature(new Uint8Array(5), MAX_PDF_BYTES + 1),
    ).toThrow("Choose a PDF smaller than 100 MB.");
  });

  it("rejects a non-PDF signature", () => {
    const bytes = new TextEncoder().encode("not a pdf");
    expect(() => validatePdfSignature(bytes, bytes.byteLength)).toThrow(
      "does not contain a valid PDF signature",
    );
  });
});

describe("validatePdfUpload", () => {
  const pdfBytes = new TextEncoder().encode("%PDF-1.7");

  it("accepts a PDF with a PDF MIME type", () => {
    expect(() =>
      validatePdfUpload(
        "document.PDF",
        "application/pdf",
        pdfBytes,
        pdfBytes.byteLength,
      ),
    ).not.toThrow();
  });

  it("accepts an empty MIME type or generic binary MIME type", () => {
    expect(() =>
      validatePdfUpload(
        "document.pdf",
        "",
        pdfBytes,
        pdfBytes.byteLength,
      ),
    ).not.toThrow();
    expect(() =>
      validatePdfUpload(
        "document.pdf",
        "application/octet-stream",
        pdfBytes,
        pdfBytes.byteLength,
      ),
    ).not.toThrow();
  });

  it("rejects a wrong extension", () => {
    expect(() =>
      validatePdfUpload(
        "document.txt",
        "application/pdf",
        pdfBytes,
        pdfBytes.byteLength,
      ),
    ).toThrow(
      expect.objectContaining({ code: "INVALID_EXTENSION" }),
    );
  });

  it("rejects a mismatched MIME type", () => {
    expect(() =>
      validatePdfUpload(
        "document.pdf",
        "text/plain",
        pdfBytes,
        pdfBytes.byteLength,
      ),
    ).toThrow(
      expect.objectContaining({ code: "INVALID_MIME_TYPE" }),
    );
  });

  it("rejects an incomplete read", () => {
    expect(() =>
      validatePdfUpload(
        "document.pdf",
        "application/pdf",
        pdfBytes,
        pdfBytes.byteLength + 1,
      ),
    ).toThrow(
      expect.objectContaining({ code: "INCOMPLETE_READ" }),
    );
  });
});

describe("getPdfLoadErrorMessage", () => {
  it("reports encrypted PDFs separately", () => {
    expect(getPdfLoadErrorMessage({ name: "PasswordException" })).toBe(
      "Encrypted PDFs are not supported in this foundation.",
    );
  });

  it("reports corrupt and malformed PDFs separately", () => {
    expect(getPdfLoadErrorMessage({ name: "InvalidPDFException" })).toBe(
      "The PDF is corrupt or could not be parsed.",
    );
  });

  it("reports zero-page PDFs separately", () => {
    expect(
      getPdfLoadErrorMessage(new Error("The PDF contains no pages.")),
    ).toBe("The PDF contains no pages.");
  });

  it("uses an actionable fallback for other load failures", () => {
    expect(getPdfLoadErrorMessage(new Error("worker failed"))).toBe(
      "The PDF is invalid or could not be opened.",
    );
  });
});
