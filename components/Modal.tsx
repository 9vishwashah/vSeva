import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSwipeDismiss } from '../hooks/useSwipeDismiss';

interface ModalProps {
    open: boolean;
    onClose: () => void;
    children: React.ReactNode;
    maxWidth?: string; // Tailwind max-w-* class, default max-w-lg
    closeOnBackdrop?: boolean; // default true
    className?: string; // extra classes on the white card (e.g. border-t-4 border-orange-500)
    // Screen point (e.g. the centre of the avatar that was tapped) the pop-up grows out of and shrinks back
    // into when it closes, like a macOS window opening from its Dock icon. Without it: the usual fade + scale.
    origin?: { x: number; y: number } | null;
}

const ZOOM_OUT_MS = 240;
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// One shared overlay + entrance animation + scroll-lock for every pop-up in
// the app, so they all look and behave the same way instead of each screen
// hand-rolling its own backdrop/animation classes.
//
// Two real bugs this fixes, not just style:
// 1. animate-in/fade-in/zoom-in are Tailwind's animate plugin classes, which
//    the Play CDN (index.html) never loads — they were completely inert, so
//    every modal using them popped in instantly with zero transition. The
//    app-modal-backdrop/app-modal-card classes below are real keyframe
//    animations defined in index.html, mirroring the existing app-stagger-in
//    shim already used elsewhere for the same reason.
// 2. The app's whole page scrolls inside <main> (see Layout.tsx), not
//    document.body/html — those never scroll here. Locking <main>'s overflow
//    while open (and restoring its exact scrollTop on close) is the right
//    place to scroll-lock in this layout. Layout.tsx also reserves a stable
//    scrollbar gutter on <main>, so toggling its overflow never removes/adds
//    the scrollbar width and can't cause a reflow "jump" behind the modal.
const Modal: React.FC<ModalProps> = ({ open, onClose, children, maxWidth = 'max-w-lg', closeOnBackdrop = true, className = '', origin = null }) => {
    const scrollTopRef = useRef(0);
    // Zoom-from-origin: keep the last content and origin so the pop-up can shrink back after the parent has
    // already cleared what it was showing (open = false usually goes with clearing that state).
    const zoom = !!origin && !reducedMotion();
    const lastChildren = useRef<React.ReactNode>(children);
    const lastOrigin = useRef(origin);
    if (open) { lastChildren.current = children; lastOrigin.current = origin; }
    // set during render (not in an effect), so there is no blank frame between "closed" and "shrinking back"
    const [closing, setClosing] = useState(false);
    const [prevOpen, setPrevOpen] = useState(open);
    if (prevOpen !== open) {
        setPrevOpen(open);
        setClosing(!open && !!lastOrigin.current && !reducedMotion());
    }
    useEffect(() => {
        if (!closing) return;
        const t = window.setTimeout(() => setClosing(false), ZOOM_OUT_MS);
        return () => window.clearTimeout(t);
    }, [closing]);
    // Pull the pop-up down to close it (touch screens; Escape is already handled just below).
    const swipe = useSwipeDismiss(onClose, { enabled: open && closeOnBackdrop, escape: false });

    useEffect(() => {
        if (!open) return;
        const main = document.querySelector('main');
        if (!main) return;
        scrollTopRef.current = main.scrollTop;
        const prevOverflow = main.style.overflow;
        main.style.overflow = 'hidden';
        return () => {
            main.style.overflow = prevOverflow;
            main.scrollTop = scrollTopRef.current;
        };
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open, onClose]);

    if (!open && !closing) return null;

    // offset from the screen centre (where the card sits) to the origin point: the card starts there, tiny
    const o = (open ? origin : lastOrigin.current) || null;
    const zoomStyle = o && (zoom || closing)
        ? ({ '--ox': `${Math.round(o.x - window.innerWidth / 2)}px`, '--oy': `${Math.round(o.y - window.innerHeight / 2)}px` } as React.CSSProperties)
        : undefined;
    const cardAnim = closing ? 'app-modal-zoom-out' : zoom ? 'app-modal-zoom' : 'app-modal-card';

    // Rendered into <body> (not inline): a position:fixed overlay nested inside a transformed/animated page
    // wrapper is sized to that wrapper, not the viewport, which left a strip at the top un-dimmed.
    return createPortal(
        <div
            ref={swipe.backdropRef}
            className={`fixed inset-0 z-[100] bg-ink/45 flex items-center justify-center p-4 ${closing ? 'app-modal-backdrop-out pointer-events-none' : 'app-modal-backdrop'}`}
            onClick={closeOnBackdrop && !closing ? onClose : undefined}
        >
            <div
                ref={swipe.sheetRef}
                {...swipe.handlers}
                className={`bg-surface rounded-[28px] ring-1 ring-inset ring-line/70 shadow-[0_24px_64px_rgb(29_29_27/0.2)] w-full ${maxWidth} overflow-hidden ${cardAnim} flex flex-col max-h-[90vh] ${className}`}
                style={zoomStyle}
                onClick={e => e.stopPropagation()}
            >
                {open ? children : lastChildren.current}
            </div>
        </div>,
        document.body
    );
};

export default Modal;
