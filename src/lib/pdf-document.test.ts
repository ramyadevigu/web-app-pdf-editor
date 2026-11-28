import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { EditorImage, EditorLink, EditorOverlay, EditorPageSpec } from "./editor-state";
import {
  exportWholePdf,
  extractPdfPages,
  inspectPdfForm,
} from "./pdf-document";

describe("exportWholePdf", () => {
  it("copies every page into a new PDF and creates a copy name", async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    source.addPage([612, 792]);

    const sourceBytes = await source.save();
    const originalBytes = sourceBytes.slice();
    const exported = await exportWholePdf(sourceBytes, "sample.pdf");
    const output = await PDFDocument.load(exported.bytes);

    expect(output.getPageCount()).toBe(2);
    expect(exported.name).toBe("sample-copy.pdf");
    expect(Array.from(sourceBytes)).toEqual(Array.from(originalBytes));
  });

  it("rejects invalid PDF input", async () => {
    await expect(
      exportWholePdf(new Uint8Array([1, 2, 3]), "broken.pdf"),
    ).rejects.toThrow();
  });

  it("rejects a signature-only malformed PDF", async () => {
    await expect(
      exportWholePdf(
        new TextEncoder().encode("%PDF-1.7 not-a-valid-cross-reference"),
        "corrupt.pdf",
      ),
    ).rejects.toThrow();
  });

  it("embeds a PNG image overlay and preserves page count", async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    const sourceBytes = await source.save();
    const pngBytes = new Uint8Array(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    const image: EditorImage = {
      id: "image-1",
      pageNumber: 1,
      x: 0.1,
      y: 0.1,
      width: 0.25,
      height: 0.25,
      rotation: 15,
      sourceKey: "png-1",
      sourceName: "logo.png",
      imageType: "png",
    };

    const exported = await exportWholePdf(
      sourceBytes,
      "image.pdf",
      [image],
      new Map([["png-1", pngBytes]]),
    );
    const output = await PDFDocument.load(exported.bytes);

    expect(output.getPageCount()).toBe(1);
  });

  it("rejects export when an image source is unavailable", async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    const sourceBytes = await source.save();
    const image: EditorImage = {
      id: "image-1",
      pageNumber: 1,
      x: 0.1,
      y: 0.1,
      width: 0.25,
      height: 0.25,
      rotation: 0,
      sourceKey: "missing",
      sourceName: "missing.png",
      imageType: "png",
    };

    await expect(
      exportWholePdf(sourceBytes, "missing-image.pdf", [image]),
    ).rejects.toThrow("unavailable");
  });

  it("exports shapes, annotations, and typed signatures", async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    const sourceBytes = await source.save();
    const overlays: EditorOverlay[] = [
      {
        id: "shape-1",
        kind: "shape",
        shapeType: "rectangle",
        pageNumber: 1,
        x: 0.1,
        y: 0.1,
        width: 0.3,
        height: 0.2,
        rotation: 0,
        color: "#d94a4a",
        fillColor: "#fff1f1",
        strokeWidth: 2,
      },
      {
        id: "annotation-1",
        kind: "annotation",
        annotationType: "highlight",
        pageNumber: 1,
        x: 0.2,
        y: 0.3,
        width: 0.4,
        height: 0.05,
        rotation: 0,
        color: "#ffd966",
        text: "",
      },
      {
        id: "signature-1",
        kind: "signature",
        signatureType: "typed",
        pageNumber: 1,
        x: 0.6,
        y: 0.7,
        width: 0.25,
        height: 0.08,
        rotation: 0,
        color: "#1f1f24",
        text: "Ramya Devi",
      },
    ];

    const exported = await exportWholePdf(
      sourceBytes,
      "overlays.pdf",
      [],
      new Map(),
      overlays,
      new Map(),
    );
    const output = await PDFDocument.load(exported.bytes);
    expect(output.getPageCount()).toBe(1);
  });

  it("inspects and fills a supported AcroForm text field", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([612, 792]);
    const form = source.getForm();
    const textField = form.createTextField("name");
    textField.addToPage(page, {
      x: 50,
      y: 700,
      width: 200,
      height: 30,
    });
    const sourceBytes = await source.save();

    const fields = await inspectPdfForm(sourceBytes);
    expect(fields).toContainEqual({
      name: "name",
      type: "text",
      options: [],
    });

    const exported = await exportWholePdf(
      sourceBytes,
      "form.pdf",
      [],
      new Map(),
      [],
      new Map(),
      [],
      { name: "Ada Lovelace" },
    );
    const output = await PDFDocument.load(exported.bytes);
    expect(
      output.getForm().getTextField("name").getText(),
    ).toBe("Ada Lovelace");
  });

  it("reorders, rotates, deletes, and inserts pages", async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    source.addPage([612, 792]);
    source.addPage([612, 792]);
    const sourceBytes = await source.save();
    const pageSpecs: EditorPageSpec[] = [
      { id: "page-3", sourceIndex: 2, rotation: 90, width: 612, height: 792 },
      { id: "blank", sourceIndex: null, rotation: 0, width: 612, height: 792 },
      { id: "page-1", sourceIndex: 0, rotation: 180, width: 612, height: 792 },
    ];

    const exported = await exportWholePdf(
      sourceBytes,
      "pages.pdf",
      [],
      new Map(),
      [],
      new Map(),
      pageSpecs,
    );
    const output = await PDFDocument.load(exported.bytes);

    expect(output.getPageCount()).toBe(3);
    expect(output.getPage(0).getRotation().angle).toBe(90);
    expect(output.getPage(2).getRotation().angle).toBe(180);
  });

  it("extracts selected pages into a valid PDF", async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    source.addPage([612, 792]);
    source.addPage([612, 792]);
    const sourceBytes = await source.save();

    const extracted = await extractPdfPages(
      sourceBytes,
      "selected.pdf",
      [3, 1],
    );
    const output = await PDFDocument.load(extracted.bytes);
    expect(output.getPageCount()).toBe(2);
    expect(extracted.name).toBe("selected-pages.pdf");
  });

  it("adds external and internal PDF link annotations", async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    source.addPage([612, 792]);
    const sourceBytes = await source.save();
    const links: EditorLink[] = [
      {
        id: "external",
        pageNumber: 1,
        x: 0.1,
        y: 0.1,
        width: 0.2,
        height: 0.05,
        kind: "external",
        url: "https://example.com",
      },
      {
        id: "internal",
        pageNumber: 1,
        x: 0.4,
        y: 0.1,
        width: 0.2,
        height: 0.05,
        kind: "internal",
        destinationPage: 2,
      },
    ];

    const exported = await exportWholePdf(
      sourceBytes,
      "links.pdf",
      [],
      new Map(),
      [],
      new Map(),
      [],
      {},
      links,
    );
    const output = await PDFDocument.load(exported.bytes);
    const annots = output.getPage(0).node.Annots();
    expect(annots?.size()).toBe(2);
  });
});
