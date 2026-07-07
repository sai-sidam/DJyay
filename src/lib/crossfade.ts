/** Equal-power crossfade gain curves. */

export function equalPowerGains(t: number): { gainA: number; gainB: number } {
  const clamped = Math.max(0, Math.min(1, t));
  return {
    gainA: Math.cos(clamped * Math.PI * 0.5),
    gainB: Math.sin(clamped * Math.PI * 0.5),
  };
}

export function linearGains(t: number): { gainA: number; gainB: number } {
  const clamped = Math.max(0, Math.min(1, t));
  return {
    gainA: 1 - clamped,
    gainB: clamped,
  };
}
