export type DOMRectLike = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PointLike = {
  x: number;
  y: number;
};

export type ViewportInfo = {
  width: number;
  height: number;
  devicePixelRatio: number;
};

export type AnnotationPayload = {
  rect: DOMRectLike;
  clickPoint: PointLike;
  viewport: ViewportInfo;
  index: number;
  screenshotDataUrl?: string;
  text: string;
  colorHex: string;
  hierarchy: string;
  comment: string;
};

export type StartAnnotationMessage = {
  type: "START_ANNOTATION";
};

export type StopAnnotationMessage = {
  type: "STOP_ANNOTATION";
};

export type CaptureScreenshotMessage = {
  type: "CAPTURE_SCREENSHOT";
};

export type AnnotationModeChangedMessage = {
  type: "ANNOTATION_MODE_CHANGED";
  active: boolean;
};

export type ExtensionMessage =
  | StartAnnotationMessage
  | StopAnnotationMessage
  | CaptureScreenshotMessage
  | AnnotationModeChangedMessage;

export type CaptureScreenshotResponse = {
  dataUrl?: string;
  error?: string;
};

export type ExtensionResponse = CaptureScreenshotResponse & {
  ok?: boolean;
};
