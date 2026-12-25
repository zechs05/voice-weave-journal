export function isCurrentSessionRequest(
  requestId: number,
  currentRequestId: number,
  requestedUserId: string | null,
  activeUserId: string | null,
): boolean {
  return requestId === currentRequestId && requestedUserId === activeUserId;
}
