import { afterEach, describe, expect, it, vi } from "vitest";

import { holdKeyboard } from "./keyboardHold";

describe("holdKeyboard", () => {
  afterEach(() => vi.useRealTimers());

  it("focuses an invisible field at the tap and removes it once the real text box takes focus", () => {
    holdKeyboard(300);
    const field = document.activeElement as HTMLTextAreaElement;
    expect(field.tagName).toBe("TEXTAREA");
    expect(field.style.top).toBe("300px");
    expect(field.style.opacity).toBe("0");

    const real = document.createElement("textarea");
    document.body.appendChild(real);
    real.focus();
    expect(document.activeElement).toBe(real);
    expect(field.isConnected).toBe(false);
    real.remove();
  });

  it("removes the field when cancelled or when nothing takes focus", () => {
    const release = holdKeyboard(0);
    const field = document.activeElement as HTMLTextAreaElement;
    release();
    expect(field.isConnected).toBe(false);

    vi.useFakeTimers();
    holdKeyboard(0);
    const waiting = document.activeElement as HTMLTextAreaElement;
    vi.advanceTimersByTime(8000);
    expect(waiting.isConnected).toBe(false);
  });
});
