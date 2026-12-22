
export function assetUrl(path) {
  return globalThis.__rwAssets?.[path] ?? (import.meta.env?.BASE_URL ?? '/') + path;
}

