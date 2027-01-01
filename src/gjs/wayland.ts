import Meta from 'gi://Meta';

export function isWayland() {
  return (Meta as any).is_wayland_compositor?.() ?? true;
}
