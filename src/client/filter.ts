/** Case-insensitive substring filter for intro file names (UI P1). */
export function filterIntroFiles(files: string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return files;
  return files.filter((f) => f.toLowerCase().includes(q));
}
