export const MAX_PDF_BYTES = 100 * 1024 * 1024;

export type PdfValidationErrorCode =
  | "EMPTY_FILE"
  | "FILE_TOO_LARGE"
  | "INVALID_SIGNATURE"
  | "INVALID_EXTENSION"
  | "INVALID_MIME_TYPE"
  | "INCOMPLETE_READ"
  | "READ_FAILED";

export class PdfValidationError extends Error {
  constructor(
    public readonly code: PdfValidationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PdfValidationError";
  }
}

export type PdfLoadError = {
  code?: string;
  name?: string;
  message?: string;
};

export function getPdfLoadErrorMessage(error: unknown): string {
  const pdfError = error as PdfLoadError;
  if (
    pdfError.name === "PasswordException" ||
    pdfError.code === "PASSWORD" ||
    pdfError.code === "NeedPassword"
  ) {
    return "Encrypted PDFs are not supported in this foundation.";
  }

  if (
    pdfError.name === "InvalidPDFException" ||
    pdfError.name === "MissingPDFException"
  ) {
    return "The PDF is corrupt or could not be parsed.";
  }

  if (error instanceof Error && error.message === "The PDF contains no pages.") {
    return error.message;
  }

  return "The PDF is invalid or could not be opened.";
}

export function validatePdfSignature(bytes: Uint8Array, size: number): void {
  if (size === 0) {
    throw new PdfValidationError("EMPTY_FILE", "This file is empty.");
  }

  if (size > MAX_PDF_BYTES) {
    throw new PdfValidationError(
      "FILE_TOO_LARGE",
      "Choose a PDF smaller than 100 MB.",
    );
  }

  const prefix = new TextDecoder("ascii").decode(bytes.slice(0, 5));
  if (!prefix.startsWith("%PDF-")) {
    throw new PdfValidationError(
      "INVALID_SIGNATURE",
      "This file does not contain a valid PDF signature.",
    );
  }
}

export function validatePdfUpload(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
  size: number,
): void {
  if (!fileName.toLowerCase().endsWith(".pdf")) {
    throw new PdfValidationError(
      "INVALID_EXTENSION",
      "Choose a file with a .pdf extension.",
    );
  }

  if (
    mimeType &&
    mimeType !== "application/pdf" &&
    mimeType !== "application/octet-stream"
  ) {
    throw new PdfValidationError(
      "INVALID_MIME_TYPE",
      "The selected file has a PDF extension but an unsupported MIME type.",
    );
  }

  if (bytes.byteLength !== size) {
    throw new PdfValidationError(
      "INCOMPLETE_READ",
      "The file could not be read completely. Try choosing it again.",
    );
  }

  validatePdfSignature(bytes, size);
}
