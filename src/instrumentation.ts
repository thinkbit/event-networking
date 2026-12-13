/**
 * Runs once when the server starts. NET-SEC: every console line the server writes (ours, Next's
 * and the libraries') goes through redaction first, so an email, phone number, token or request
 * body that slips into an error never reaches the logs.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { installLogRedaction } = await import("@/lib/security/redact");
    installLogRedaction();
  }
}
