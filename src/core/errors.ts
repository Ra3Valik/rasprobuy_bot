// без parameter properties: файл запускается и через node --experimental-strip-types
export class AppError extends Error {
  status: 400 | 403 | 404 | 409 | 429
  code: string
  constructor(status: AppError['status'], code: string, message = code) {
    super(message)
    this.status = status
    this.code = code
  }
}
