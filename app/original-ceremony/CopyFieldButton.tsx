"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

let listenersInitialized = false;
let lastMessage = "";
const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

function legacyCopy(text: string): boolean {
  const field = Object.assign(document.createElement("textarea"), { value: text });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
  }
}

function reportCopy(button: HTMLElement, ok: boolean) {
  const tip = button.nextElementSibling as HTMLElement | null;
  clearTimeout(timers.get(button));
  button.removeAttribute("data-copied");
  button.removeAttribute("data-failed");

  let message = ok ? "Copied" : "Copy failed";
  if (message === lastMessage) message += "\u00A0";
  lastMessage = message;

  if (tip) tip.textContent = "";
  void button.offsetWidth;
  button.setAttribute(ok ? "data-copied" : "data-failed", "");
  requestAnimationFrame(() => {
    if (tip) tip.textContent = message;
  });

  timers.set(
    button,
    setTimeout(() => {
      button.removeAttribute("data-copied");
      button.removeAttribute("data-failed");
      if (tip) tip.textContent = "";
    }, 1800)
  );
}

async function performCopy(button: HTMLElement, target: HTMLElement) {
  const text =
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
      ? target.value
      : target.innerText.trim();
  if (!text) return;

  try {
    await navigator.clipboard.writeText(text);
    reportCopy(button, true);
  } catch {
    reportCopy(button, legacyCopy(text));
  }
}

function ensureCopyListeners() {
  if (listenersInitialized || typeof window === "undefined") return;
  listenersInitialized = true;

  if ("CommandEvent" in window) {
    document.addEventListener(
      "command",
      (event: Event) => {
        const cmdEvent = event as Event & {
          command?: string;
          source?: HTMLElement | null;
          target?: EventTarget | null;
        };
        if (
          cmdEvent.command === "--copy" &&
          cmdEvent.source instanceof HTMLElement &&
          cmdEvent.target instanceof HTMLElement
        ) {
          void performCopy(cmdEvent.source, cmdEvent.target);
        }
      },
      true
    );
  } else {
    document.addEventListener("click", (event) => {
      const el = event.target as HTMLElement | null;
      const button = el?.closest('button[command="--copy"]') as HTMLElement | null;
      if (!button) return;
      const targetId = button.getAttribute("commandfor");
      if (!targetId) return;
      const target = document.getElementById(targetId);
      if (target) void performCopy(button, target);
    });
  }
}

interface CopyFieldButtonProps {
  targetId: string;
  label?: string;
  ariaLabel?: string;
  className?: string;
}

export function CopyFieldButton({
  targetId,
  label = "복사",
  ariaLabel,
  className = "",
}: CopyFieldButtonProps) {
  const [copiedVisual, setCopiedVisual] = useState(false);

  useEffect(() => {
    ensureCopyListeners();
  }, []);

  const handleVisualSync = (e: React.MouseEvent<HTMLButtonElement>) => {
    const btn = e.currentTarget;
    setTimeout(() => {
      setCopiedVisual(btn.hasAttribute("data-copied"));
    }, 30);
    setTimeout(() => {
      setCopiedVisual(false);
    }, 1850);
  };

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={handleVisualSync}
        {...({ command: "--copy", commandfor: targetId } as Record<string, string>)}
        {...(ariaLabel ? { "aria-label": ariaLabel } : {})}
        className={`group inline-flex min-w-[24px] min-h-[24px] items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800/90 px-2.5 py-1 text-xs font-semibold text-zinc-200 transition-colors hover:border-[#ff5500] hover:bg-[#ff5500] hover:text-white data-[copied]:border-emerald-500 data-[copied]:bg-emerald-600 data-[copied]:text-white ${className}`}
      >
        {copiedVisual ? (
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {label && <span>{copiedVisual ? "복사됨" : label}</span>}
      </button>
      <span
        role="status"
        className="pointer-events-none absolute -top-7 right-0 whitespace-nowrap rounded bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-emerald-400 opacity-0 transition-opacity duration-150 [[data-copied]+&]:opacity-100 [[data-failed]+&]:text-rose-400 [[data-failed]+&]:opacity-100 motion-reduce:transition-none"
      />
    </span>
  );
}

