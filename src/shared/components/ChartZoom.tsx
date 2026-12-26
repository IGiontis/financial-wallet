import type { ReactNode } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { FiEye } from "react-icons/fi";
import styles from "../css/ChartZoom.module.css";

/**
 * "See it bigger", for any chart: the identical drawing, given the whole screen. Button and sheet are separate exports
 * because the button sits in the caller's card header and the sheet at the end of the tree; the caller owns the boolean.
 */
export function ZoomButton({ onClick, label, className }: { onClick: () => void; label?: string; className?: string }) {
  const { t } = useTranslation();
  const text = label ?? t("analytics.expandChart");

  return (
    <button type="button" className={`${styles.expand} ${className ?? ""}`} onClick={onClick} aria-label={text} title={text}>
      {/* An eye, not "enlarge": what opens is the full working, not the same drawing bigger. */}
      <FiEye size={15} aria-hidden />
    </button>
  );
}

interface ZoomModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  hint?: ReactNode;
  /** Legends and scales, kept below the drawing exactly as in the card. */
  footer?: ReactNode;
  /** As tall as its content, for a page of figures rather than one plot to stretch. */
  fit?: boolean;
  children: ReactNode;
}

export function ZoomModal({ open, onClose, title, hint, footer, fit, children }: ZoomModalProps) {
  return (
    // Over the page, not a full screen: closing should feel like putting something down, not like navigating back.
    <Modal isOpen={open} toggle={onClose} size="xl" centered scrollable>
      <ModalHeader toggle={onClose}>
        {title}
      </ModalHeader>
      <ModalBody className="d-flex flex-column">
        {hint && (
          <p className="text-body-secondary mb-2" style={{ fontSize: "var(--fs-small)" }}>
            {hint}
          </p>
        )}
        <div className={fit ? undefined : styles.zoomBody}>{children}</div>
        {footer}
      </ModalBody>
    </Modal>
  );
}
