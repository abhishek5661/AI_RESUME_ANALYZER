// Retry another model for temporary provider failures and client-side timeouts.
function isTransientGeminiError(error) {
  return [408, 429, 500, 502, 503, 504].includes(Number(error?.status)) ||
    ["AbortError", "TimeoutError"].includes(error?.name);
}

module.exports = { isTransientGeminiError };
