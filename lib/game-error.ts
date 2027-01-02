export class GameError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message)
    this.name = 'GameError'
  }
}

export function check(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new GameError(message, status)
}
