import { describe, expect, it } from "vitest";
import {
  createInitialEditorState,
  executeEditorCommand,
  EditorCommandError,
  redoEditorState,
  setEditorSaveState,
  undoEditorState,
} from "./editor-state";

const openDocument = {
  type: "open-document" as const,
  document: {
    name: "sample.pdf",
    size: 1024,
    pageCount: 3,
  },
};

describe("editor state", () => {
  it("opens a document and clears prior history", () => {
    const initial = createInitialEditorState();
    const first = executeEditorCommand(initial, openDocument).state;
    const withPage = executeEditorCommand(first, {
      type: "set-page",
      pageNumber: 2,
    }).state;

    const reopened = executeEditorCommand(
      withPage,
      openDocument,
    ).state;

    expect(reopened.document?.name).toBe("sample.pdf");
    expect(reopened.pageNumber).toBe(1);
    expect(reopened.selection).toEqual({ kind: "none" });
    expect(reopened.past).toHaveLength(0);
  });

  it("supports mixed view, tool, and selection history", () => {
    let state = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;
    state = executeEditorCommand(state, {
      type: "set-page",
      pageNumber: 2,
    }).state;
    state = executeEditorCommand(state, {
      type: "set-tool",
      tool: "select",
    }).state;
    state = executeEditorCommand(state, {
      type: "set-selection",
      selection: { kind: "page", pageNumber: 2 },
    }).state;
    state = executeEditorCommand(state, {
      type: "set-zoom",
      zoom: 1.5,
    }).state;

    expect(state.past).toHaveLength(3);

    state = undoEditorState(state);
    expect(state.zoom).toBe(1);
    expect(state.selection).toEqual({ kind: "page", pageNumber: 2 });

    state = undoEditorState(state);
    expect(state.selection).toEqual({ kind: "none" });

    state = redoEditorState(state);
    expect(state.selection).toEqual({ kind: "page", pageNumber: 2 });

    state = redoEditorState(state);
    expect(state.zoom).toBe(1.5);
  });

  it("does not mutate history or state after a failed command", () => {
    const initial = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;
    const snapshot = JSON.stringify(initial);

    expect(() =>
      executeEditorCommand(initial, {
        type: "set-page",
        pageNumber: 99,
      }),
    ).toThrow(EditorCommandError);
    expect(JSON.stringify(initial)).toBe(snapshot);
  });

  it("clears redo history after a new command", () => {
    let state = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;
    state = executeEditorCommand(state, {
      type: "set-page",
      pageNumber: 2,
    }).state;
    state = undoEditorState(state);
    expect(state.future).toHaveLength(1);

    state = executeEditorCommand(state, {
      type: "set-selection",
      selection: { kind: "page", pageNumber: 1 },
    }).state;
    expect(state.future).toHaveLength(0);
  });

  it("tracks save state without creating document-history entries", () => {
    const initial = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;
    const saving = setEditorSaveState(initial, "saving");
    const saved = setEditorSaveState(saving, "saved");

    expect(saved.saveState).toBe("saved");
    expect(saved.past).toEqual([]);
  });

  it("does not assume state persistence across reloads", () => {
    const initial = createInitialEditorState();
    expect(initial.document).toBeNull();
    expect(initial.past).toHaveLength(0);
    expect(initial.future).toHaveLength(0);
    expect(initial.images).toHaveLength(0);
  });

  it("supports insert, update, replace, delete, undo, and redo for images", () => {
    let state = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;
    const image = {
      id: "image-1",
      pageNumber: 1,
      x: 0.1,
      y: 0.1,
      width: 0.25,
      height: 0.25,
      rotation: 0,
      sourceKey: "source-1",
      sourceName: "logo.png",
      imageType: "png" as const,
    };

    state = executeEditorCommand(state, {
      type: "insert-image",
      image,
    }).state;
    expect(state.images).toHaveLength(1);
    expect(state.selection).toEqual({ kind: "image", imageId: "image-1" });

    state = executeEditorCommand(state, {
      type: "update-image",
      imageId: "image-1",
      patch: { x: 0.2, width: 0.3, rotation: 15 },
    }).state;
    expect(state.images[0].x).toBe(0.2);
    expect(state.images[0].rotation).toBe(15);

    state = executeEditorCommand(state, {
      type: "replace-image",
      imageId: "image-1",
      sourceKey: "source-2",
      sourceName: "replacement.jpg",
      imageType: "jpg",
    }).state;
    expect(state.images[0].sourceName).toBe("replacement.jpg");

    state = executeEditorCommand(state, {
      type: "delete-image",
      imageId: "image-1",
    }).state;
    expect(state.images).toHaveLength(0);

    state = undoEditorState(state);
    expect(state.images).toHaveLength(1);
    expect(state.images[0].sourceName).toBe("replacement.jpg");

    state = redoEditorState(state);
    expect(state.images).toHaveLength(0);
  });

  it("rejects text-tool commands and invalid image bounds", () => {
    const state = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;

    expect(() =>
      executeEditorCommand(state, {
        type: "set-tool",
        tool: "text",
      }),
    ).toThrow("Text editing is not approved");

    expect(() =>
      executeEditorCommand(state, {
        type: "insert-image",
        image: {
          id: "bad-image",
          pageNumber: 1,
          x: 0.9,
          y: 0.1,
          width: 0.25,
          height: 0.25,
          rotation: 0,
          sourceKey: "bad",
          sourceName: "bad.png",
          imageType: "png",
        },
      }),
    ).toThrow(EditorCommandError);
  });

  it("supports shape, annotation, and typed-signature overlays with undo", () => {
    let state = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;

    state = executeEditorCommand(state, {
      type: "insert-overlay",
      overlay: {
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
    }).state;
    state = executeEditorCommand(state, {
      type: "insert-overlay",
      overlay: {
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
    }).state;
    state = executeEditorCommand(state, {
      type: "insert-overlay",
      overlay: {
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
    }).state;

    expect(state.overlays).toHaveLength(3);
    expect(state.selection).toEqual({
      kind: "overlay",
      overlayId: "signature-1",
    });

    state = executeEditorCommand(state, {
      type: "update-overlay",
      overlayId: "shape-1",
      patch: { x: 0.15, width: 0.35, rotation: 10 },
    }).state;
    expect(state.overlays[0].x).toBe(0.15);

    state = executeEditorCommand(state, {
      type: "delete-overlay",
      overlayId: "shape-1",
    }).state;
    expect(state.overlays).toHaveLength(2);

    state = undoEditorState(state);
    expect(state.overlays).toHaveLength(3);
  });

  it("rejects invalid signatures and overlay bounds", () => {
    const state = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;

    expect(() =>
      executeEditorCommand(state, {
        type: "insert-overlay",
        overlay: {
          id: "empty-signature",
          kind: "signature",
          signatureType: "typed",
          pageNumber: 1,
          x: 0.1,
          y: 0.1,
          width: 0.2,
          height: 0.1,
          rotation: 0,
          color: "#1f1f24",
          text: "",
        },
      }),
    ).toThrow("Typed signatures require text");

    expect(() =>
      executeEditorCommand(state, {
        type: "insert-overlay",
        overlay: {
          id: "bad-shape",
          kind: "shape",
          shapeType: "rectangle",
          pageNumber: 1,
          x: 0.9,
          y: 0.1,
          width: 0.2,
          height: 0.1,
          rotation: 0,
          color: "#d94a4a",
          fillColor: "#fff1f1",
          strokeWidth: 1,
        },
      }),
    ).toThrow(EditorCommandError);
  });

  it("supports page reorder, rotate, delete, and blank insert with undo", () => {
    let state = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;
    const original = state.pageSpecs.map((page) => ({ ...page }));

    state = executeEditorCommand(state, {
      type: "reorder-page",
      pageId: "source-page-3",
      targetIndex: 0,
    }).state;
    expect(state.pageSpecs[0].id).toBe("source-page-3");

    state = executeEditorCommand(state, {
      type: "rotate-page",
      pageId: "source-page-3",
      angle: 90,
    }).state;
    expect(state.pageSpecs[0].rotation).toBe(90);

    state = executeEditorCommand(state, {
      type: "insert-page",
      atIndex: 1,
      width: 612,
      height: 792,
    }).state;
    expect(state.pageSpecs).toHaveLength(4);

    state = executeEditorCommand(state, {
      type: "delete-page",
      pageId: "source-page-1",
    }).state;
    expect(state.pageSpecs).toHaveLength(3);

    state = undoEditorState(state);
    expect(state.pageSpecs).toHaveLength(4);
    expect(state.pageSpecs[0].id).toBe("source-page-3");
    expect(original).toHaveLength(3);
  });

  it("tracks form values and external/internal links", () => {
    let state = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;
    state = executeEditorCommand(state, {
      type: "set-form-fields",
      fields: [
        { name: "name", type: "text", options: [] },
        { name: "consent", type: "checkbox", options: [] },
      ],
    }).state;
    state = executeEditorCommand(state, {
      type: "set-form-value",
      name: "name",
      value: "Ada",
    }).state;
    state = executeEditorCommand(state, {
      type: "set-form-value",
      name: "consent",
      value: true,
    }).state;
    expect(state.formValues).toEqual({ name: "Ada", consent: true });

    state = executeEditorCommand(state, {
      type: "insert-link",
      link: {
        id: "link-1",
        pageNumber: 1,
        x: 0.1,
        y: 0.1,
        width: 0.2,
        height: 0.05,
        kind: "external",
        url: "https://example.com",
      },
    }).state;
    expect(state.links).toHaveLength(1);

    state = executeEditorCommand(state, {
      type: "insert-link",
      link: {
        id: "link-2",
        pageNumber: 2,
        x: 0.1,
        y: 0.1,
        width: 0.2,
        height: 0.05,
        kind: "internal",
        destinationPage: 1,
      },
    }).state;
    expect(state.links).toHaveLength(2);

    state = executeEditorCommand(state, {
      type: "delete-link",
      linkId: "link-1",
    }).state;
    expect(state.links).toHaveLength(1);
  });

  it("rejects invalid external URLs and link destinations", () => {
    let state = executeEditorCommand(
      createInitialEditorState(),
      openDocument,
    ).state;
    expect(() =>
      executeEditorCommand(state, {
        type: "insert-link",
        link: {
          id: "bad-link",
          pageNumber: 1,
          x: 0.1,
          y: 0.1,
          width: 0.2,
          height: 0.05,
          kind: "external",
          url: "javascript:alert(1)",
        },
      }),
    ).toThrow(EditorCommandError);

    state = executeEditorCommand(state, {
      type: "insert-page",
      atIndex: 3,
      width: 612,
      height: 792,
    }).state;
    expect(state.pageSpecs).toHaveLength(4);
  });
});
