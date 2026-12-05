/**
 * Error thrown when a manual expense with a ticket was already created on the server,
 * but attaching the receipt detail failed. Carries the created movement ID so retrying
 * reuses it instead of creating a duplicate expense.
 */
export class TicketAttachError extends Error {
  readonly movementId: string;

  constructor(movementId: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'TicketAttachError';
    this.movementId = movementId;
  }
}
