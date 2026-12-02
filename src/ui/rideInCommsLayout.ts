// Keep at least half the phone for the ride. If the live rides would take more,
// their controls scroll inside the space we actually reserve.
export function rideInCommsLayout(height: number, rowHeight: number, count: number, inset: number, gap: number) {
  const rows = count * rowHeight;
  const reserved = Math.min(Math.floor(height / 2), rows + inset + gap);
  const available = Math.max(0, reserved - inset - gap);
  return { reserved, scrollHeight: rows > available ? available : null };
}
