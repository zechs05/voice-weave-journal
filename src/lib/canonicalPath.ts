/**
 * Accept only canonical, same-origin, root-relative redirect paths.
 * Returns a normalized path, or null when the input is unsafe or malformed.
 */
export const validateCanonicalPath = (
  value: string | null | undefined,
  origin: string
): string | null => {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 2048 ||
    value !== value.trim() ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    // eslint-disable-next-line no-control-regex
    /[\\\\\u0000-\u001F\u007F]/.test(value)
  ) {
    return null;
  }

  const rawPath = value.split(/[?#]/, 1)[0];

  if (/%2f|%5c/i.test(rawPath)) {
    return null;
  }

  try {
    const decodedSegments = rawPath.split("/").map((segment) => decodeURIComponent(segment));
    if (
      decodedSegments.some(
        (segment) =>
          segment === "." ||
          segment === ".." ||
          segment.includes("/") ||
          segment.includes("\\\\") ||
    // eslint-disable-next-line no-control-regex
          /[\u0000-\u001F\u007F]/.test(segment)
      )
    ) {
      return null;
    }

    const url = new URL(value, origin);
    if (url.origin !== new URL(origin).origin || url.username || url.password) {
      return null;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
};

export const oauthReturnPath = (rawNext: string | null): string =>
  validateCanonicalPath(rawNext, window.location.origin) ?? "/";
