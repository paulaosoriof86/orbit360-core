class HttpsError extends Error { constructor(code, message, details) { super(message); this.code = code; this.details = details; } }
module.exports = { HttpsError, onCall: (_, f) => f };
