export function scopeQueryKey(path: string[], key?: any[]): any[] | undefined {
  if (!key) return undefined;
  const alreadyScoped =
    path.length > 0 && path.every((segment, i) => key[i] === segment);
  return alreadyScoped ? key : [...path, ...key];
}

export function buildQueryKey(
  path: string[],
  customKey: any[] | undefined,
  input: any,
  extraArgs: any[] = [],
  suffix?: string,
): any[] {
  const scoped = scopeQueryKey(path, customKey);
  if (scoped) return scoped;
  const base =
    input !== undefined
      ? [...path, input, ...extraArgs]
      : extraArgs.length > 0
        ? [...path, ...extraArgs]
        : [...path];
  return suffix ? [...base, suffix] : base;
}
