/**
 * Utility centralizzata per la denominazione e il salvataggio dei file di progetto PianteStudio.
 * Ogni file salvato include il nome del progetto + data e ora locale (YYYY-MM-DD_HH-MM).
 */

/** Converte un nome progetto (anche con accenti o spazi) in uno slug sicuro per i nomi file */
export function slugifyProjectName(name: string | undefined | null, fallback = 'progetto'): string {
  const cleaned = (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

/** Formatta data e ora locale in modo leggibile e ordinabile cronologicamente: YYYY-MM-DD_HH-MM */
export function formatDateTimeForFilename(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  return `${year}-${month}-${day}_${hours}-${minutes}`;
}

/**
 * Costruisce il nome completo del file includendo nome progetto, suffisso opzionale,
 * data e ora corrente ed estensione.
 * Es: "casa-via-roma_2026-12-01_01-50.piantestudio.json"
 */
export function buildProjectFileName(
  projectName: string | undefined | null,
  extension: string,
  suffix?: string,
  date: Date = new Date()
): string {
  const safeName = slugifyProjectName(projectName, 'progetto');
  const cleanSuffix = suffix
    ? slugifyProjectName(suffix, '')
    : '';
  const timestamp = formatDateTimeForFilename(date);
  const cleanExt = extension.replace(/^\.+/, '');
  const base = cleanSuffix ? `${safeName}-${cleanSuffix}` : safeName;
  return `${base}_${timestamp}.${cleanExt}`;
}

/** Avvia il download di un file testuale (JSON, CSV, SVG) nel browser */
export function downloadTextFile(content: string, fileName: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
