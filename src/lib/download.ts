/**
 * Helper unduhan file yang konsisten: memakai Blob + anchor di DOM (bukan
 * window.open) supaya tidak diblokir pemblokir popup, tetap membawa cookie
 * sesi, dan bekerja di browser desktop maupun WebView.
 */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Beri waktu cukup agar unduhan besar (PDF/Excel) sempat dimulai browser.
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function fileNameFromDisposition(disposition: string, fallback: string): string {
  if (!disposition) return fallback;
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)"?/i.exec(disposition);
  if (!match?.[1]) return fallback;
  try {
    return decodeURIComponent(match[1].trim());
  } catch {
    return match[1].trim();
  }
}

/**
 * Unduh file dari endpoint API (Excel/PDF) memakai fetch + Blob.
 * Melempar Error berisi pesan server bila gagal.
 */
export async function downloadFromEndpoint(
  url: string,
  fallbackFilename: string
): Promise<void> {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) {
    let message = `Gagal mengunduh file (HTTP ${res.status})`;
    try {
      const contentType = res.headers.get('Content-Type') || '';
      if (contentType.includes('application/json')) {
        const json = await res.json();
        if (json?.error) message = json.error;
      }
    } catch {
      // pakai pesan default
    }
    throw new Error(message);
  }
  const disposition = res.headers.get('Content-Disposition') || '';
  const filename = fileNameFromDisposition(disposition, fallbackFilename);
  const blob = await res.blob();
  saveBlob(blob, filename);
}
