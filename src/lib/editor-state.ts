export type EditorTool =
  | "select"
  | "text"
  | "image"
  | "annotation"
  | "signature"
  | "pages";

export type EditorSelection =
  | { kind: "none" }
  | { kind: "page"; pageNumber: number }
  | { kind: "image"; imageId: string }
  | { kind: "overlay"; overlayId: string };

export type EditorSaveState = "idle" | "saving" | "saved" | "failed";

export type EditorImageType = "png" | "jpg";

export type EditorImage = {
  id: string;
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  sourceKey: string;
  sourceName: string;
  imageType: EditorImageType;
};

type EditorOverlayBase = {
  id: string;
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  color: string;
};

export type EditorShapeOverlay = EditorOverlayBase & {
  kind: "shape";
  shapeType: "rectangle" | "ellipse" | "line";
  fillColor: string;
  strokeWidth: number;
};

export type EditorAnnotationOverlay = EditorOverlayBase & {
  kind: "annotation";
  annotationType:
    | "highlight"
    | "underline"
    | "strikethrough"
    | "note";
  text: string;
};

export type EditorSignatureOverlay = EditorOverlayBase & {
  kind: "signature";
  signatureType: "typed" | "image";
  text: string;
  sourceKey?: string;
  sourceName?: string;
  imageType?: EditorImageType;
};

export type EditorOverlay =
  | EditorShapeOverlay
  | EditorAnnotationOverlay
  | EditorSignatureOverlay;

export type EditorOverlayPatch = Partial<EditorOverlayBase> &
  Partial<{
    kind: EditorOverlay["kind"];
    shapeType: EditorShapeOverlay["shapeType"];
    fillColor: string;
    strokeWidth: number;
    annotationType: EditorAnnotationOverlay["annotationType"];
    text: string;
    signatureType: EditorSignatureOverlay["signatureType"];
    sourceKey: string;
    sourceName: string;
    imageType: EditorImageType;
  }>;

export type EditorDocument = {
  name: string;
  size: number;
  pageCount: number;
};

export type EditorPageSpec = {
  id: string;
  sourceIndex: number | null;
  rotation: number;
  width: number;
  height: number;
};

export type EditorFormFieldType =
  | "text"
  | "checkbox"
  | "radio"
  | "dropdown"
  | "optionList"
  | "signature"
  | "other";

export type EditorFormField = {
  name: string;
  type: EditorFormFieldType;
  options: string[];
};

export type EditorLink =
  | {
      id: string;
      pageNumber: number;
      x: number;
      y: number;
      width: number;
      height: number;
      kind: "external";
      url: string;
    }
  | {
      id: string;
      pageNumber: number;
      x: number;
      y: number;
      width: number;
      height: number;
      kind: "internal";
      destinationPage: number;
    };

export type EditorSnapshot = {
  document: EditorDocument | null;
  pageNumber: number;
  zoom: number;
  selection: EditorSelection;
  activeTool: EditorTool;
  saveState: EditorSaveState;
  images: EditorImage[];
  overlays: EditorOverlay[];
  pageSpecs: EditorPageSpec[];
  formFields: EditorFormField[];
  formValues: Record<string, string | boolean>;
  links: EditorLink[];
};

export type EditorHistoryEntry = {
  label: string;
  before: EditorSnapshot;
  after: EditorSnapshot;
};

export type EditorState = EditorSnapshot & {
  past: EditorHistoryEntry[];
  future: EditorHistoryEntry[];
};

