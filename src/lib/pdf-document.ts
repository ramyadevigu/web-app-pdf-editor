import {
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFImage,
  PDFName,
  PDFNumber,
  PDFString,
  rgb,
  StandardFonts,
} from "pdf-lib";
import type {
  EditorFormField,
  EditorImage,
  EditorLink,
  EditorOverlay,
  EditorPageSpec,
} from "./editor-state";

function hexToRgb(hex: string) {
  const value = hex.replace("#", "");
  return rgb(
    parseInt(value.slice(0, 2), 16) / 255,
    parseInt(value.slice(2, 4), 16) / 255,
    parseInt(value.slice(4, 6), 16) / 255,
  );
}

export async function inspectPdfForm(
  inputBytes: Uint8Array,
): Promise<EditorFormField[]> {
  const source = await PDFDocument.load(inputBytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  const form = source.getForm();
  return form.getFields().map((field) => {
    const name = field.getName();
    const className = field.constructor.name;
    let type: EditorFormField["type"] = "other";
    let options: string[] = [];

    if (className === "PDFTextField") {
      type = "text";
    } else if (className === "PDFCheckBox") {
      type = "checkbox";
    } else if (className === "PDFRadioGroup") {
      type = "radio";
      options = form.getRadioGroup(name).getOptions();
    } else if (className === "PDFDropdown") {
      type = "dropdown";
      options = form.getDropdown(name).getOptions();
    } else if (className === "PDFOptionList") {
      type = "optionList";
      options = form.getOptionList(name).getOptions();
    } else if (className === "PDFSignature") {
      type = "signature";
    }

    return { name, type, options };
  });
}

export async function extractPdfPages(
  inputBytes: Uint8Array,
  sourceName: string,
  pageNumbers: number[],
): Promise<{ bytes: Uint8Array; name: string }> {
  if (pageNumbers.length === 0) {
    throw new Error("Select at least one page to extract.");
  }
  const source = await PDFDocument.load(inputBytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  const sourcePageCount = source.getPageCount();
  const uniqueIndexes = [
    ...new Set(
      pageNumbers
        .filter(
          (pageNumber) =>
            Number.isInteger(pageNumber) &&
            pageNumber >= 1 &&
            pageNumber <= sourcePageCount,
        )
        .map((pageNumber) => pageNumber - 1),
    ),
  ];
  if (uniqueIndexes.length === 0) {
    throw new Error("No valid pages selected.");
  }
  const output = await PDFDocument.create();
  const copiedPages = await output.copyPages(source, uniqueIndexes);
  for (const page of copiedPages) output.addPage(page);
  const bytes = await output.save();
  const verified = await PDFDocument.load(bytes, {
    throwOnInvalidObject: true,
  });
  if (verified.getPageCount() !== copiedPages.length) {
    throw new Error("Extracted PDF page count did not match.");
  }
  const baseName = sourceName.replace(/\.pdf$/i, "") || "document";
  return {
    bytes,
    name: `${baseName}-pages.pdf`,
  };
}

export async function exportWholePdf(
  inputBytes: Uint8Array,
  sourceName: string,
  images: EditorImage[] = [],
  imageBytes: ReadonlyMap<string, Uint8Array> = new Map(),
  overlays: EditorOverlay[] = [],
  overlayBytes: ReadonlyMap<string, Uint8Array> = new Map(),
  pageSpecs: EditorPageSpec[] = [],
  formValues: Record<string, string | boolean> = {},
  links: EditorLink[] = [],
): Promise<{ bytes: Uint8Array; name: string }> {
  const source = await PDFDocument.load(inputBytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  });

  const sourcePageCount = source.getPageCount();
  if (sourcePageCount === 0) {
    throw new Error("The PDF contains no pages.");
  }

  const effectivePageSpecs =
    pageSpecs.length > 0
      ? pageSpecs
      : source.getPageIndices().map((sourceIndex) => ({
          id: `source-page-${sourceIndex + 1}`,
          sourceIndex,
          rotation: 0,
          width: 612,
          height: 792,
        }));

  const originalPages = source.getPages();
  for (let index = originalPages.length - 1; index >= 0; index -= 1) {
    source.removePage(index);
  }

  for (const [outputIndex, pageSpec] of effectivePageSpecs.entries()) {
    if (pageSpec.sourceIndex === null) {
      source.insertPage(outputIndex, [pageSpec.width, pageSpec.height]);
    } else {
      const originalPage = originalPages[pageSpec.sourceIndex];
      if (!originalPage) {
        throw new Error("A source page is unavailable.");
      }
      source.insertPage(outputIndex, originalPage);
      if (pageSpec.rotation !== 0) {
        const currentRotation = originalPage.getRotation().angle;
        originalPage.setRotation(
          degrees((currentRotation + pageSpec.rotation) % 360),
        );
      }
    }
  }

  const form = source.getForm();
  for (const [name, value] of Object.entries(formValues)) {
    const field = form.getFieldMaybe(name);
    if (!field) continue;
    const className = field.constructor.name;
    if (className === "PDFTextField") {
      form.getTextField(name).setText(
        typeof value === "string" ? value : String(value),
      );
    } else if (className === "PDFCheckBox") {
      if (value === true) form.getCheckBox(name).check();
      else form.getCheckBox(name).uncheck();
    } else if (className === "PDFRadioGroup" && typeof value === "string") {
      form.getRadioGroup(name).select(value);
    } else if (className === "PDFDropdown" && typeof value === "string") {
      form.getDropdown(name).select(value);
    } else if (className === "PDFOptionList" && typeof value === "string") {
      form.getOptionList(name).select(value);
    }
  }
  form.updateFieldAppearances();

  const output = source;
  const copiedPages = output.getPages();

  const embeddedImages = new Map<string, PDFImage>();

  for (const [index, page] of copiedPages.entries()) {
    const outputPageNumber = index + 1;
    for (const image of images.filter((item) => {
      const mappedIndex = effectivePageSpecs.findIndex(
        (pageSpec, pageIndex) =>
          pageSpec.sourceIndex !== null &&
          pageSpec.sourceIndex === item.pageNumber - 1 &&
          pageIndex === index,
      );
      return mappedIndex >= 0 ||
        (item.pageNumber === outputPageNumber &&
          !effectivePageSpecs[index]?.sourceIndex);
    })) {
      const bytes = imageBytes.get(image.sourceKey);
      if (!bytes) {
        throw new Error(`Image source "${image.sourceName}" is unavailable.`);
      }

      let embedded = embeddedImages.get(image.sourceKey);
      if (!embedded) {
        embedded =
          image.imageType === "png"
            ? await output.embedPng(bytes)
            : await output.embedJpg(bytes);
        embeddedImages.set(image.sourceKey, embedded);
      }

      const pageWidth = page.getWidth();
      const pageHeight = page.getHeight();
      const x = image.x * pageWidth;
      const y =
        pageHeight -
        (image.y * pageHeight) -
        (image.height * pageHeight);
      const width = image.width * pageWidth;
      const height = image.height * pageHeight;

      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        width <= 0 ||
        height <= 0
      ) {
        throw new Error(`Image "${image.sourceName}" has invalid bounds.`);
      }

      page.drawImage(embedded, {
        x,
        y,
        width,
        height,
        rotate: degrees(image.rotation),
      });
    }

    for (const overlay of overlays.filter((item) => {
      const mappedIndex = effectivePageSpecs.findIndex(
        (pageSpec) =>
          pageSpec.sourceIndex !== null &&
          pageSpec.sourceIndex === item.pageNumber - 1,
      );
      return mappedIndex === index ||
        (item.pageNumber === outputPageNumber &&
          effectivePageSpecs[index]?.sourceIndex === null);
    })) {
      const pageWidth = page.getWidth();
      const pageHeight = page.getHeight();
      const x = overlay.x * pageWidth;
      const y =
        pageHeight -
        (overlay.y * pageHeight) -
        (overlay.height * pageHeight);
      const width = overlay.width * pageWidth;
      const height = overlay.height * pageHeight;

      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        width <= 0 ||
        height <= 0
      ) {
        throw new Error("An overlay has invalid bounds.");
      }

      if (overlay.kind === "shape") {
        const borderColor = hexToRgb(overlay.color);
        const fillColor = hexToRgb(overlay.fillColor);

        if (overlay.shapeType === "rectangle") {
          page.drawRectangle({
            x,
            y,
            width,
            height,
            rotate: degrees(overlay.rotation),
            borderWidth: overlay.strokeWidth,
            borderColor,
            color: fillColor,
            opacity: 0.2,
            borderOpacity: 1,
          });
        } else if (overlay.shapeType === "ellipse") {
          page.drawEllipse({
            x: x + width / 2,
            y: y + height / 2,
            xScale: width / 2,
            yScale: height / 2,
            borderWidth: overlay.strokeWidth,
            borderColor,
            color: fillColor,
            opacity: 0.2,
            borderOpacity: 1,
          });
        } else {
          page.drawLine({
            start: { x, y: y + height / 2 },
            end: { x: x + width, y: y + height / 2 },
            thickness: overlay.strokeWidth,
            color: borderColor,
          });
        }
      } else if (overlay.kind === "annotation") {
        const color = hexToRgb(overlay.color);

        if (overlay.annotationType === "highlight") {
          page.drawRectangle({
            x,
            y,
            width,
            height,
            rotate: degrees(overlay.rotation),
            borderWidth: 0,
            color,
            opacity: 0.35,
          });
        } else if (overlay.annotationType === "underline") {
          page.drawLine({
            start: { x, y },
            end: { x: x + width, y },
            thickness: Math.max(1, overlay.height * pageHeight * 0.08),
            color,
          });
        } else if (overlay.annotationType === "strikethrough") {
          page.drawLine({
            start: { x, y: y + height / 2 },
            end: { x: x + width, y: y + height / 2 },
            thickness: Math.max(1, overlay.height * pageHeight * 0.08),
            color,
          });
        } else {
          page.drawRectangle({
            x,
            y,
            width,
            height,
            rotate: degrees(overlay.rotation),
            borderWidth: 1,
            borderColor: color,
            color,
            opacity: 0.12,
          });
          const helvetica = await output.embedFont(
            StandardFonts.Helvetica,
          );
          page.drawText(
            `Note: ${overlay.text.trim() || "Sticky note"}`.slice(0, 120),
            {
              x: x + 4,
              y: y + 4,
              size: Math.max(7, Math.min(12, height * 0.35)),
              font: helvetica,
              color,
              rotate: degrees(overlay.rotation),
            },
          );
        }
      } else if (overlay.signatureType === "typed") {
        const helvetica = await output.embedFont(
          StandardFonts.HelveticaOblique,
        );
        page.drawText(overlay.text.trim().slice(0, 120), {
          x,
          y,
          size: Math.max(8, height * 0.75),
          font: helvetica,
          color: hexToRgb(overlay.color),
          rotate: degrees(overlay.rotation),
        });
      } else if (overlay.signatureType === "image") {
        if (!overlay.sourceKey || !overlay.sourceName || !overlay.imageType) {
          throw new Error("Signature image data is incomplete.");
        }
        const bytes = overlayBytes.get(overlay.sourceKey);
        if (!bytes) {
          throw new Error(
            `Signature image "${overlay.sourceName}" is unavailable.`,
          );
        }
        let embedded = embeddedImages.get(overlay.sourceKey);
        if (!embedded) {
          embedded =
            overlay.imageType === "png"
              ? await output.embedPng(bytes)
              : await output.embedJpg(bytes);
          embeddedImages.set(overlay.sourceKey, embedded);
        }
        page.drawImage(embedded, {
          x,
          y,
          width,
          height,
          rotate: degrees(overlay.rotation),
        });
      }
    }

    for (const link of links.filter((item) => {
      const mappedIndex = effectivePageSpecs.findIndex(
        (pageSpec) =>
          pageSpec.sourceIndex !== null &&
          pageSpec.sourceIndex === item.pageNumber - 1,
      );
      return mappedIndex === index ||
        (item.pageNumber === outputPageNumber &&
          effectivePageSpecs[index]?.sourceIndex === null);
    })) {
      const pageWidth = page.getWidth();
      const pageHeight = page.getHeight();
      const rect = PDFArray.withContext(output.context);
      rect.push(PDFNumber.of(link.x * pageWidth));
      rect.push(PDFNumber.of(
        pageHeight -
          (link.y * pageHeight) -
          (link.height * pageHeight),
      ));
      rect.push(PDFNumber.of((link.x + link.width) * pageWidth));
      rect.push(PDFNumber.of(
        pageHeight - (link.y * pageHeight),
      ));

      let action: PDFDict;
      if (link.kind === "external") {
        action = output.context.obj({
          S: "URI",
          URI: PDFString.of(link.url),
        }) as PDFDict;
      } else {
        const destinationPage = output.getPage(
          Math.min(
            output.getPageCount() - 1,
            Math.max(0, link.destinationPage - 1),
          ),
        );
        const destination = PDFArray.withContext(output.context);
        destination.push(destinationPage.ref);
        destination.push(PDFName.of("Fit"));
        action = output.context.obj({
          S: "GoTo",
          D: destination,
        }) as PDFDict;
      }

      const annotation = output.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: rect,
        Border: [0, 0, 0],
        A: action,
      }) as PDFDict;
      const annotationRef = output.context.register(annotation);
      let annots = page.node.Annots();
      if (!annots) {
        annots = PDFArray.withContext(output.context);
        page.node.set(PDFName.of("Annots"), annots);
      }
      annots.push(annotationRef);
    }
  }

  const bytes = await output.save();
  if (bytes.byteLength === 0 || bytes[0] !== 0x25) {
    throw new Error("The exported PDF is empty or invalid.");
  }

  const verified = await PDFDocument.load(bytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  if (verified.getPageCount() !== effectivePageSpecs.length) {
    throw new Error("The exported PDF page count did not match the source.");
  }

  const baseName = sourceName.replace(/\.pdf$/i, "") || "document";

  return {
    bytes,
    name: `${baseName}-copy.pdf`,
  };
}
