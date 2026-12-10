export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, "BAD_REQUEST", message, details);
export const unauthorized = (message = "Bitte melde dich an.") => new AppError(401, "UNAUTHORIZED", message);
export const forbidden = (message = "Dafür fehlen dir die Berechtigungen.") => new AppError(403, "FORBIDDEN", message);
export const notFound = (message = "Nicht gefunden.") => new AppError(404, "NOT_FOUND", message);
export const conflict = (message: string, code = "CONFLICT", details?: unknown) => new AppError(409, code, message, details);
export const unprocessable = (message: string, code = "UNPROCESSABLE", details?: unknown) =>
  new AppError(422, code, message, details);
