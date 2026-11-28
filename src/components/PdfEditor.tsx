"use client";

import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import {
  createInitialEditorState,
  executeEditorCommand,
  redoEditorState,
  setEditorSaveState,
  undoEditorState,
  type EditorImage,
  type EditorLink,
  type EditorOverlay,
  type EditorState,
} from "@/lib/editor-state";
import {
  exportWholePdf,
  extractPdfPages,
  inspectPdfForm,
} from "@/lib/pdf-document";
import {
  getPdfLoadErrorMessage,
  PdfValidationError,
  validatePdfUpload,
} from "@/lib/pdf-validation";
import {
  compressPdf,
  imageToPdf,
  mergePdfs,
  pdfToPngPages,
  splitPdf,
  secureRedactTextPdf,
  type RedactionRegion,
} from "@/lib/pdf-utilities";

type PdfPageProxy = {
  getViewport: (options: { scale: number }) => {
    width: number;
    height: number;
    transform: number[];
  };
  render: (options: {
    canvasContext: CanvasRenderingContext2D;
    canvas: HTMLCanvasElement;
    viewport: {
      width: number;
      height: number;
      transform: number[];
    };
  }) => { promise: Promise<void>; cancel: () => void };
};

type PdfDocumentProxy = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageProxy>;
  destroy?: () => Promise<void>;
};

