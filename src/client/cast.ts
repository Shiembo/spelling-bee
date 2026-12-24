/** Plug in a Google Cast receiver app id here later. Android Chrome cannot find a TV without one. */
export const CAST_APP_ID = "";

export type ViewerDevice = "iphone" | "android" | "computer";

export function viewerDevice(ua = navigator.userAgent, platform = navigator.platform, touchPoints = navigator.maxTouchPoints): ViewerDevice {
  if (/iPhone|iPad|iPod/i.test(ua) || (platform === "MacIntel" && touchPoints > 1)) return "iphone";
  if (/Android/i.test(ua)) return "android";
  return "computer";
}

export function deviceLabel(device: ViewerDevice): string {
  if (device === "iphone") return "This iPhone or iPad";
  if (device === "android") return "This Android phone";
  return "This computer";
}

export function castIcon(): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 20h8" stroke="currentColor" stroke-width="2"/><path d="M7 14c2-2 8-2 10 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
}

export function tvAddress(code: string): string {
  const origin = location.origin;
  return code ? `${origin}/tv/${code}` : `${origin}/tv`;
}

export function castPanelHtml(options: {
  code: string;
  device: ViewerDevice;
  canCast: boolean;
  status: string;
}): string {
  const address = tvAddress(options.code);
  const mirroring = options.device === "iphone"
    ? `<section class="cast-block" data-testid="cast-mirror">
        <h3>Screen Mirroring</h3>
        <p>Open Control Centre, tap Screen Mirroring, then pick the TV.</p>
        <p>This phone will show the TV screen, so play on another one.</p>
      </section>`
    : "";
  const cast = options.canCast
    ? `<button class="primary" id="cast-start" type="button" data-testid="cast-button">Cast to a TV</button>
       <button class="secondary" id="cast-reconnect" type="button" ${options.status === "Disconnected" ? "" : "hidden"}>Reconnect</button>`
    : "";
  return `
    <div class="cast-panel" data-testid="cast-panel" role="dialog" aria-label="Connect to TV">
      <h2>Connect to TV</h2>
      <p class="cast-device" data-testid="cast-device">${deviceLabel(options.device)}</p>
      ${mirroring}
      ${cast}
      <p class="cast-status" data-testid="cast-status">${options.status}</p>
      <section class="cast-block">
        <h3>TV browser</h3>
        <p>Open this address on the TV and enter the code.</p>
        <p class="cast-address" data-testid="cast-address">${address}</p>
        ${options.code ? `<p class="cast-code" data-testid="cast-code">${options.code}</p>` : `<p>Create a room to get a code.</p>`}
      </section>
      <button class="secondary" id="cast-close" type="button">Close</button>
    </div>
  `;
}

type Availability = { value: boolean; onchange: ((event: Event) => void) | null };
type Connection = {
  id: string;
  state: string;
  terminate: () => void;
  addEventListener: (type: string, listener: () => void) => void;
};
type RequestLike = {
  getAvailability: () => Promise<Availability>;
  start: () => Promise<Connection>;
  reconnect?: (id: string) => Promise<Connection>;
};

function presentationCtor(): (new (urls: string[]) => RequestLike) | null {
  const ctor = (window as unknown as { PresentationRequest?: new (urls: string[]) => RequestLike }).PresentationRequest;
  return typeof ctor === "function" ? ctor : null;
}

export function castSupportedHere(): boolean {
  if (!presentationCtor()) return false;
  const device = viewerDevice();
  if (device === "iphone") return false;
  if (device === "android" && !CAST_APP_ID) return false;
  return true;
}

export async function displayAvailable(code: string): Promise<boolean> {
  if (!castSupportedHere()) return false;
  try {
    const request = new (presentationCtor()!)([tvAddress(code)]);
    const availability = await request.getAvailability();
    return Boolean(availability?.value);
  } catch {
    return false;
  }
}

export async function startCast(code: string): Promise<{ ok: true; connection: Connection } | { ok: false; reason: "cancelled" | "none" }> {
  const request = new (presentationCtor()!)([tvAddress(code)]);
  try {
    const connection = await request.start();
    sessionStorage.setItem("whizzlebee.cast", connection.id);
    return { ok: true, connection };
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError" || name === "AbortError") return { ok: false, reason: "cancelled" };
    return { ok: false, reason: "none" };
  }
}

export async function reconnectCast(code: string): Promise<Connection | null> {
  const id = sessionStorage.getItem("whizzlebee.cast") ?? sessionStorage.getItem("hearthbee.cast");
  const ctor = presentationCtor();
  if (!id || !ctor) return null;
  const request = new ctor([tvAddress(code)]);
  if (!request.reconnect) return null;
  try {
    return await request.reconnect(id);
  } catch {
    return null;
  }
}
