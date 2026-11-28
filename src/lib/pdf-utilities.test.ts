import {
  decodePDFRawStream,
  PDFArray,
  PDFDocument,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  compressPdf,
  createRedactedTextPdf,
  imageToPdf,
  mergePdfs,
  parsePageRanges,
  splitPdf,
} from "./pdf-utilities";

describe("pdf utilities", () => {
  it("parses individual pages and ranges", () => {
    expect(parsePageRanges("1,3-5", 5)).toEqual([[0], [2, 3, 4]]);
  });

  it("rejects invalid and out-of-bounds ranges", () => {
    expect(() => parsePageRanges("2-1", 5)).toThrow(
      "Invalid page range",
    );
    expect(() => parsePageRanges("6", 5)).toThrow(
      "outside the document",
    );
  });

  it("merges PDFs in user order", async () => {
    const first = await PDFDocument.create();
    first.addPage([612, 792]);
    const second = await PDFDocument.create();
    second.addPage([612, 792]);
    second.addPage([612, 792]);

    const merged = await mergePdfs([
      { name: "first.pdf", bytes: await first.save() },
      { name: "second.pdf", bytes: await second.save() },
    ]);
    const output = await PDFDocument.load(merged.bytes);

    expect(output.getPageCount()).toBe(3);
    expect(merged.name).toBe("first-merged.pdf");
  });

  it("splits PDFs into range outputs", async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    source.addPage([612, 792]);
    source.addPage([612, 792]);
    const sourceBytes = await source.save();

    const parts = await splitPdf(
      { name: "source.pdf", bytes: sourceBytes },
      "1-2,3",
    );

    expect(parts).toHaveLength(2);
    expect(parts[0].name).toBe("source-split-1.pdf");
    expect((await PDFDocument.load(parts[0].bytes)).getPageCount()).toBe(2);
    expect((await PDFDocument.load(parts[1].bytes)).getPageCount()).toBe(1);
  });

  it("reports compression size without claiming success if size grows", async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    const sourceBytes = await source.save();
    const result = await compressPdf({
      name: "small.pdf",
      bytes: sourceBytes,
    });
    const output = await PDFDocument.load(result.bytes);

    expect(output.getPageCount()).toBe(1);
    expect(result.originalBytes).toBe(sourceBytes.byteLength);
    expect(result.compressedBytes).toBe(result.bytes.byteLength);
    expect(Number.isFinite(result.reductionPercent)).toBe(true);
  });

  it("converts a PNG image to a valid one-page PDF", async () => {
    const pngBytes = new Uint8Array(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    const result = await imageToPdf({
      name: "logo.png",
      bytes: pngBytes,
    });
    const output = await PDFDocument.load(result.bytes);

    expect(output.getPageCount()).toBe(1);
    expect(result.name).toBe("logo.pdf");
  });

  it("rejects unsupported image conversion formats", async () => {
    await expect(
      imageToPdf({
        name: "logo.gif",
        bytes: new Uint8Array([1, 2, 3]),
      }),
    ).rejects.toThrow("PNG or JPEG");
  });

  it("builds a text-only redacted PDF without redacted text", async () => {
    const result = await createRedactedTextPdf(
      "text-only.pdf",
      [{
        width: 612,
        height: 792,
        textItems: [
          { text: "PUBLIC", x: 50, y: 700, width: 50, height: 12 },
          { text: "SECRET", x: 300, y: 700, width: 50, height: 12 },
        ],
      }],
      [{
        id: "redaction-1",
        pageNumber: 1,
        x: 0.45,
        y: 0.1,
        width: 0.2,
        height: 0.1,
      }],
    );
    const output = await PDFDocument.load(result.bytes);
    const page = output.getPage(0);
    const contents = page.node.Contents();
    let contentText = "";
    if (contents instanceof PDFRawStream) {
      contentText = new TextDecoder("latin1").decode(
        decodePDFRawStream(contents).decode(),
      );
    } else if (contents instanceof PDFArray) {
      for (let index = 0; index < contents.size(); index += 1) {
        const item = contents.lookup(index);
        const stream =
          item instanceof PDFRef
            ? output.context.lookup(item)
            : item;
        if (stream instanceof PDFRawStream) {
          contentText += new TextDecoder("latin1").decode(
            decodePDFRawStream(stream).decode(),
          );
        } else if (stream instanceof PDFStream) {
          contentText += new TextDecoder("latin1").decode(
            stream.getContents(),
          );
        }
      }
    }

    expect(output.getPageCount()).toBe(1);
    expect(contentText).toContain("5055424C4943");
    expect(contentText).not.toContain("534543524554");
  });
});