const formatBytes = (bytes: number) => {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function PdfEditor() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const insertImageInputRef = useRef<HTMLInputElement>(null);
  const replaceImageInputRef = useRef<HTMLInputElement>(null);
  const signatureImageInputRef = useRef<HTMLInputElement>(null);
  const [editorState, setEditorState] = useState<EditorState>(
    createInitialEditorState,
  );
  const [sourceBytes, setSourceBytes] = useState<Uint8Array | null>(null);
  const [imageBytes, setImageBytes] = useState<Map<string, Uint8Array>>(
    () => new Map(),
  );
  const [imagePreviewUrls, setImagePreviewUrls] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [overlayBytes, setOverlayBytes] = useState<Map<string, Uint8Array>>(
    () => new Map(),
  );
  const [typedSignatureText, setTypedSignatureText] = useState("");
  const [externalLinkUrl, setExternalLinkUrl] = useState("");
  const [internalLinkPage, setInternalLinkPage] = useState(1);
  const [mergeFiles, setMergeFiles] = useState<File[]>([]);
  const [splitRange, setSplitRange] = useState("");
  const [redactionRegions, setRedactionRegions] = useState<RedactionRegion[]>([]);
  const [redactionX, setRedactionX] = useState(0.1);
  const [redactionY, setRedactionY] = useState(0.1);
  const [redactionWidth, setRedactionWidth] = useState(0.3);
  const [redactionHeight, setRedactionHeight] = useState(0.1);
  const [pageSize, setPageSize] = useState({ width: 612, height: 792 });
  const [pdfDocument, setPdfDocument] =
    useState<PdfDocumentProxy | null>(null);
  const [status, setStatus] = useState("Choose a PDF to begin");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    function handleHistoryShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select, [contenteditable='true']")
      ) {
        return;
      }

      if (!(event.ctrlKey || event.metaKey)) return;

      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          setEditorState((current) => redoEditorState(current));
          setStatus("Redo applied");
        } else {
          setEditorState((current) => undoEditorState(current));
          setStatus("Undo applied");
        }
      } else if (key === "y" && !event.shiftKey) {
        event.preventDefault();
        setEditorState((current) => redoEditorState(current));
        setStatus("Redo applied");
      }
    }

    window.addEventListener("keydown", handleHistoryShortcut);
    return () => window.removeEventListener("keydown", handleHistoryShortcut);
  }, []);

  useEffect(
    () => () => {
      void pdfDocument?.destroy?.();
    },
    [pdfDocument],
  );

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    const pageNumber = editorState.pageNumber;
    const zoom = editorState.zoom;
    const pageSpec = editorState.pageSpecs[pageNumber - 1];

    async function renderPage() {
      if (!pdfDocument || !canvasRef.current) return;

      try {
        const canvas = canvasRef.current;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas rendering is unavailable.");

        if (!pageSpec || pageSpec.sourceIndex === null) {
          const width = Math.floor(pageSpec?.width ?? 612);
          const height = Math.floor(pageSpec?.height ?? 792);
          canvas.width = Math.floor(width * zoom);
          canvas.height = Math.floor(height * zoom);
          canvas.style.width = `${Math.floor(width * zoom)}px`;
          canvas.style.height = `${Math.floor(height * zoom)}px`;
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          setPageSize({
            width: Math.floor(width * zoom),
            height: Math.floor(height * zoom),
          });
          return;
        }

        const page = (await pdfDocument.getPage(
          pageSpec.sourceIndex + 1,
        )) as PdfPageProxy;
        if (cancelled) return;

        const viewport = page.getViewport({ scale: zoom });
        const pixelRatio = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * pixelRatio);
        canvas.height = Math.floor(viewport.height * pixelRatio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        setPageSize({
          width: Math.floor(viewport.width),
          height: Math.floor(viewport.height),
        });

        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        renderTask = page.render({
          canvasContext: context,
          canvas,
          viewport,
        });
        await renderTask.promise;
      } catch (renderError) {
        if (!cancelled) {
          setError(
            renderError instanceof Error
              ? renderError.message
              : "The page could not be rendered.",
          );
        }
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [
    pdfDocument,
    editorState.pageNumber,
    editorState.zoom,
    editorState.pageSpecs,
  ]);

  async function loadFile(file: File) {
    setError("");
    setIsLoading(true);
    setStatus(`Reading ${file.name}`);

    try {
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch {
        throw new PdfValidationError(
          "READ_FAILED",
          "The file could not be read. Choose the file again.",
        );
      }
      validatePdfUpload(file.name, file.type, bytes, file.size);

      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";

      const document = await pdfjs.getDocument({
        data: bytes.slice(),
      }).promise;
      const documentProxy = document as unknown as PdfDocumentProxy;

      if (documentProxy.numPages < 1) {
        await documentProxy.destroy?.();
        throw new Error("The PDF contains no pages.");
      }

      if (pdfDocument?.destroy) {
        await pdfDocument.destroy().catch(() => undefined);
      }

      setEditorState((current) =>
        executeEditorCommand(current, {
          type: "open-document",
          document: {
            name: file.name,
            size: file.size,
            pageCount: documentProxy.numPages,
          },
        }).state,
      );
      const formFields = await inspectPdfForm(bytes);
      setEditorState((current) =>
        executeEditorCommand(current, {
          type: "set-form-fields",
          fields: formFields,
        }).state,
      );
      setSourceBytes(bytes);
      setImageBytes(new Map());
      setOverlayBytes(new Map());
      setImagePreviewUrls((current) => {
        for (const url of current.values()) URL.revokeObjectURL(url);
        return new Map();
      });
      setPdfDocument(documentProxy);
      setStatus(
        `${document.numPages} page${document.numPages === 1 ? "" : "s"} ready`,
      );
    } catch (loadError) {
      if (loadError instanceof PdfValidationError) {
        setError(loadError.message);
        setStatus("File not loaded");
        return;
      }

      setError(getPdfLoadErrorMessage(loadError));
      setStatus("File not loaded");
    } finally {
      setIsLoading(false);
    }
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (file) {
      void loadFile(file).finally(() => {
        input.value = "";
      });
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  }

  async function getImageDimensions(
    file: File,
  ): Promise<{ width: number; height: number }> {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return {
        width: image.naturalWidth,
        height: image.naturalHeight,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function handleImageFile(
    file: File,
    replaceImageId?: string,
  ): Promise<void> {
    if (file.size > 20 * 1024 * 1024) {
      setError("Choose an image smaller than 20 MB.");
      setStatus("Image not added");
      return;
    }

    const lowerName = file.name.toLowerCase();
    const imageType =
      file.type === "image/png" || lowerName.endsWith(".png")
        ? "png"
        : file.type === "image/jpeg" ||
            lowerName.endsWith(".jpg") ||
            lowerName.endsWith(".jpeg")
          ? "jpg"
          : null;

    if (!imageType) {
      setError("Choose a PNG or JPEG image.");
      setStatus("Image not added");
      return;
    }

    try {
      const dimensions = await getImageDimensions(file);
      if (dimensions.width < 1 || dimensions.height < 1) {
        throw new Error("Invalid image dimensions.");
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const sourceKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${file.name}`;

      setImageBytes((current) => {
        const next = new Map(current);
        next.set(sourceKey, bytes);
        return next;
      });
      setImagePreviewUrls((current) => {
        const next = new Map(current);
        const mimeType =
          imageType === "png" ? "image/png" : "image/jpeg";
        next.set(sourceKey, URL.createObjectURL(
          new Blob([bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
          ) as ArrayBuffer], { type: mimeType }),
        ));
        return next;
      });

      setEditorState((current) => {
        if (replaceImageId) {
          return executeEditorCommand(current, {
            type: "replace-image",
            imageId: replaceImageId,
            sourceKey,
            sourceName: file.name,
            imageType,
          }).state;
        }

        const width = 0.25;
        const height = Math.min(
          0.8,
          width *
            (pageSize.width / pageSize.height) *
            (dimensions.height / dimensions.width),
        );
        const image: EditorImage = {
          id:
            typeof crypto !== "undefined" && "randomUUID" in crypto
              ? crypto.randomUUID()
              : `${Date.now()}-${file.name}`,
          pageNumber: current.pageNumber,
          x: Math.min(0.75, (1 - width) / 2),
          y: Math.min(0.8, (1 - height) / 2),
          width,
          height,
          rotation: 0,
          sourceKey,
          sourceName: file.name,
          imageType,
        };

        return executeEditorCommand(current, {
          type: "insert-image",
          image,
        }).state;
      });
      setError("");
      setStatus(replaceImageId ? "Image replaced" : "Image added");
    } catch {
      setError("The image could not be read.");
      setStatus("Image not added");
    }
  }

  function createOverlayId(prefix: string): string {
    return typeof crypto !== "undefined" && "randomUUID" in crypto
      ? `${prefix}-${crypto.randomUUID()}`
      : `${prefix}-${Date.now()}`;
  }

  function insertShape(shapeType: "rectangle" | "ellipse" | "line") {
    setEditorState((current) => {
      const overlay: EditorOverlay =
        shapeType === "line"
          ? {
              id: createOverlayId("shape"),
              kind: "shape",
              shapeType,
              pageNumber: current.pageNumber,
              x: 0.2,
              y: 0.45,
              width: 0.6,
              height: 0.04,
              rotation: 0,
              color: "#d94a4a",
              fillColor: "#ffffff",
              strokeWidth: 2,
            }
          : {
              id: createOverlayId("shape"),
              kind: "shape",
              shapeType,
              pageNumber: current.pageNumber,
              x: 0.25,
              y: 0.25,
              width: 0.5,
              height: 0.25,
              rotation: 0,
              color: "#d94a4a",
              fillColor: "#fff1f1",
              strokeWidth: 2,
            };
      return executeEditorCommand(current, {
        type: "insert-overlay",
        overlay,
      }).state;
    });
    setStatus("Shape added");
  }

  function insertAnnotation(
    annotationType:
      | "highlight"
      | "underline"
      | "strikethrough"
      | "note",
  ) {
    setEditorState((current) => {
      const overlay: EditorOverlay = {
        id: createOverlayId("annotation"),
        kind: "annotation",
        annotationType,
        pageNumber: current.pageNumber,
        x: 0.2,
        y: annotationType === "note" ? 0.35 : 0.45,
        width: annotationType === "note" ? 0.25 : 0.6,
        height: annotationType === "note" ? 0.12 : 0.05,
        rotation: 0,
        color:
          annotationType === "highlight" ? "#ffd966" : "#d94a4a",
        text:
          annotationType === "note"
            ? "Add a comment"
            : "",
      };
      return executeEditorCommand(current, {
        type: "insert-overlay",
        overlay,
      }).state;
    });
    setStatus("Annotation added");
  }

  function insertTypedSignature() {
    const text = typedSignatureText.trim();
    if (!text) {
      setError("Enter the typed signature text.");
      setStatus("Signature not added");
      return;
    }

    setEditorState((current) => {
      const overlay: EditorOverlay = {
        id: createOverlayId("signature"),
        kind: "signature",
        signatureType: "typed",
        pageNumber: current.pageNumber,
        x: 0.55,
        y: 0.7,
        width: 0.35,
        height: 0.08,
        rotation: 0,
        color: "#1f1f24",
        text,
      };
      return executeEditorCommand(current, {
        type: "insert-overlay",
        overlay,
      }).state;
    });
    setError("");
    setStatus("Typed signature added");
  }

  async function handleSignatureImageFile(
    file: File,
    replaceOverlayId?: string,
  ) {
    if (file.size > 20 * 1024 * 1024) {
      setError("Choose a signature image smaller than 20 MB.");
      setStatus("Signature not added");
      return;
    }

    const lowerName = file.name.toLowerCase();
    const imageType =
      file.type === "image/png" || lowerName.endsWith(".png")
        ? "png"
        : file.type === "image/jpeg" ||
            lowerName.endsWith(".jpg") ||
            lowerName.endsWith(".jpeg")
          ? "jpg"
          : null;
    if (!imageType) {
      setError("Choose a PNG or JPEG signature image.");
      setStatus("Signature not added");
      return;
    }

    try {
      await getImageDimensions(file);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const sourceKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${file.name}`;
      setOverlayBytes((current) => {
        const next = new Map(current);
        next.set(sourceKey, bytes);
        return next;
      });
      setImagePreviewUrls((current) => {
        const next = new Map(current);
        const mimeType =
          imageType === "png" ? "image/png" : "image/jpeg";
        next.set(sourceKey, URL.createObjectURL(
          new Blob([bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
          ) as ArrayBuffer], { type: mimeType }),
        ));
        return next;
      });

      setEditorState((current) => {
        if (replaceOverlayId) {
          return executeEditorCommand(current, {
            type: "update-overlay",
            overlayId: replaceOverlayId,
            patch: {
              sourceKey,
              sourceName: file.name,
              imageType,
              signatureType: "image",
            },
          }).state;
        }

        const overlay: EditorOverlay = {
          id: createOverlayId("signature"),
          kind: "signature",
          signatureType: "image",
          pageNumber: current.pageNumber,
          x: 0.55,
          y: 0.7,
          width: 0.35,
          height: 0.12,
          rotation: 0,
          color: "#1f1f24",
          text: "",
          sourceKey,
          sourceName: file.name,
          imageType,
        };
        return executeEditorCommand(current, {
          type: "insert-overlay",
          overlay,
        }).state;
      });
      setError("");
      setStatus(replaceOverlayId ? "Signature image replaced" : "Signature added");
    } catch {
      setError("The signature image could not be read.");
      setStatus("Signature not added");
    }
  }

  async function handleExport() {
    const fileName = editorState.document?.name ?? "";
    if (!sourceBytes || !fileName) return;

    setIsExporting(true);
    setError("");
    setEditorState((current) =>
      setEditorSaveState(current, "saving"),
    );
    setStatus("Validating and exporting...");

    try {
      const exported = await exportWholePdf(
        sourceBytes,
        fileName,
        editorState.images,
        imageBytes,
        editorState.overlays,
        overlayBytes,
        editorState.pageSpecs,
        editorState.formValues,
        editorState.links,
      );
      const byteBuffer = exported.bytes.buffer.slice(
        exported.bytes.byteOffset,
        exported.bytes.byteOffset + exported.bytes.byteLength,
      ) as ArrayBuffer;
      const blob = new Blob([byteBuffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = exported.name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setEditorState((current) =>
        setEditorSaveState(current, "saved"),
      );
      setStatus(`Exported ${exported.name}`);
    } catch {
      setEditorState((current) =>
        setEditorSaveState(current, "failed"),
      );
      setError("The PDF could not be exported. The original file is unchanged.");
      setStatus("Export failed");
    } finally {
      setIsExporting(false);
    }
  }

  async function handleExtract() {
    if (!sourceBytes || !fileName) return;
    setIsExporting(true);
    setError("");
    setStatus("Extracting page...");
    try {
      const sourceIndex =
        editorState.pageSpecs[editorState.pageNumber - 1]?.sourceIndex;
      if (sourceIndex === null || sourceIndex === undefined) {
        throw new Error("Blank pages cannot be extracted from the source PDF.");
      }
      const extracted = await extractPdfPages(
        sourceBytes,
        fileName,
        [sourceIndex + 1],
      );
      const byteBuffer = extracted.bytes.buffer.slice(
        extracted.bytes.byteOffset,
        extracted.bytes.byteOffset + extracted.bytes.byteLength,
      ) as ArrayBuffer;
      const blob = new Blob([byteBuffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = extracted.name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Extracted ${extracted.name}`);
    } catch (extractError) {
      setError(
        extractError instanceof Error
          ? extractError.message
          : "The page could not be extracted.",
      );
      setStatus("Extraction failed");
    } finally {
      setIsExporting(false);
    }
  }

  function downloadBytes(
    bytes: Uint8Array,
    name: string,
  ): void {
    const byteBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const blob = new Blob([byteBuffer], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleMerge() {
    if (mergeFiles.length === 0) {
      setError("Choose at least two PDFs to merge.");
      setStatus("Merge not started");
      return;
    }
    if (mergeFiles.length < 2) {
      setError("Choose at least two PDFs to merge.");
      setStatus("Merge not started");
      return;
    }
    setIsExporting(true);
    setError("");
    setStatus("Merging PDFs...");
    try {
      const inputs = await Promise.all(
        mergeFiles.map(async (file) => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      const merged = await mergePdfs(inputs);
      downloadBytes(merged.bytes, merged.name);
      setStatus(`Merged ${merged.name}`);
    } catch (mergeError) {
      setError(
        mergeError instanceof Error
          ? mergeError.message
          : "The PDFs could not be merged.",
      );
      setStatus("Merge failed");
    } finally {
      setIsExporting(false);
    }
  }

  async function handleSplit() {
    if (!sourceBytes || !fileName) return;
    setIsExporting(true);
    setError("");
    setStatus("Splitting PDF...");
    try {
      const parts = await splitPdf(
        { name: fileName, bytes: sourceBytes },
        splitRange,
      );
      for (const part of parts) {
        downloadBytes(part.bytes, part.name);
      }
      setStatus(
        `Split into ${parts.length} PDF${parts.length === 1 ? "" : "s"}`,
      );
    } catch (splitError) {
      setError(
        splitError instanceof Error
          ? splitError.message
          : "The PDF could not be split.",
      );
      setStatus("Split failed");
    } finally {
      setIsExporting(false);
    }
  }

  async function handleCompress() {
    if (!sourceBytes || !fileName) return;
    setIsExporting(true);
    setError("");
    setStatus("Optimizing PDF...");
    try {
      const result = await compressPdf({
        name: fileName,
        bytes: sourceBytes,
      });
      downloadBytes(result.bytes, result.name);
      const difference = result.reducedBytes;
      setStatus(
        difference > 0
          ? `Optimized: ${formatBytes(difference)} smaller`
          : difference < 0
            ? `No reduction: output is ${formatBytes(Math.abs(difference))} larger`
            : "No size change",
      );
    } catch (compressError) {
      setError(
        compressError instanceof Error
          ? compressError.message
          : "The PDF could not be optimized.",
      );
      setStatus("Optimization failed");
    } finally {
      setIsExporting(false);
    }
  }

  async function handleImageToPdf(file: File) {
    setIsExporting(true);
    setError("");
    setStatus("Converting image...");
    try {
      const result = await imageToPdf({
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
      downloadBytes(result.bytes, result.name);
      setStatus(`Converted ${result.name}`);
    } catch (convertError) {
      setError(
        convertError instanceof Error
          ? convertError.message
          : "The image could not be converted.",
      );
      setStatus("Conversion failed");
    } finally {
      setIsExporting(false);
    }
  }

  async function handlePdfToPng() {
    if (!sourceBytes || !fileName) return;
    setIsExporting(true);
    setError("");
    setStatus("Converting PDF pages to PNG...");
    try {
      const pages = await pdfToPngPages({
        name: fileName,
        bytes: sourceBytes,
      });
      for (const page of pages) {
        const url = URL.createObjectURL(page.blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = page.name;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setStatus(
        `Converted ${pages.length} page${pages.length === 1 ? "" : "s"} to PNG`,
      );
    } catch (convertError) {
      setError(
        convertError instanceof Error
          ? convertError.message
          : "The PDF could not be converted.",
      );
      setStatus("PNG conversion failed");
    } finally {
      setIsExporting(false);
    }
  }

  async function handleSecureRedaction() {
    if (!sourceBytes || !fileName) return;
    if (redactionRegions.length === 0) {
      setError("Add at least one redaction region.");
      setStatus("Redaction not started");
      return;
    }
    setIsExporting(true);
    setError("");
    setStatus("Checking and rebuilding text-only PDF...");
    try {
      const redacted = await secureRedactTextPdf(
        { name: fileName, bytes: sourceBytes },
        redactionRegions,
      );
      downloadBytes(redacted.bytes, redacted.name);
      setStatus(`Redacted copy exported: ${redacted.name}`);
    } catch (redactionError) {
      setEditorState((current) =>
        setEditorSaveState(current, "failed"),
      );
      setError(
        redactionError instanceof Error
          ? redactionError.message
          : "Secure redaction could not be completed.",
      );
      setStatus("Redaction failed");
    } finally {
      setIsExporting(false);
    }
  }

  const fileName = editorState.document?.name ?? "";
  const fileSize = editorState.document?.size ?? 0;
  const pageCount = editorState.pageSpecs.length;
  const pageNumber = editorState.pageNumber;
  const zoom = editorState.zoom;
  const selectedImageId =
    editorState.selection.kind === "image"
      ? editorState.selection.imageId
      : null;
  const selectedImage = selectedImageId
    ? editorState.images.find((image) => image.id === selectedImageId) ?? null
    : null;
  const selectedOverlayId =
    editorState.selection.kind === "overlay"
      ? editorState.selection.overlayId
      : null;
  const selectedOverlay = selectedOverlayId
    ? editorState.overlays.find(
        (overlay) => overlay.id === selectedOverlayId,
      ) ?? null
    : null;

  return (
    <main className="editor-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            PDF
          </span>
          <span>PDF Editor</span>
        </div>
        <div className="topbar-actions">
          <span className="local-badge">Local processing</span>
          {sourceBytes && (
            <>
              <span
                className={`save-state save-state-${editorState.saveState}`}
                aria-live="polite"
              >
                {editorState.saveState === "saved"
                  ? "Exported"
                  : editorState.saveState === "saving"
                    ? "Preparing export"
                    : editorState.saveState === "failed"
                      ? "Export failed"
                      : "In memory"}
              </span>
              <button
                className="history-button"
                type="button"
                onClick={() => {
                  setEditorState((current) => undoEditorState(current));
                  setStatus("Undo applied");
                }}
                disabled={editorState.past.length === 0}
                aria-label="Undo"
              >
                Undo
              </button>
              <button
                className="history-button"
                type="button"
                onClick={() => {
                  setEditorState((current) => redoEditorState(current));
                  setStatus("Redo applied");
                }}
                disabled={editorState.future.length === 0}
                aria-label="Redo"
              >
                Redo
              </button>
            </>
          )}
          {sourceBytes && (
            <button
              className="export-button"
              type="button"
              onClick={() => void handleExport()}
              disabled={isExporting}
            >
              {isExporting ? "Exporting…" : "Export copy"}
            </button>
          )}
        </div>
      </header>

      <section className="workspace">
        <aside className="sidebar">
          <div
            className={`dropzone${isDragging ? " is-dragging" : ""}`}
            role="region"
            aria-label="Open PDF"
            onDragEnter={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            <div className="upload-icon" aria-hidden="true">
              ↑
            </div>
            <strong>Open PDF</strong>
            <span>Drop a file here or choose one</span>
            <label className="choose-button">
              Choose file
              <input
                type="file"
                accept="application/pdf,.pdf"
                aria-label="Choose PDF file"
                onChange={handleInput}
              />
            </label>
          </div>

          {fileName && (
            <div className="file-card">
              <div className="file-icon" aria-hidden="true">
                PDF
              </div>
              <div className="file-meta">
                <strong title={fileName}>{fileName}</strong>
                <span>
                  {formatBytes(fileSize)} · {pageCount}{" "}
                  {pageCount === 1 ? "page" : "pages"}
                </span>
              </div>
            </div>
          )}

          {selectedImage && (
            <div className="image-properties" aria-label="Selected image properties">
              <div className="image-properties-heading">
                <strong>Image</strong>
                <span title={selectedImage.sourceName}>
                  {selectedImage.sourceName}
                </span>
              </div>
              <div className="property-grid">
                <label>
                  X %
                  <input
                    type="number"
                    min="0"
                    max={Math.floor((1 - selectedImage.width) * 100)}
                    value={Math.round(selectedImage.x * 100)}
                    onChange={(event) => {
                      const x = Math.min(
                        1 - selectedImage.width,
                        Math.max(0, Number(event.target.value) / 100),
                      );
                      setEditorState((current) =>
                        executeEditorCommand(current, {
                          type: "update-image",
                          imageId: selectedImage.id,
                          patch: { x },
                        }).state,
                      );
                    }}
                  />
                </label>
                <label>
                  Y %
                  <input
                    type="number"
                    min="0"
                    max={Math.floor((1 - selectedImage.height) * 100)}
                    value={Math.round(selectedImage.y * 100)}
                    onChange={(event) => {
                      const y = Math.min(
                        1 - selectedImage.height,
                        Math.max(0, Number(event.target.value) / 100),
                      );
                      setEditorState((current) =>
                        executeEditorCommand(current, {
                          type: "update-image",
                          imageId: selectedImage.id,
                          patch: { y },
                        }).state,
                      );
                    }}
                  />
                </label>
                <label>
                  Width %
                  <input
                    type="number"
                    min="1"
                    max={Math.floor((1 - selectedImage.x) * 100)}
                    value={Math.round(selectedImage.width * 100)}
                    onChange={(event) => {
                      const width = Math.min(
                        1 - selectedImage.x,
                        Math.max(0.01, Number(event.target.value) / 100),
                      );
                      setEditorState((current) =>
                        executeEditorCommand(current, {
                          type: "update-image",
                          imageId: selectedImage.id,
                          patch: { width },
                        }).state,
                      );
                    }}
                  />
                </label>
                <label>
                  Height %
                  <input
                    type="number"
                    min="1"
                    max={Math.floor((1 - selectedImage.y) * 100)}
                    value={Math.round(selectedImage.height * 100)}
                    onChange={(event) => {
                      const height = Math.min(
                        1 - selectedImage.y,
                        Math.max(0.01, Number(event.target.value) / 100),
                      );
                      setEditorState((current) =>
                        executeEditorCommand(current, {
                          type: "update-image",
                          imageId: selectedImage.id,
                          patch: { height },
                        }).state,
                      );
                    }}
                  />
                </label>
                <label>
                  Rotate °
                  <input
                    type="number"
                    min="-360"
                    max="360"
                    value={Math.round(selectedImage.rotation)}
                    onChange={(event) => {
                      const rotation = Math.min(
                        360,
                        Math.max(-360, Number(event.target.value)),
                      );
                      setEditorState((current) =>
                        executeEditorCommand(current, {
                          type: "update-image",
                          imageId: selectedImage.id,
                          patch: { rotation },
                        }).state,
                      );
                    }}
                  />
                </label>
              </div>
              <div className="image-actions">
                <label className="replace-image-button">
                  Replace
                  <input
                    ref={replaceImageInputRef}
                    type="file"
                    accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                    onChange={(event) => {
                      const input = event.currentTarget;
                      const file = input.files?.[0];
                      if (file) {
                        void handleImageFile(file, selectedImage.id).finally(() => {
                          input.value = "";
                        });
                      }
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="delete-image-button"
                  onClick={() => {
                    setEditorState((current) =>
                      executeEditorCommand(current, {
                        type: "delete-image",
                        imageId: selectedImage.id,
                      }).state,
                    );
                    setStatus("Image deleted");
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          )}

          {selectedOverlay && (
            <div className="overlay-properties" aria-label="Selected annotation properties">
              <div className="overlay-properties-heading">
                <strong>
                  {selectedOverlay.kind === "shape"
                    ? `${selectedOverlay.shapeType} shape`
                    : selectedOverlay.kind === "annotation"
                      ? `${selectedOverlay.annotationType} annotation`
                      : "Signature"}
                </strong>
              </div>
              <div className="property-grid">
                {([
                  ["X", "x", 0, 1 - selectedOverlay.width],
                  ["Y", "y", 0, 1 - selectedOverlay.height],
                  ["Width", "width", 0.01, 1 - selectedOverlay.x],
                  ["Height", "height", 0.01, 1 - selectedOverlay.y],
                ] as const).map(([label, field, min, max]) => (
                  <label key={field}>
                    {label} %
                    <input
                      type="number"
                      min={Math.floor(min * 100)}
                      max={Math.floor(max * 100)}
                      value={Math.round(selectedOverlay[field] * 100)}
                      onChange={(event) => {
                        const value = Math.min(
                          max,
                          Math.max(min, Number(event.target.value) / 100),
                        );
                        setEditorState((current) =>
                          executeEditorCommand(current, {
                            type: "update-overlay",
                            overlayId: selectedOverlay.id,
                            patch: { [field]: value },
                          }).state,
                        );
                      }}
                    />
                  </label>
                ))}
                <label>
                  Rotate °
                  <input
                    type="number"
                    min="-360"
                    max="360"
                    value={Math.round(selectedOverlay.rotation)}
                    onChange={(event) => {
                      const rotation = Math.min(
                        360,
                        Math.max(-360, Number(event.target.value)),
                      );
                      setEditorState((current) =>
                        executeEditorCommand(current, {
                          type: "update-overlay",
                          overlayId: selectedOverlay.id,
                          patch: { rotation },
                        }).state,
                      );
                    }}
                  />
                </label>
                <label>
                  Colour
                  <input
                    type="color"
                    value={selectedOverlay.color}
                    onChange={(event) => {
                      setEditorState((current) =>
                        executeEditorCommand(current, {
                          type: "update-overlay",
                          overlayId: selectedOverlay.id,
                          patch: { color: event.target.value },
                        }).state,
                      );
                    }}
                  />
                </label>
              </div>
              {selectedOverlay.kind === "shape" && (
                <div className="property-grid">
                  <label>
                    Fill
                    <input
                      type="color"
                      value={selectedOverlay.fillColor}
                      onChange={(event) => {
                        setEditorState((current) =>
                          executeEditorCommand(current, {
                            type: "update-overlay",
                            overlayId: selectedOverlay.id,
                            patch: { fillColor: event.target.value },
                          }).state,
                        );
                      }}
                    />
                  </label>
                  <label>
                    Stroke
                    <input
                      type="number"
                      min="0"
                      max="20"
                      value={selectedOverlay.strokeWidth}
                      onChange={(event) => {
                        const strokeWidth = Math.min(
                          20,
                          Math.max(0, Number(event.target.value)),
                        );
                        setEditorState((current) =>
                          executeEditorCommand(current, {
                            type: "update-overlay",
                            overlayId: selectedOverlay.id,
                            patch: { strokeWidth },
                          }).state,
                        );
                      }}
                    />
                  </label>
                </div>
              )}
              {selectedOverlay.kind === "annotation" &&
                selectedOverlay.annotationType === "note" && (
                  <label className="overlay-text-property">
                    Comment
                    <input
                      type="text"
                      value={selectedOverlay.text}
                      onChange={(event) => {
                        setEditorState((current) =>
                          executeEditorCommand(current, {
                            type: "update-overlay",
                            overlayId: selectedOverlay.id,
                            patch: { text: event.target.value },
                          }).state,
                        );
                      }}
                    />
                  </label>
                )}
              {selectedOverlay.kind === "signature" &&
                selectedOverlay.signatureType === "typed" && (
                  <label className="overlay-text-property">
                    Signature text
                    <input
                      type="text"
                      value={selectedOverlay.text}
                      onChange={(event) => {
                        setEditorState((current) =>
                          executeEditorCommand(current, {
                            type: "update-overlay",
                            overlayId: selectedOverlay.id,
                            patch: { text: event.target.value },
                          }).state,
                        );
                      }}
                    />
                  </label>
                )}
              {selectedOverlay.kind === "signature" &&
                selectedOverlay.signatureType === "image" && (
                  <label className="replace-overlay-button">
                    Replace signature
                    <input
                      ref={signatureImageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                      onChange={(event) => {
                        const input = event.currentTarget;
                        const file = input.files?.[0];
                        if (file) {
                          void handleSignatureImageFile(
                            file,
                            selectedOverlay.id,
                          ).finally(() => {
                            input.value = "";
                          });
                        }
                      }}
                    />
                  </label>
                )}
              <button
                type="button"
                className="delete-overlay-button"
                onClick={() => {
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "delete-overlay",
                      overlayId: selectedOverlay.id,
                    }).state,
                  );
                  setStatus("Overlay deleted");
                }}
              >
                Delete
              </button>
            </div>
          )}

          {editorState.formFields.length > 0 && (
            <div className="form-tools" aria-label="AcroForm fields">
              <strong>Form fields</strong>
              {editorState.formFields.map((field) => (
                <label key={field.name}>
                  {field.name}
                  {field.type === "text" ? (
                    <input
                      type="text"
                      value={
                        typeof editorState.formValues[field.name] === "string"
                          ? String(editorState.formValues[field.name])
                          : ""
                      }
                      onChange={(event) => {
                        setEditorState((current) =>
                          executeEditorCommand(current, {
                            type: "set-form-value",
                            name: field.name,
                            value: event.target.value,
                          }).state,
                        );
                      }}
                    />
                  ) : field.type === "checkbox" ? (
                    <input
                      type="checkbox"
                      checked={editorState.formValues[field.name] === true}
                      onChange={(event) => {
                        setEditorState((current) =>
                          executeEditorCommand(current, {
                            type: "set-form-value",
                            name: field.name,
                            value: event.target.checked,
                          }).state,
                        );
                      }}
                    />
                  ) : field.type === "radio" ||
                    field.type === "dropdown" ||
                    field.type === "optionList" ? (
                    <select
                      value={
                        typeof editorState.formValues[field.name] === "string"
                          ? String(editorState.formValues[field.name])
                          : ""
                      }
                      onChange={(event) => {
                        setEditorState((current) =>
                          executeEditorCommand(current, {
                            type: "set-form-value",
                            name: field.name,
                            value: event.target.value,
                          }).state,
                        );
                      }}
                    >
                      <option value="">None</option>
                      {field.options.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span>Unsupported field</span>
                  )}
                </label>
              ))}
            </div>
          )}

          <div className="page-tools" aria-label="Page operations">
            <strong>Pages</strong>
            <div className="page-tool-grid">
              <button
                type="button"
                onClick={() =>
                  setEditorState((current) => {
                    if (current.pageNumber <= 1) return current;
                    return executeEditorCommand(current, {
                      type: "reorder-page",
                      pageId: current.pageSpecs[current.pageNumber - 1].id,
                      targetIndex: current.pageNumber - 2,
                    }).state;
                  })
                }
                disabled={pageNumber <= 1}
              >
                Move up
              </button>
              <button
                type="button"
                onClick={() =>
                  setEditorState((current) => {
                    if (current.pageNumber >= current.pageSpecs.length) return current;
                    return executeEditorCommand(current, {
                      type: "reorder-page",
                      pageId: current.pageSpecs[current.pageNumber - 1].id,
                      targetIndex: current.pageNumber,
                    }).state;
                  })
                }
                disabled={pageNumber >= pageCount}
              >
                Move down
              </button>
              <button
                type="button"
                onClick={() =>
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "rotate-page",
                      pageId: current.pageSpecs[current.pageNumber - 1].id,
                      angle: 90,
                    }).state,
                  )
                }
                disabled={!pageCount}
              >
                Rotate
              </button>
              <button
                type="button"
                onClick={() =>
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "delete-page",
                      pageId: current.pageSpecs[current.pageNumber - 1].id,
                    }).state,
                  )
                }
                disabled={pageCount <= 1}
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() =>
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "insert-page",
                      atIndex: current.pageNumber,
                      width: 612,
                      height: 792,
                    }).state,
                  )
                }
              >
                Insert blank
              </button>
              <button
                type="button"
                onClick={() => void handleExtract()}
                disabled={!sourceBytes || isExporting}
              >
                Extract
              </button>
            </div>
          </div>

          <div className="link-tools" aria-label="Page and external links">
            <strong>Links</strong>
            <label>
              External URL
              <input
                type="url"
                value={externalLinkUrl}
                placeholder="https://example.com"
                onChange={(event) => setExternalLinkUrl(event.target.value)}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                const link: EditorLink = {
                  id: `external-link-${Date.now()}`,
                  pageNumber,
                  x: 0.35,
                  y: 0.4,
                  width: 0.3,
                  height: 0.08,
                  kind: "external",
                  url: externalLinkUrl,
                };
                setEditorState((current) =>
                  executeEditorCommand(current, {
                    type: "insert-link",
                    link,
                  }).state,
                );
                setStatus("External link added");
                setError("");
              }}
            >
              Add external link
            </button>
            <label>
              Internal destination
              <input
                type="number"
                min="1"
                max={pageCount}
                value={internalLinkPage}
                onChange={(event) =>
                  setInternalLinkPage(
                    Math.min(
                      pageCount,
                      Math.max(1, Number(event.target.value)),
                    ),
                  )
                }
              />
            </label>
            <button
              type="button"
              onClick={() => {
                const link: EditorLink = {
                  id: `internal-link-${Date.now()}`,
                  pageNumber,
                  x: 0.35,
                  y: 0.55,
                  width: 0.3,
                  height: 0.08,
                  kind: "internal",
                  destinationPage: internalLinkPage,
                };
                setEditorState((current) =>
                  executeEditorCommand(current, {
                    type: "insert-link",
                    link,
                  }).state,
                );
                setStatus("Internal link added");
              }}
            >
              Add internal link
            </button>
            {editorState.links.map((link) => (
              <div className="link-row" key={link.id}>
                <span>
                  Page {link.pageNumber}:{" "}
                  {link.kind === "external"
                    ? link.url
                    : `Page ${link.destinationPage}`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditorState((current) =>
                      executeEditorCommand(current, {
                        type: "delete-link",
                        linkId: link.id,
                      }).state,
                    );
                    setStatus("Link deleted");
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>

          <div className="utility-tools" aria-label="PDF utilities and conversions">
            <strong>Utilities</strong>
            <label>
              Merge PDFs
              <input
                type="file"
                accept="application/pdf,.pdf"
                multiple
                onChange={(event) =>
                  setMergeFiles(Array.from(event.currentTarget.files ?? []))
                }
              />
            </label>
            <button
              type="button"
              onClick={() => void handleMerge()}
              disabled={isExporting}
            >
              Merge selected PDFs
            </button>
            <label>
              Split ranges
              <input
                type="text"
                value={splitRange}
                placeholder="1-3,5"
                onChange={(event) => setSplitRange(event.target.value)}
              />
            </label>
            <button
              type="button"
              onClick={() => void handleSplit()}
              disabled={!sourceBytes || isExporting}
            >
              Split PDF
            </button>
            <button
              type="button"
              onClick={() => void handleCompress()}
              disabled={!sourceBytes || isExporting}
            >
              Optimize PDF
            </button>
            <label>
              Image to PDF
              <input
                type="file"
                accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                onChange={(event) => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  if (file) {
                    void handleImageToPdf(file).finally(() => {
                      input.value = "";
                    });
                  }
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => void handlePdfToPng()}
              disabled={!sourceBytes || isExporting}
            >
              PDF to PNG
            </button>
            <div className="redaction-controls" aria-label="Secure text redaction">
              <strong>Secure text redaction</strong>
              <div className="property-grid">
                {([
                  ["X", redactionX, setRedactionX, 0, 1],
                  ["Y", redactionY, setRedactionY, 0, 1],
                  ["Width", redactionWidth, setRedactionWidth, 0.01, 1],
                  ["Height", redactionHeight, setRedactionHeight, 0.01, 1],
                ] as const).map(([label, value, setter, min, max]) => (
                  <label key={label}>
                    {label}
                    <input
                      type="number"
                      min={min}
                      max={max}
                      step="0.01"
                      value={value}
                      onChange={(event) =>
                        setter(
                          Math.min(
                            max,
                            Math.max(min, Number(event.target.value)),
                          ),
                        )
                      }
                    />
                  </label>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setRedactionRegions((current) => [
                    ...current,
                    {
                      id: `redaction-${Date.now()}`,
                      pageNumber,
                      x: redactionX,
                      y: redactionY,
                      width: redactionWidth,
                      height: redactionHeight,
                    },
                  ]);
                  setStatus("Redaction region added");
                }}
              >
                Add redaction region
              </button>
              {redactionRegions.map((region) => (
                <div className="link-row" key={region.id}>
                  <span>
                    Page {region.pageNumber}: {Math.round(region.width * 100)}%
                    wide
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setRedactionRegions((current) =>
                        current.filter((item) => item.id !== region.id),
                      )
                    }
                  >
                    Delete
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => void handleSecureRedaction()}
                disabled={!sourceBytes || isExporting}
              >
                Export secure redacted copy
              </button>
              <small>
                Only text-only pages pass. Images, vectors, annotations,
                forms, links, attachments, and hidden content block export.
                This is not visual concealment.
              </small>
            </div>
            <small>
              PDF to Word, Excel, and PowerPoint is not implemented. Office
              conversion is disclosed as unsupported pending a proven fidelity
              workflow.
            </small>
          </div>

          <div className="overlay-tools" aria-label="Annotation, shape, and signature tools">
            <strong>Overlays</strong>
            <div className="overlay-tool-grid">
              <button type="button" onClick={() => insertAnnotation("highlight")}>Highlight</button>
              <button type="button" onClick={() => insertAnnotation("underline")}>Underline</button>
              <button type="button" onClick={() => insertAnnotation("strikethrough")}>Strike</button>
              <button type="button" onClick={() => insertAnnotation("note")}>Note</button>
              <button type="button" onClick={() => insertShape("rectangle")}>Rectangle</button>
              <button type="button" onClick={() => insertShape("ellipse")}>Ellipse</button>
              <button type="button" onClick={() => insertShape("line")}>Line</button>
            </div>
            <label className="typed-signature-property">
              Typed signature
              <input
                type="text"
                value={typedSignatureText}
                placeholder="Your name"
                onChange={(event) => setTypedSignatureText(event.target.value)}
              />
            </label>
            <button type="button" className="add-signature-button" onClick={insertTypedSignature}>
              Add typed signature
            </button>
            <label className="upload-signature-button">
              Upload signature
              <input
                type="file"
                accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                onChange={(event) => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  if (file) {
                    void handleSignatureImageFile(file).finally(() => {
                      input.value = "";
                    });
                  }
                }}
              />
            </label>
            <small>Signatures stay in this browser session and are not uploaded.</small>
          </div>

          <div className="privacy-note">
            <strong>Private by default</strong>
            <span>The file stays in this browser.</span>
          </div>
        </aside>

        <div className="document-area">
          <div className="toolstrip">
            <div className="page-controls" aria-label="Page controls">
              <button
                type="button"
                onClick={() =>
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "set-page",
                      pageNumber: Math.max(1, current.pageNumber - 1),
                    }).state,
                  )
                }
                disabled={!pageCount || pageNumber <= 1}
                aria-label="Previous page"
              >
                ←
              </button>
              <span>
                {pageCount ? pageNumber : 0} / {pageCount}
              </span>
              <button
                type="button"
                onClick={() =>
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "set-page",
                      pageNumber: Math.min(pageCount, current.pageNumber + 1),
                    }).state,
                  )
                }
                disabled={!pageCount || pageNumber >= pageCount}
                aria-label="Next page"
              >
                →
              </button>
            </div>

            <div className="selection-controls" aria-label="Selection and active tool">
              <button
                type="button"
                className={editorState.activeTool === "select" ? "is-active" : ""}
                onClick={() =>
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "set-tool",
                      tool: "select",
                    }).state,
                  )
                }
                disabled={!pageCount}
                aria-pressed={editorState.activeTool === "select"}
              >
                Select
              </button>
              <button
                type="button"
                className={editorState.activeTool === "image" ? "is-active" : ""}
                onClick={() =>
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "set-tool",
                      tool: "image",
                    }).state,
                  )
                }
                disabled={!pageCount}
                aria-pressed={editorState.activeTool === "image"}
              >
                Image
              </button>
              <button
                type="button"
                disabled
                title="Text editing is not approved for Release 1"
              >
                Text
              </button>
              {pageCount > 0 && (
                <label className="add-image-button">
                  Add
                  <input
                    ref={insertImageInputRef}
                    type="file"
                    accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                    onChange={(event) => {
                      const input = event.currentTarget;
                      const file = input.files?.[0];
                      if (file) {
                        void handleImageFile(file).finally(() => {
                          input.value = "";
                        });
                      }
                    }}
                  />
                </label>
              )}
              <span>
                {selectedImage
                  ? `${selectedImage.sourceName} selected`
                  : editorState.selection.kind === "page"
                    ? `Page ${editorState.selection.pageNumber} selected`
                    : "No selection"}
              </span>
            </div>

            <div className="zoom-controls" aria-label="Zoom controls">
              <button
                type="button"
                onClick={() =>
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "set-zoom",
                      zoom: Math.max(0.5, current.zoom - 0.25),
                    }).state,
                  )
                }
                disabled={!pageCount}
                aria-label="Zoom out"
              >
                −
              </button>
              <span>{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() =>
                  setEditorState((current) =>
                    executeEditorCommand(current, {
                      type: "set-zoom",
                      zoom: Math.min(2.5, current.zoom + 0.25),
                    }).state,
                  )
                }
                disabled={!pageCount}
                aria-label="Zoom in"
              >
                +
              </button>
            </div>
          </div>

          <div className="canvas-stage">
            {error && (
              <div className="status error" role="alert" aria-live="assertive">
                {error}
              </div>
            )}
            {!error && status && (
              <div className="status" aria-live="polite">
                {isLoading ? "Loading…" : status}
              </div>
            )}
            {pdfDocument ? (
              <div
                className="pdf-page-shell"
                style={{
                  width: `${pageSize.width}px`,
                  height: `${pageSize.height}px`,
                }}
              >
                <canvas
                  ref={canvasRef}
                  className="pdf-canvas"
                  tabIndex={0}
                  role="img"
                  aria-label={`PDF page ${pageNumber} of ${pageCount}`}
                  onClick={() => {
                    setEditorState((current) =>
                      executeEditorCommand(current, {
                        type: "set-selection",
                        selection: {
                          kind: "page",
                          pageNumber: current.pageNumber,
                        },
                      }).state,
                    );
                    setStatus(`Page ${pageNumber} selected`);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setEditorState((current) =>
                        executeEditorCommand(current, {
                          type: "set-selection",
                          selection: {
                            kind: "page",
                            pageNumber: current.pageNumber,
                          },
                        }).state,
                      );
                      setStatus(`Page ${pageNumber} selected`);
                    }
                  }}
                />
                {editorState.images
                  .filter((image) => image.pageNumber === pageNumber)
                  .map((image) => (
                    <button
                      type="button"
                      key={image.id}
                      className={
                        selectedImage?.id === image.id
                          ? "pdf-image-overlay is-selected"
                          : "pdf-image-overlay"
                      }
                      style={{
                        left: `${image.x * 100}%`,
                        top: `${image.y * 100}%`,
                        width: `${image.width * 100}%`,
                        height: `${image.height * 100}%`,
                        transform: `rotate(${image.rotation}deg)`,
                        backgroundImage: imagePreviewUrls.get(image.sourceKey)
                          ? `url("${imagePreviewUrls.get(image.sourceKey)}")`
                          : "none",
                        backgroundSize: "100% 100%",
                        backgroundRepeat: "no-repeat",
                      }}
                      onClick={(event) => {
                        event.stopPropagation();
                        setEditorState((current) =>
                          executeEditorCommand(current, {
                            type: "set-selection",
                            selection: {
                              kind: "image",
                              imageId: image.id,
                            },
                          }).state,
                        );
                        setStatus("Image selected");
                      }}
                      aria-label={`Image ${image.sourceName}`}
                    >
                      <span aria-hidden="true" />
                    </button>
                  ))}
                {editorState.overlays
                  .filter((overlay) => overlay.pageNumber === pageNumber)
                  .map((overlay) => {
                    const isSelected =
                      selectedOverlay?.id === overlay.id;
                    const shapeBorderRadius =
                      overlay.kind === "shape" &&
                      overlay.shapeType === "ellipse"
                        ? "50%"
                        : "4px";
                    const shapeHeight =
                      overlay.kind === "shape" &&
                      overlay.shapeType === "line"
                        ? `${Math.max(4, overlay.strokeWidth)}px`
                        : `${overlay.height * 100}%`;
                    const backgroundImage =
                      overlay.kind === "signature" &&
                      overlay.signatureType === "image" &&
                      overlay.sourceKey
                        ? imagePreviewUrls.get(overlay.sourceKey)
                        : null;
                    return (
                      <button
                        type="button"
                        key={overlay.id}
                        className={
                          isSelected
                            ? "pdf-overlay-object is-selected"
                            : "pdf-overlay-object"
                        }
                        style={{
                          left: `${overlay.x * 100}%`,
                          top: `${overlay.y * 100}%`,
                          width: `${overlay.width * 100}%`,
                          height: shapeHeight,
                          transform: `rotate(${overlay.rotation}deg)`,
                          borderRadius: shapeBorderRadius,
                          borderColor:
                            overlay.kind === "shape"
                              ? overlay.color
                              : overlay.kind === "annotation"
                                ? overlay.color
                                : "transparent",
                          backgroundColor:
                            overlay.kind === "shape"
                              ? overlay.fillColor
                              : overlay.kind === "annotation"
                                ? overlay.annotationType === "highlight"
                                  ? overlay.color
                                  : "transparent"
                                : "transparent",
                          color: overlay.color,
                          backgroundImage: backgroundImage
                            ? `url("${backgroundImage}")`
                            : "none",
                          backgroundSize: "100% 100%",
                          backgroundRepeat: "no-repeat",
                        }}
                        onClick={(event) => {
                          event.stopPropagation();
                          setEditorState((current) =>
                            executeEditorCommand(current, {
                              type: "set-selection",
                              selection: {
                                kind: "overlay",
                                overlayId: overlay.id,
                              },
                            }).state,
                          );
                          setStatus("Overlay selected");
                        }}
                        aria-label={`${overlay.kind} overlay`}
                      >
                        {overlay.kind === "annotation" &&
                          overlay.annotationType === "note" && (
                            <span>{overlay.text || "Note"}</span>
                          )}
                        {overlay.kind === "signature" &&
                          overlay.signatureType === "typed" && (
                            <span className="typed-signature-preview">
                              {overlay.text}
                            </span>
                          )}
                      </button>
                    );
                  })}
                {editorState.links
                  .filter((link) => {
                    const mappedIndex = editorState.pageSpecs.findIndex(
                      (pageSpec) =>
                        pageSpec.sourceIndex !== null &&
                        pageSpec.sourceIndex === link.pageNumber - 1,
                    );
                    return mappedIndex === pageNumber - 1 ||
                      (link.pageNumber === pageNumber &&
                        editorState.pageSpecs[pageNumber - 1]?.sourceIndex === null);
                  })
                  .map((link) => (
                    <button
                      type="button"
                      key={link.id}
                      className="pdf-link-overlay"
                      style={{
                        left: `${link.x * 100}%`,
                        top: `${link.y * 100}%`,
                        width: `${link.width * 100}%`,
                        height: `${link.height * 100}%`,
                      }}
                      onClick={(event) => {
                        event.stopPropagation();
                        setStatus(
                          link.kind === "external"
                            ? `External link: ${link.url}`
                            : `Internal link: page ${link.destinationPage}`,
                        );
                      }}
                      aria-label={
                        link.kind === "external"
                          ? `External link ${link.url}`
                          : `Internal link to page ${link.destinationPage}`
                      }
                    >
                      Link
                    </button>
                  ))}
              </div>
            ) : (
              <div className="empty-document">
                <div className="empty-sheet">
                  <span>PDF</span>
                </div>
                <h1>Open a PDF to get started</h1>
                <p>Render and export a local copy. Text editing is not enabled.</p>
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
