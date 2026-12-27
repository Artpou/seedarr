import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";

const PREVIEW_OPEN_DELAY_MS = 600;
const PREVIEW_STILL_THRESHOLD_PX = 8;

export function hasPointerMoved(
  origin: { x: number; y: number },
  next: { x: number; y: number },
  thresholdPx = PREVIEW_STILL_THRESHOLD_PX,
): boolean {
  const dx = next.x - origin.x;
  const dy = next.y - origin.y;
  return dx * dx + dy * dy >= thresholdPx * thresholdPx;
}

/** Opens only after `delayMs` of hover with a still pointer. Movement or scroll resets the wait. */
export function useStillHoverOpen(enabled = true, delayMs = PREVIEW_OPEN_DELAY_MS) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const hoveringRef = useRef(false);
  const openRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current == null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const scheduleOpen = useCallback(() => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (!hoveringRef.current) return;
      openRef.current = true;
      setOpen(true);
    }, delayMs);
  }, [clearTimer, delayMs]);

  const onPointerEnter = (event: PointerEvent) => {
    if (!enabled) return;
    hoveringRef.current = true;
    originRef.current = { x: event.clientX, y: event.clientY };
    if (!openRef.current) scheduleOpen();
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!enabled) return;
    if (!hoveringRef.current || openRef.current) return;
    const origin = originRef.current;
    const next = { x: event.clientX, y: event.clientY };
    if (origin && !hasPointerMoved(origin, next)) return;
    originRef.current = next;
    scheduleOpen();
  };

  const onPointerLeave = () => {
    hoveringRef.current = false;
    originRef.current = null;
    if (!openRef.current) clearTimer();
  };

  const onOpenChange = (next: boolean) => {
    if (next) return;
    openRef.current = false;
    setOpen(false);
    clearTimer();
  };

  useEffect(() => {
    if (!enabled || open) return;

    const resetIfWaiting = () => {
      if (!hoveringRef.current || openRef.current) return;
      scheduleOpen();
    };

    window.addEventListener("scroll", resetIfWaiting, true);
    window.addEventListener("wheel", resetIfWaiting, { capture: true, passive: true });
    return () => {
      window.removeEventListener("scroll", resetIfWaiting, true);
      window.removeEventListener("wheel", resetIfWaiting, true);
    };
  }, [enabled, open, scheduleOpen]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  return { open, onOpenChange, onPointerEnter, onPointerMove, onPointerLeave };
}