export type EditorCommand =
  | { type: "open-document"; document: EditorDocument }
  | { type: "close-document" }
  | { type: "set-page"; pageNumber: number }
  | { type: "set-zoom"; zoom: number }
  | { type: "set-selection"; selection: EditorSelection }
  | { type: "set-tool"; tool: EditorTool }
  | { type: "insert-image"; image: EditorImage }
  | { type: "update-image"; imageId: string; patch: Partial<Omit<EditorImage, "id">> }
  | { type: "replace-image"; imageId: string; sourceKey: string; sourceName: string; imageType: EditorImageType }
  | { type: "delete-image"; imageId: string }
  | { type: "insert-overlay"; overlay: EditorOverlay }
  | { type: "update-overlay"; overlayId: string; patch: EditorOverlayPatch }
  | { type: "delete-overlay"; overlayId: string }
  | { type: "set-page-specs"; pageSpecs: EditorPageSpec[] }
  | { type: "reorder-page"; pageId: string; targetIndex: number }
  | { type: "rotate-page"; pageId: string; angle: number }
  | { type: "delete-page"; pageId: string }
  | { type: "insert-page"; atIndex: number; width: number; height: number }
  | { type: "set-form-fields"; fields: EditorFormField[] }
  | { type: "set-form-value"; name: string; value: string | boolean }
  | { type: "insert-link"; link: EditorLink }
  | { type: "update-link"; linkId: string; patch: Partial<Omit<EditorLink, "id">> }
  | { type: "delete-link"; linkId: string };

export type EditorCommandResult = {
  state: EditorState;
  applied: boolean;
};

export const MIN_EDITOR_ZOOM = 0.5;
export const MAX_EDITOR_ZOOM = 2.5;
export const EDITOR_HISTORY_LIMIT = 100;

export function createInitialEditorState(): EditorState {
  return {
    document: null,
    pageNumber: 1,
    zoom: 1,
    selection: { kind: "none" },
    activeTool: "select",
    saveState: "idle",
    images: [],
    overlays: [],
    pageSpecs: [],
    formFields: [],
    formValues: {},
    links: [],
    past: [],
    future: [],
  };
}

function snapshot(state: EditorSnapshot): EditorSnapshot {
  return {
    document: state.document ? { ...state.document } : null,
    pageNumber: state.pageNumber,
    zoom: state.zoom,
    selection:
      state.selection.kind === "page"
        ? { ...state.selection }
        : state.selection.kind === "image"
          ? { ...state.selection }
          : state.selection.kind === "overlay"
            ? { ...state.selection }
            : { kind: "none" },
    activeTool: state.activeTool,
    saveState: state.saveState,
    images: state.images.map((image) => ({ ...image })),
    overlays: state.overlays.map((overlay) => ({ ...overlay })),
    pageSpecs: state.pageSpecs.map((page) => ({ ...page })),
    formFields: state.formFields.map((field) => ({ ...field, options: [...field.options] })),
    formValues: { ...state.formValues },
    links: state.links.map((link) => ({ ...link })),
  };
}

function withSnapshot(
  state: EditorState,
  nextSnapshot: EditorSnapshot,
  label: string,
): EditorCommandResult {
  const before = snapshot(state);
  const after = snapshot(nextSnapshot);

  if (
    JSON.stringify(before) === JSON.stringify(after)
  ) {
    return { state, applied: false };
  }

  const past = [
    ...state.past,
    { label, before, after },
  ].slice(-EDITOR_HISTORY_LIMIT);

  return {
    state: {
      ...after,
      past,
      future: [],
    },
    applied: true,
  };
}

export class EditorCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EditorCommandError";
  }
}

function validateEditorImage(
  state: EditorState,
  image: EditorImage,
): void {
  if (
    !image.id ||
    !image.sourceKey ||
    !image.sourceName ||
    !state.document ||
    !Number.isInteger(image.pageNumber) ||
    image.pageNumber < 1 ||
    image.pageNumber > state.document.pageCount
  ) {
    throw new EditorCommandError("Invalid image placement.");
  }

  if (
    !Number.isFinite(image.x) ||
    !Number.isFinite(image.y) ||
    !Number.isFinite(image.width) ||
    !Number.isFinite(image.height) ||
    !Number.isFinite(image.rotation) ||
    image.x < 0 ||
    image.y < 0 ||
    image.width <= 0 ||
    image.height <= 0 ||
    image.x + image.width > 1 ||
    image.y + image.height > 1
  ) {
    throw new EditorCommandError("Image bounds are outside the page.");
  }

  if (image.imageType !== "png" && image.imageType !== "jpg") {
    throw new EditorCommandError("Unsupported image type.");
  }
}

