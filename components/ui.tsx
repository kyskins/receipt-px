"use client";
import { useState, useSyncExternalStore } from "react";
import { useApp } from "./shell";
import { Drawer } from "vaul";
import { motion, AnimatePresence } from "motion/react";
import { EASE_PREMIUM } from "@/lib/motion";
function subscribe(listener: () => void) {
  const m = matchMedia("(max-width:640px)");
  m.addEventListener("change", listener);
  return () => m.removeEventListener("change", listener);
}
import * as D from "@radix-ui/react-dialog";
import { Close as X } from "pixelarticons/react/Close.js";
export function useMobile() {
  return useSyncExternalStore(
    subscribe,
    () => matchMedia("(max-width:640px)").matches,
    () => false,
  );
}
export function ResponsivePanel({
  title,
  children,
  className,
  action,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
  action?: string;
}) {
  const mobile = useMobile();
  const [open, toggle] = useState(false);
  if (!mobile) return <div className={className ?? "stack"}>{children}</div>;
  return (
    <>
      <button onClick={() => toggle(true)} aria-haspopup="dialog">
        {title}
      </button>
      {open && (
        <Modal title={title} close={() => toggle(false)}>
          {children}
          {action && (
            <button className="primary" onClick={() => toggle(false)}>
              {action}
            </button>
          )}
        </Modal>
      )}
    </>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const mobile = useMobile();
  if (mobile)
    return (
      <Drawer.Root
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <Drawer.Portal>
          <Drawer.Overlay className="overlay" />
          <Drawer.Content
            data-lenis-prevent
            aria-describedby={undefined}
            className="panel stack sheet"
          >
            <Drawer.Handle />
            <div className="between">
              <Drawer.Title>{title}</Drawer.Title>
              <Drawer.Close aria-label="Close">
                <X className="pixel-icon" />
              </Drawer.Close>
            </div>
            {children}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  return (
    <D.Root
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <D.Portal>
        <D.Overlay className="overlay" />
        <D.Content
          data-lenis-prevent
          aria-describedby={undefined}
          className="panel dialog stack"
        >
          <AnimatePresence mode="wait">
            <motion.div
              className="stack"
              key={title}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.22, ease: EASE_PREMIUM }}
            >
              <div className="between">
                <D.Title>{title}</D.Title>
                <D.Close aria-label="Close">
                  <X className="pixel-icon" />
                </D.Close>
              </div>
              {children}
            </motion.div>
          </AnimatePresence>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
export function State({
  loading,
  error,
  retry,
  empty,
}: {
  loading?: boolean;
  error?: Error | null;
  retry?: () => void;
  empty?: string;
}) {
  const { t } = useApp();
  return loading ? (
    <div role="status" aria-label="Loading" className="skeleton" />
  ) : error ? (
    <div className="row error" role="alert">
      {error.message}
      {retry && <button onClick={retry}>{t("Повторить", "Retry")}</button>}
    </div>
  ) : empty ? (
    <p>{empty}</p>
  ) : null;
}
