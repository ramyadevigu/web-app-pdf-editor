import { PDFDocument, StandardFonts } from "pdf-lib";

export type PdfSplitResult = {
  name: string;
  bytes: Uint8Array;
};

export type PdfCompressionResult = {
  bytes: Uint8Array;
  name: string;
  originalBytes: number;
  compressedBytes: number;
  reducedBytes: number;
  reductionPercent: number;
};

export type PdfPngResult = {
  name: string;
  blob: Blob;
};

export function parsePageRanges(
  rangeText: string,
  pageCount: number,
): number[][] {
  if (!rangeText.trim()) {
    throw new Error("Enter page ranges.");
  }

  const ranges: number[][] = [];
  for (const item of rangeText.split(",")) {
    const range = item.trim();
    if (!range) continue;

    if (/^\d+$/.test(range)) {
      const page = Number(range);
      if (page < 1 || page > pageCount) {
        throw new Error(`Page ${page} is outside the document.`);
      }
      ranges.push([page - 1]);
      continue;
    }

    const match = range.match(/^(\d+)\s*-\s*(\d+)$/);
    if (!match) {
      throw new Error(`Invalid page range "${range}".`);
    }
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start < 1 || end < start || end > pageCount) {
      throw new Error(`Invalid page range "${range}".`);
    }
    ranges.push(
      Array.from({ length: end - start + 1 }, (_, index) => start + index - 1),
    );
  }

  if (ranges.length === 0) {
    throw new Error("Enter at least one page range.");
  }
  return ranges;
}

function assertPdfSignature(bytes: Uint8Array): void {
  if (bytes.byteLength === 0) {
    throw new Error("A PDF file is empty.");
  }
  if (
    bytes.byteLength < 5 ||
    String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-"
  ) {
    throw new Error("A file is not a valid PDF.");
  }
}

export async function mergePdfs(
  inputs: Array<{ name: string; bytes: Uint8Array }>,
): Promise<{ name: string; bytes: Uint8Array }> {
  if (inputs.length === 0) {
    throw new Error("Choose at least one PDF to merge.");
  }

  const output = await PDFDocument.create();
  for (const input of inputs) {
    assertPdfSignature(input.bytes);
    const source = await PDFDocument.load(input.bytes, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    });
    if (source.getPageCount() === 0) {
      throw new Error(`"${input.name}" contains no pages.`);
    }
    const copiedPages = await output.copyPages(
      source,
      source.getPageIndices(),
    );
    for (const page of copiedPages) output.addPage(page);
  }

  const bytes = await output.save({
    useObjectStreams: true,
  });
  const verified = await PDFDocument.load(bytes, {
    throwOnInvalidObject: true,
  });
  if (verified.getPageCount() === 0) {
    throw new Error("The merged PDF is empty.");
  }

  const baseName =
    inputs[0].name.replace(/\.pdf$/i, "") || "document";
  return {
    name: `${baseName}-merged.pdf`,
    bytes,
  };
}