function validateEditorOverlay(
  state: EditorState,
  overlay: EditorOverlay,
): void {
  if (
    !overlay.id ||
    !state.document ||
    !Number.isInteger(overlay.pageNumber) ||
    overlay.pageNumber < 1 ||
    overlay.pageNumber > state.document.pageCount
  ) {
    throw new EditorCommandError("Invalid overlay placement.");
  }

  if (
    !Number.isFinite(overlay.x) ||
    !Number.isFinite(overlay.y) ||
    !Number.isFinite(overlay.width) ||
    !Number.isFinite(overlay.height) ||
    !Number.isFinite(overlay.rotation) ||
    overlay.x < 0 ||
    overlay.y < 0 ||
    overlay.width <= 0 ||
    overlay.height <= 0 ||
    overlay.x + overlay.width > 1 ||
    overlay.y + overlay.height > 1
  ) {
    throw new EditorCommandError("Overlay bounds are outside the page.");
  }

  if (overlay.kind === "shape") {
    if (
      overlay.strokeWidth < 0 ||
      !/^#[0-9a-f]{6}$/i.test(overlay.color) ||
      !/^#[0-9a-f]{6}$/i.test(overlay.fillColor)
    ) {
      throw new EditorCommandError("Invalid shape properties.");
    }
  }

  if (
    overlay.kind === "annotation" &&
    !/^#[0-9a-f]{6}$/i.test(overlay.color)
  ) {
    throw new EditorCommandError("Invalid annotation colour.");
  }

  if (overlay.kind === "signature") {
    if (overlay.signatureType === "typed" && !overlay.text.trim()) {
      throw new EditorCommandError("Typed signatures require text.");
    }
    if (
      overlay.signatureType === "image" &&
      (!overlay.sourceKey ||
        !overlay.sourceName ||
        (overlay.imageType !== "png" && overlay.imageType !== "jpg"))
    ) {
      throw new EditorCommandError("Signature image is incomplete.");
    }
  }
}

function validateLink(link: EditorLink): void {
  if (
    !link.id ||
    !Number.isInteger(link.pageNumber) ||
    link.pageNumber < 1 ||
    !Number.isFinite(link.x) ||
    !Number.isFinite(link.y) ||
    !Number.isFinite(link.width) ||
    !Number.isFinite(link.height) ||
    link.x < 0 ||
    link.y < 0 ||
    link.width <= 0 ||
    link.height <= 0 ||
    link.x + link.width > 1 ||
    link.y + link.height > 1
  ) {
    throw new EditorCommandError("Link bounds are outside the page.");
  }

  if (link.kind === "external") {
    let url: URL;
    try {
      url = new URL(link.url);
    } catch {
      throw new EditorCommandError("External link must be a valid URL.");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new EditorCommandError("External links must use HTTP or HTTPS.");
    }
  } else if (
    !Number.isInteger(link.destinationPage) ||
    link.destinationPage < 1
  ) {
    throw new EditorCommandError("Internal link destination is invalid.");
  }
}

