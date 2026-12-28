import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { CALL_CREATED_EVENT } from "../lib/api/client";
import { usePortal, useScreenPath } from "../portals/PortalContext";

/**
 * 7 Dec: when this person places a call (the Call button on a profile, Call next, or the dial pad) the screen goes to the Call tab,
 * where the whole call is: the timer, mute, hold, keypad, hand-over and three-way. Already there: nothing happens. Only a call this
 * tab placed does it (the event), never an incoming call or another tab's.
 * Owner, 28 Dec 2026: not on the call agent console, where the agent stays on the page they called from.
 */
export function CallTabRedirect() {
  const portal = usePortal();
  const to = useScreenPath();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const hasTab = portal.key !== "call-agent" && portal.screens.some((s) => s.id === "CA19-Call");
  const target = hasTab ? to("CA19-Call") : null;
  useEffect(() => {
    if (!target) return;
    const onCreated = (e: Event) => {
      if ((e as CustomEvent<{ keepScreen?: boolean }>).detail?.keepScreen) return;
      if (pathname !== target) navigate(target);
    };
    window.addEventListener(CALL_CREATED_EVENT, onCreated);
    return () => window.removeEventListener(CALL_CREATED_EVENT, onCreated);
  }, [target, pathname, navigate]);
  return null;
}