export async function splitPdf(
  input: { name: string; bytes: Uint8Array },
  rangeText: string,
): Promise<PdfSplitResult[]> {
  assertPdfSignature(input.bytes);
  const source = await PDFDocument.load(input.bytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  const ranges = parsePageRanges(rangeText, source.getPageCount());
  const baseName = input.name.replace(/\.pdf$/i, "") || "document";
  const results: PdfSplitResult[] = [];

  for (const [rangeIndex, indexes] of ranges.entries()) {
    const output = await PDFDocument.create();
    const copiedPages = await output.copyPages(source, indexes);
    for (const page of copiedPages) output.addPage(page);
    const bytes = await output.save({
      useObjectStreams: true,
    });
    const verified = await PDFDocument.load(bytes, {
      throwOnInvalidObject: true,
    });
    if (verified.getPageCount() !== copiedPages.length) {
      throw new Error("A split PDF page count did not match.");
    }
    results.push({
      name: `${baseName}-split-${rangeIndex + 1}.pdf`,
      bytes,
    });
  }
  return results;
}

export async function compressPdf(
  input: { name: string; bytes: Uint8Array },
): Promise<PdfCompressionResult> {
  assertPdfSignature(input.bytes);
  const source = await PDFDocument.load(input.bytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  if (source.getPageCount() === 0) {
    throw new Error("The PDF contains no pages.");
  }
  const bytes = await source.save({
    useObjectStreams: true,
    updateFieldAppearances: true,
  });
  const verified = await PDFDocument.load(bytes, {
    throwOnInvalidObject: true,
  });
  if (verified.getPageCount() !== source.getPageCount()) {
    throw new Error("Compression changed the page count.");
  }
  const originalBytes = input.bytes.byteLength;
  const compressedBytes = bytes.byteLength;
  const reducedBytes = originalBytes - compressedBytes;
  const reductionPercent =
    originalBytes === 0
      ? 0
      : (reducedBytes / originalBytes) * 100;
  const baseName = input.name.replace(/\.pdf$/i, "") || "document";

  return {
    bytes,
    name: `${baseName}-optimized.pdf`,
    originalBytes,
    compressedBytes,
    reducedBytes,
    reductionPercent,
  };
}

export async function imageToPdf(
  input: { name: string; bytes: Uint8Array },
): Promise<{ name: string; bytes: Uint8Array }> {
  if (input.bytes.byteLength > 20 * 1024 * 1024) {
    throw new Error("Choose an image smaller than 20 MB.");
  }
  const lowerName = input.name.toLowerCase();
  const isPng =
    lowerName.endsWith(".png");
  const isJpg =
    lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg");
  if (!isPng && !isJpg) {
    throw new Error("Choose a PNG or JPEG image.");
  }

  const output = await PDFDocument.create();
  const image = isPng
    ? await output.embedPng(input.bytes)
    : await output.embedJpg(input.bytes);
  const maxWidth = 612;
  const maxHeight = 792;
  const scale = Math.min(
    maxWidth / image.width,
    maxHeight / image.height,
  );
  const width = image.width * scale;
  const height = image.height * scale;
  const page = output.addPage([width, height]);
  page.drawImage(image, {
    x: 0,
    y: 0,
    width,
    height,
  });
  const bytes = await output.save({
    useObjectStreams: true,
  });
  const verified = await PDFDocument.load(bytes, {
    throwOnInvalidObject: true,
  });
  if (verified.getPageCount() !== 1) {
    throw new Error("Image conversion did not produce one PDF page.");
  }

  const baseName =
    input.name.replace(/\.(png|jpe?g)$/i, "") || "image";
  return {
    name: `${baseName}.pdf`,
    bytes,
  };
}

export async function pdfToPngPages(
  input: { name: string; bytes: Uint8Array },
  scale = 1.5,
): Promise<PdfPngResult[]> {
  assertPdfSignature(input.bytes);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
  const document = await pdfjs.getDocument({
    data: input.bytes.slice(),
  }).promise;
  const results: PdfPngResult[] = [];
  const baseName = input.name.replace(/\.pdf$/i, "") || "document";

  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      const canvas = window.document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("PNG conversion is unavailable in this browser.");
      }
      await page.render({
        canvasContext: context,
        viewport,
        canvas,
      }).promise;
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) =>
            result
              ? resolve(result)
              : reject(new Error("A PNG page could not be created.")),
          "image/png",
        );
      });
      results.push({
        name: `${baseName}-page-${pageNumber}.png`,
        blob,
      });
    }
  } finally {
    await (document as unknown as { destroy: () => Promise<void> }).destroy();
  }
  return results;
}

