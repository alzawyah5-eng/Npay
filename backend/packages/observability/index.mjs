export function safeError(error,correlationId) {
  // No request bodies, credentials, identity fields or database error messages in logs.
  return {event:'request.failed',correlationId,category:error?.status?'DOMAIN':'INTERNAL',status:error?.status||500};
}
