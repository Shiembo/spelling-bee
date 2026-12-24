/** Read a saved value, falling back to the name used before the rename. */
export function readStored(key: string, legacy: string): string | null {
  return localStorage.getItem(key) ?? localStorage.getItem(legacy);
}

export function writeStored(key: string, value: string): void {
  localStorage.setItem(key, value);
}

export function removeStored(key: string, legacy: string): void {
  localStorage.removeItem(key);
  localStorage.removeItem(legacy);
}

export function readSession(key: string, legacy: string): string | null {
  return sessionStorage.getItem(key) ?? sessionStorage.getItem(legacy);
}

export function writeSession(key: string, value: string): void {
  sessionStorage.setItem(key, value);
}
