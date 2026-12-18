/**
 * What the administrator needs to find the failure: where, when and what the
 * browser said. Only the message and the first lines of the stack; no data.
 */
export function technicalDetails(error: Error & { digest?: string }, at: string): string {
  const where = typeof window === "undefined" ? "" : window.location.pathname;
  const stack = (error.stack ?? "").split("\n").slice(1, 4).map((l) => l.trim());
  return [`Hora: ${at}`, `Pantalla: ${where}`, `Error: ${error.name}: ${error.message}`, error.digest ? `Código: ${error.digest}` : "", ...stack]
    .filter(Boolean)
    .join("\n");
}