export type RedactionRegion = {
  id: string;
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type RedactionTextItem = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type RedactionTextPage = {
  width: number;
  height: number;
  textItems: RedactionTextItem[];
};

export function isRedactionRegionValid(
  region: RedactionRegion,
  pageCount: number,
): boolean {
  return (
    Number.isInteger(region.pageNumber) &&
    region.pageNumber >= 1 &&
    region.pageNumber <= pageCount &&
    region.width > 0 &&
    region.height > 0 &&
    region.x >= 0 &&
    region.y >= 0 &&
    region.x + region.width <= 1 &&
    region.y + region.height <= 1
  );
}

function intersectsRedaction(
  item: RedactionTextItem,
  region: RedactionRegion,
  pageWidth: number,
  pageHeight: number,
): boolean {
  const itemLeft = item.x;
  const itemRight = item.x + item.width;
  const itemBottom = item.y;
  const itemTop = item.y + item.height;
  const regionLeft = region.x * pageWidth;
  const regionRight = (region.x + region.width) * pageWidth;
  const regionTop = pageHeight - region.y * pageHeight;
  const regionBottom =
    pageHeight - (region.y + region.height) * pageHeight;

  return (
    itemRight >= regionLeft &&
    itemLeft <= regionRight &&
    itemTop >= regionBottom &&
    itemBottom <= regionTop
  );
}

export async function createRedactedTextPdf(
  sourceName: string,
  pages: RedactionTextPage[],
  regions: RedactionRegion[],
): Promise<{ name: string; bytes: Uint8Array }> {
  if (pages.length === 0) {
    throw new Error("No pages available for redaction.");
  }
  for (const region of regions) {
    if (!isRedactionRegionValid(region, pages.length)) {
      throw new Error("A redaction region is outside the document.");
    }
  }

  const output = await PDFDocument.create();
  for (const [index, pageSpec] of pages.entries()) {
    const page = output.addPage([pageSpec.width, pageSpec.height]);
    const font = await output.embedFont(StandardFonts.Helvetica);
    const pageRegions = regions.filter(
      (region) => region.pageNumber === index + 1,
    );
    for (const item of pageSpec.textItems) {
      const covered = pageRegions.some((region) =>
        intersectsRedaction(
          item,
          region,
          pageSpec.width,
          pageSpec.height,
        ),
      );
      if (covered) continue;
      page.drawText(item.text, {
        x: item.x,
        y: item.y,
        size: Math.max(6, item.height),
        font,
      });
    }
  }
  const bytes = await output.save({
    useObjectStreams: true,
  });
  const verified = await PDFDocument.load(bytes, {
    throwOnInvalidObject: true,
  });
  if (verified.getPageCount() !== pages.length) {
    throw new Error("Redacted PDF page count did not match.");
  }

  const baseName = sourceName.replace(/\.pdf$/i, "") || "document";
  return {
    name: `${baseName}-redacted.pdf`,
    bytes,
  };
}

export async function secureRedactTextPdf(
  input: { name: string; bytes: Uint8Array },
  regions: RedactionRegion[],
): Promise<{ name: string; bytes: Uint8Array }> {
  assertPdfSignature(input.bytes);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
  const document = await pdfjs.getDocument({
    data: input.bytes.slice(),
  }).promise;
  const pages: RedactionTextPage[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const operatorList = await page.getOperatorList();
      const forbiddenOps = new Set([
        "paintImageXObject",
        "paintInlineImageXObject",
        "constructPath",
        "eoFill",
        "fill",
        "stroke",
        "paintFormXObject",
        "beginAnnotation",
      ]);
      const forbiddenFound = operatorList.fnArray.some((operation) => {
        const name = (
          pdfjs.OPS as unknown as Record<number, string>
        )[operation];
        return forbiddenOps.has(name);
      });

      const textContent = await page.getTextContent();
      const textItems: RedactionTextItem[] = textContent.items
        .filter((item): item is typeof item & {
          str: string;
          transform: number[];
          width: number;
          height: number;
        } => "str" in item)
        .map((item) => {
          const transform = item.transform;
          const height = Math.max(
            6,
            typeof item.height === "number" ? item.height : 12,
          );
          return {
            text: item.str,
            x: transform[4],
            y: viewport.height - transform[5] - height,
            width:
              typeof item.width === "number"
                ? item.width
                : Math.max(height, item.str.length * height * 0.55),
            height,
          };
        });

      if (forbiddenFound) {
        throw new Error(
          "Secure redaction is not supported for this page because it contains images, vectors, annotations, or other unsupported content.",
        );
      }
      pages.push({
        width: viewport.width,
        height: viewport.height,
        textItems,
      });
    }
  } finally {
    await (document as unknown as { destroy: () => Promise<void> }).destroy();
  }

  return createRedactedTextPdf(input.name, pages, regions);
}
