export class AppError extends Error {
  constructor(public status: 400 | 403 | 404 | 409 | 429, public code: string, message = code) {
    super(message)
  }
}
