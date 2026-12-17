export interface EmbeddingResult {
  embedding: number[];
  modelId: string;
  dimensions: number;
  templateVersion: string;
}

export interface EmbeddingProvider {
  readonly modelId: string;
  readonly dimensions: number;
  embedDocuments(
    texts: string[],
    templateVersion: string
  ): Promise<EmbeddingResult[]>;
  embedQuery(text: string, templateVersion: string): Promise<EmbeddingResult>;
}

export type EmbeddingErrorCode =
  | "configuration"
  | "invalid_input"
  | "request_failed"
  | "http_error"
  | "invalid_response";

interface EmbeddingErrorOptions {
  code: EmbeddingErrorCode;
  retryable: boolean;
  status?: number;
}

export class EmbeddingError extends Error {
  readonly code: EmbeddingErrorCode;
  readonly retryable: boolean;
  readonly status: number | undefined;

  constructor(message: string, options: EmbeddingErrorOptions) {
    super(message);
    this.name = new.target.name;
    this.code = options.code;
    this.retryable = options.retryable;
    this.status = options.status;
  }
}

export class EmbeddingConfigurationError extends EmbeddingError {
  constructor(message: string) {
    super(message, { code: "configuration", retryable: false });
  }
}

export class EmbeddingInputError extends EmbeddingError {
  constructor(message: string) {
    super(message, { code: "invalid_input", retryable: false });
  }
}

export class EmbeddingRequestError extends EmbeddingError {
  constructor(message: string) {
    super(message, { code: "request_failed", retryable: true });
  }
}

export class EmbeddingHttpError extends EmbeddingError {
  constructor(
    message: string,
    options: { status: number; retryable: boolean }
  ) {
    super(message, {
      code: "http_error",
      retryable: options.retryable,
      status: options.status,
    });
  }
}

export class EmbeddingResponseError extends EmbeddingError {
  constructor(message: string) {
    super(message, { code: "invalid_response", retryable: false });
  }
}