export function executeEditorCommand(
  state: EditorState,
  command: EditorCommand,
): EditorCommandResult {
  switch (command.type) {
    case "open-document": {
      if (
        !command.document.name ||
        command.document.size < 0 ||
        command.document.pageCount < 1
      ) {
        throw new EditorCommandError("Invalid document state.");
      }

      const before = snapshot(state);
      const after: EditorSnapshot = {
        document: { ...command.document },
        pageNumber: 1,
        zoom: 1,
        selection: { kind: "none" },
        activeTool: "select",
        saveState: "idle",
        images: [],
        overlays: [],
        pageSpecs: Array.from(
          { length: command.document.pageCount },
          (_, index) => ({
            id: `source-page-${index + 1}`,
            sourceIndex: index,
            rotation: 0,
            width: 612,
            height: 792,
          }),
        ),
        formFields: [],
        formValues: {},
        links: [],
      };

      if (JSON.stringify(before) === JSON.stringify(after)) {
        return { state, applied: false };
      }

      return {
        state: {
          ...after,
          past: [],
          future: [],
        },
        applied: true,
      };
    }
    case "close-document":
      return {
        state: {
          ...createInitialEditorState(),
        },
        applied: state.document !== null,
      };
    case "set-page": {
      if (
        state.pageSpecs.length === 0 ||
        !Number.isInteger(command.pageNumber) ||
        command.pageNumber < 1 ||
        command.pageNumber > state.pageSpecs.length
      ) {
        throw new EditorCommandError("Page is outside the document.");
      }

      return withSnapshot(
        state,
        { ...snapshot(state), pageNumber: command.pageNumber },
        "Change page",
      );
    }
    case "set-zoom": {
      if (
        !Number.isFinite(command.zoom) ||
        command.zoom < MIN_EDITOR_ZOOM ||
        command.zoom > MAX_EDITOR_ZOOM
      ) {
        throw new EditorCommandError("Zoom is outside the supported range.");
      }

      return withSnapshot(
        state,
        { ...snapshot(state), zoom: command.zoom },
        "Change zoom",
      );
    }
    case "set-selection": {
      if (
        command.selection.kind === "page" &&
        (!Number.isInteger(command.selection.pageNumber) ||
          command.selection.pageNumber < 1 ||
          command.selection.pageNumber > state.pageSpecs.length)
      ) {
        throw new EditorCommandError("Selection is outside the document.");
      }
      if (command.selection.kind === "image") {
        const imageId = command.selection.imageId;
        if (!state.images.some((image) => image.id === imageId)) {
          throw new EditorCommandError("Selected image does not exist.");
        }
      }
      if (command.selection.kind === "overlay") {
        const overlayId = command.selection.overlayId;
        if (!state.overlays.some((overlay) => overlay.id === overlayId)) {
          throw new EditorCommandError("Selected overlay does not exist.");
        }
      }

      return withSnapshot(
        state,
        { ...snapshot(state), selection: command.selection },
        "Change selection",
      );
    }
    case "set-tool":
      if (command.tool === "text") {
        throw new EditorCommandError(
          "Text editing is not approved for Release 1.",
        );
      }
      return withSnapshot(
        state,
        { ...snapshot(state), activeTool: command.tool },
        "Change tool",
      );
    case "insert-image":
      validateEditorImage(state, command.image);
      if (state.images.some((image) => image.id === command.image.id)) {
        throw new EditorCommandError("Image already exists.");
      }
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          images: [...state.images, { ...command.image }],
          selection: { kind: "image", imageId: command.image.id },
        },
        "Insert image",
      );
    case "update-image": {
      const current = state.images.find(
        (image) => image.id === command.imageId,
      );
      if (!current) {
        throw new EditorCommandError("Image does not exist.");
      }
      const updated = { ...current, ...command.patch, id: current.id };
      validateEditorImage(state, updated);
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          images: state.images.map((image) =>
            image.id === command.imageId ? updated : image,
          ),
        },
        "Update image",
      );
    }
    case "replace-image": {
      const current = state.images.find(
        (image) => image.id === command.imageId,
      );
      if (!current) {
        throw new EditorCommandError("Image does not exist.");
      }
      const replacement = {
        ...current,
        sourceKey: command.sourceKey,
        sourceName: command.sourceName,
        imageType: command.imageType,
      };
      validateEditorImage(state, replacement);
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          images: state.images.map((image) =>
            image.id === command.imageId ? replacement : image,
          ),
        },
        "Replace image",
      );
    }
    case "delete-image": {
      if (!state.images.some((image) => image.id === command.imageId)) {
        throw new EditorCommandError("Image does not exist.");
      }
      const selection =
        state.selection.kind === "image"
          ? state.selection.imageId === command.imageId
            ? { kind: "none" as const }
            : state.selection
          : state.selection;
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          images: state.images.filter(
            (image) => image.id !== command.imageId,
          ),
          selection,
        },
        "Delete image",
      );
    }
    case "insert-overlay":
      validateEditorOverlay(state, command.overlay);
      if (state.overlays.some((overlay) => overlay.id === command.overlay.id)) {
        throw new EditorCommandError("Overlay already exists.");
      }
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          overlays: [...state.overlays, { ...command.overlay }],
          selection: {
            kind: "overlay",
            overlayId: command.overlay.id,
          },
        },
        "Insert overlay",
      );
    case "update-overlay": {
      const current = state.overlays.find(
        (overlay) => overlay.id === command.overlayId,
      );
      if (!current) {
        throw new EditorCommandError("Overlay does not exist.");
      }
      const updated = {
        ...current,
        ...command.patch,
        id: current.id,
      } as EditorOverlay;
      validateEditorOverlay(state, updated);
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          overlays: state.overlays.map((overlay) =>
            overlay.id === command.overlayId ? updated : overlay,
          ),
        },
        "Update overlay",
      );
    }
    case "delete-overlay": {
      if (!state.overlays.some((overlay) => overlay.id === command.overlayId)) {
        throw new EditorCommandError("Overlay does not exist.");
      }
      const selection =
        state.selection.kind === "overlay"
          ? state.selection.overlayId === command.overlayId
            ? { kind: "none" as const }
            : state.selection
          : state.selection;
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          overlays: state.overlays.filter(
            (overlay) => overlay.id !== command.overlayId,
          ),
          selection,
        },
        "Delete overlay",
      );
    }
    case "set-page-specs":
      if (
        command.pageSpecs.length === 0 ||
        command.pageSpecs.some(
          (page) =>
            !page.id ||
            !Number.isFinite(page.width) ||
            !Number.isFinite(page.height) ||
            page.width <= 0 ||
            page.height <= 0 ||
            ![0, 90, 180, 270].includes(page.rotation),
        )
      ) {
        throw new EditorCommandError("Invalid page operation state.");
      }
      return withSnapshot(
        state,
        { ...snapshot(state), pageSpecs: command.pageSpecs.map((page) => ({ ...page })) },
        "Change pages",
      );
    case "reorder-page": {
      const fromIndex = state.pageSpecs.findIndex(
        (page) => page.id === command.pageId,
      );
      if (
        fromIndex < 0 ||
        !Number.isInteger(command.targetIndex) ||
        command.targetIndex < 0 ||
        command.targetIndex >= state.pageSpecs.length
      ) {
        throw new EditorCommandError("Invalid page reorder.");
      }
      const pageSpecs = [...state.pageSpecs];
      const [page] = pageSpecs.splice(fromIndex, 1);
      pageSpecs.splice(command.targetIndex, 0, page);
      return withSnapshot(
        state,
        { ...snapshot(state), pageSpecs },
        "Reorder page",
      );
    }
    case "rotate-page": {
      if (
        ![90, 180, 270].includes(command.angle)
      ) {
        throw new EditorCommandError("Invalid page rotation.");
      }
      const pageSpecs = state.pageSpecs.map((page) =>
        page.id === command.pageId
          ? {
              ...page,
              rotation: (page.rotation + command.angle) % 360,
            }
          : page,
      );
      if (!state.pageSpecs.some((page) => page.id === command.pageId)) {
        throw new EditorCommandError("Page does not exist.");
      }
      return withSnapshot(
        state,
        { ...snapshot(state), pageSpecs },
        "Rotate page",
      );
    }
    case "delete-page": {
      if (!state.pageSpecs.some((page) => page.id === command.pageId)) {
        throw new EditorCommandError("Page does not exist.");
      }
      if (state.pageSpecs.length === 1) {
        throw new EditorCommandError("A document must keep at least one page.");
      }
      const pageSpecs = state.pageSpecs.filter(
        (page) => page.id !== command.pageId,
      );
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          pageSpecs,
          pageNumber: Math.min(state.pageNumber, pageSpecs.length),
        },
        "Delete page",
      );
    }
    case "insert-page": {
      if (
        !Number.isInteger(command.atIndex) ||
        command.atIndex < 0 ||
        command.atIndex > state.pageSpecs.length ||
        !Number.isFinite(command.width) ||
        !Number.isFinite(command.height) ||
        command.width <= 0 ||
        command.height <= 0
      ) {
        throw new EditorCommandError("Invalid inserted page.");
      }
      const pageSpecs = [...state.pageSpecs];
      const id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? `blank-page-${crypto.randomUUID()}`
          : `blank-page-${Date.now()}`;
      pageSpecs.splice(command.atIndex, 0, {
        id,
        sourceIndex: null,
        rotation: 0,
        width: command.width,
        height: command.height,
      });
      return withSnapshot(
        state,
        { ...snapshot(state), pageSpecs, pageNumber: command.atIndex + 1 },
        "Insert blank page",
      );
    }
    case "set-form-fields":
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          formFields: command.fields.map((field) => ({
            ...field,
            options: [...field.options],
          })),
        },
        "Load form fields",
      );
    case "set-form-value": {
      if (!state.formFields.some((field) => field.name === command.name)) {
        throw new EditorCommandError("Form field does not exist.");
      }
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          formValues: {
            ...state.formValues,
            [command.name]: command.value,
          },
        },
        "Fill form",
      );
    }
    case "insert-link":
      validateLink(command.link);
      if (!state.document ||
          command.link.pageNumber > state.pageSpecs.length ||
          (command.link.kind === "internal" &&
            command.link.destinationPage > state.pageSpecs.length)) {
        throw new EditorCommandError("Link page is outside the document.");
      }
      if (state.links.some((link) => link.id === command.link.id)) {
        throw new EditorCommandError("Link already exists.");
      }
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          links: [...state.links, { ...command.link }],
        },
        "Add link",
      );
    case "update-link": {
      const current = state.links.find((link) => link.id === command.linkId);
      if (!current) {
        throw new EditorCommandError("Link does not exist.");
      }
      const updated = {
        ...current,
        ...command.patch,
        id: current.id,
      } as EditorLink;
      validateLink(updated);
      if (updated.pageNumber > state.pageSpecs.length ||
          (updated.kind === "internal" &&
            updated.destinationPage > state.pageSpecs.length)) {
        throw new EditorCommandError("Link page is outside the document.");
      }
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          links: state.links.map((link) =>
            link.id === command.linkId ? updated : link,
          ),
        },
        "Update link",
      );
    }
    case "delete-link":
      if (!state.links.some((link) => link.id === command.linkId)) {
        throw new EditorCommandError("Link does not exist.");
      }
      return withSnapshot(
        state,
        {
          ...snapshot(state),
          links: state.links.filter((link) => link.id !== command.linkId),
        },
        "Delete link",
      );
  }
}

export function setEditorSaveState(
  state: EditorState,
  saveState: EditorSaveState,
): EditorState {
  if (state.saveState === saveState) return state;
  return { ...state, saveState };
}

export function undoEditorState(state: EditorState): EditorState {
  const entry = state.past.at(-1);
  if (!entry) return state;

  return {
    ...snapshot(entry.before),
    past: state.past.slice(0, -1),
    future: [entry, ...state.future],
  };
}

export function redoEditorState(state: EditorState): EditorState {
  const entry = state.future[0];
  if (!entry) return state;

  return {
    ...snapshot(entry.after),
    past: [...state.past, entry].slice(-EDITOR_HISTORY_LIMIT),
    future: state.future.slice(1),
  };
}
