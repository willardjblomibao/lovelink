import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { useCouple } from "@/context/CoupleContext";
import { distanceKm, reverseGeocode } from "@/lib/utils";
import type { LocationRequest, PartnerLocation } from "@/types";

/**
 * Find Partner, app-wide.
 *
 * Consent model (same as migrations 0003/0007/0009): a person's location is
 * only ever written by that person's own signed-in device. A partner can
 * ASK ("where are you?"); the other person either taps Share, or has
 * opted into auto-share, which answers for them while their app is open.
 *
 * This lives at the app level (not just on the Find Partner page) so that
 * auto-share keeps your pin fresh and requests get answered on any screen.
 */

export type OutgoingStatus =
  | "idle"
  | "sending"
  | "waiting"
  | "shared"
  | "declined"
  | "unanswered";

interface LocationContextValue {
  mine: PartnerLocation | null;
  partner: PartnerLocation | null;
  loading: boolean;
  sharing: boolean;
  error: string | null;
  clearError: () => void;
  autoShare: boolean;
  setAutoShare: (on: boolean) => Promise<void>;
  shareNow: () => Promise<boolean>;
  stopSharing: () => Promise<void>;
  /** "Where are you?" sent to the partner, and how it's going. */
  outgoing: OutgoingStatus;
  askPartner: () => Promise<void>;
  /** A request from the partner waiting for you to answer (auto-share off). */
  incoming: LocationRequest | null;
  answerIncoming: (share: boolean) => Promise<void>;
  /** Short-lived note shown after auto-share answered on your behalf. */
  autoAnswered: boolean;
}

const LocationContext = createContext<LocationContextValue | undefined>(
  undefined,
);

/** Requests older than this are treated as stale and not shown. */
const REQUEST_TTL_MS = 30 * 60 * 1000;
/** Auto-share: skip a save unless you moved this far, or this long passed. */
const MIN_MOVE_KM = 0.03;
const MIN_INTERVAL_MS = 60 * 1000;
/** Re-label (reverse geocode) only after moving this far. */
const RELABEL_KM = 0.15;

function isOpen(r: LocationRequest) {
  return (
    !r.fulfilled_at &&
    !r.declined_at &&
    Date.now() - new Date(r.created_at).getTime() < REQUEST_TTL_MS
  );
}

function getPosition(highAccuracy = true) {
  return new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: highAccuracy,
      timeout: 15_000,
      maximumAge: 0,
    }),
  );
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const { couple, partner: partnerUser } = useCouple();
  const coupleId = couple?.id ?? null;
  const myId = profile?.id ?? null;
  const partnerId = partnerUser?.id ?? null;
  const partnerFirst =
    partnerUser?.display_name?.split(" ")[0] ?? "Your partner";

  const [mine, setMine] = useState<PartnerLocation | null>(null);
  const [partner, setPartner] = useState<PartnerLocation | null>(null);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoShare, setAutoShareState] = useState(false);
  const [outgoing, setOutgoing] = useState<OutgoingStatus>("idle");
  const [incoming, setIncoming] = useState<LocationRequest | null>(null);
  const [autoAnswered, setAutoAnswered] = useState(false);

  const mineRef = useRef<PartnerLocation | null>(null);
  mineRef.current = mine;
  const autoShareRef = useRef(false);
  autoShareRef.current = autoShare;
  const outgoingIdRef = useRef<string | null>(null);
  const outgoingAtRef = useRef<number>(0);
  const unansweredTimer = useRef<ReturnType<typeof setTimeout>>();

  // ---------- Load both pins + my auto-share setting ----------
  useEffect(() => {
    if (!coupleId || !myId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      supabase.from("locations").select("*").eq("couple_id", coupleId),
      supabase
        .from("users")
        .select("auto_share_location")
        .eq("id", myId)
        .single(),
    ]).then(([locRes, prefRes]) => {
      if (cancelled) return;
      let m: PartnerLocation | null = null;
      let p: PartnerLocation | null = null;
      for (const row of (locRes.data as PartnerLocation[]) ?? []) {
        if (row.user_id === myId) m = row;
        else if (row.user_id === partnerId) p = row;
      }
      setMine(m);
      setPartner(p);
      const pref = prefRes.data as { auto_share_location?: boolean } | null;
      setAutoShareState(Boolean(pref?.auto_share_location));
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [coupleId, myId, partnerId]);

  // ---------- Live pin updates ----------
  useEffect(() => {
    if (!coupleId) return;
    const channel = supabase
      .channel(`locations:${coupleId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "locations",
          filter: `couple_id=eq.${coupleId}`,
        },
        (payload: { eventType?: string; new?: unknown; old?: unknown }) => {
          if (payload.eventType === "DELETE") {
            const old = payload.old as Partial<PartnerLocation>;
            if (old.user_id === myId) setMine(null);
            else if (old.user_id === partnerId) setPartner(null);
            return;
          }
          const row = payload.new as PartnerLocation;
          if (!row?.user_id) return;
          if (row.user_id === myId) setMine(row);
          else if (row.user_id === partnerId) {
            setPartner(row);
            // A fresh pin after we asked = they answered.
            if (
              outgoingIdRef.current &&
              new Date(row.updated_at).getTime() >= outgoingAtRef.current - 5000
            ) {
              settleOutgoing("shared");
            }
          }
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coupleId, myId, partnerId]);

  // ---------- Saving my position ----------
  const savePosition = useCallback(
    async (pos: GeolocationPosition, { force }: { force: boolean }) => {
      if (!coupleId || !myId) return false;
      const { latitude, longitude, accuracy } = pos.coords;
      const prev = mineRef.current;
      const movedKm = prev
        ? distanceKm(prev.latitude, prev.longitude, latitude, longitude)
        : Infinity;

      // Auto-share fires often; don't hammer the database with tiny moves.
      if (
        !force &&
        prev &&
        movedKm < MIN_MOVE_KM &&
        Date.now() - new Date(prev.updated_at).getTime() < MIN_INTERVAL_MS
      ) {
        return true;
      }

      // Keep the old place name if we barely moved, so the label doesn't blink.
      const keepLabel = prev?.label && movedKm < RELABEL_KM ? prev.label : null;
      const row = {
        couple_id: coupleId,
        user_id: myId,
        latitude,
        longitude,
        accuracy_meters: accuracy,
        label: keepLabel,
        updated_at: new Date().toISOString(),
      };
      const { data, error: upsertError } = await supabase
        .from("locations")
        .upsert(row, { onConflict: "couple_id,user_id" })
        .select()
        .single();
      if (upsertError) {
        console.error("LoveLink: failed to save location", upsertError);
        setError(`Couldn’t save your location: ${upsertError.message}`);
        return false;
      }
      setMine((data as PartnerLocation) ?? (row as PartnerLocation));

      // Any "where are you?" waiting on me is now answered.
      await supabase
        .from("location_requests")
        .update({ fulfilled_at: new Date().toISOString() })
        .eq("couple_id", coupleId)
        .eq("requested_for", myId)
        .is("fulfilled_at", null);
      setIncoming(null);

      if (!keepLabel) {
        reverseGeocode(latitude, longitude)
          .then(async (label) => {
            if (!label) return;
            const { data: labeled, error: labelError } = await supabase
              .from("locations")
              .update({ label })
              .eq("couple_id", coupleId)
              .eq("user_id", myId)
              .select()
              .single();
            if (!labelError && labeled) setMine(labeled as PartnerLocation);
          })
          .catch(() => {
            /* the pin is saved; a missing place name is fine */
          });
      }
      return true;
    },
    [coupleId, myId],
  );

  const shareNow = useCallback(async () => {
    if (!coupleId || !myId) {
      setError("Link with your partner before sharing your location.");
      return false;
    }
    if (!("geolocation" in navigator)) {
      setError("Location isn’t supported on this device or browser.");
      return false;
    }
    setSharing(true);
    setError(null);
    try {
      const pos = await getPosition(true);
      return await savePosition(pos, { force: true });
    } catch (err) {
      const e = err as GeolocationPositionError;
      setError(
        e?.code === 1
          ? "Location permission is off. Allow it for LoveLink in your browser or phone settings, then try again."
          : e?.code === 3
            ? "Finding your location took too long. Step outside or near a window and try again."
            : "Couldn’t get your location. Try again.",
      );
      return false;
    } finally {
      setSharing(false);
    }
  }, [coupleId, myId, savePosition]);

  // ---------- Auto-share: keep my pin fresh while the app is open ----------
  useEffect(() => {
    if (!autoShare || !coupleId || !myId || !("geolocation" in navigator))
      return;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        savePosition(pos, { force: false });
      },
      () => {
        /* transient watch errors: the next fix or a manual share will retry */
      },
      { enableHighAccuracy: false, maximumAge: 30_000, timeout: 30_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [autoShare, coupleId, myId, savePosition]);

  const setAutoShare = useCallback(
    async (on: boolean) => {
      setAutoShareState(on);
      if (!myId) return;
      const { error: prefError } = await supabase
        .from("users")
        .update({ auto_share_location: on })
        .eq("id", myId);
      if (prefError) {
        console.error("LoveLink: failed to save auto-share setting", prefError);
        setAutoShareState(!on);
        setError("Couldn’t change auto-share. Try again.");
        return;
      }
      if (on) shareNow();
    },
    [myId, shareNow],
  );

  const stopSharing = useCallback(async () => {
    if (!coupleId || !myId) return;
    if (autoShareRef.current) await setAutoShare(false);
    const { error: delError } = await supabase
      .from("locations")
      .delete()
      .eq("couple_id", coupleId)
      .eq("user_id", myId);
    if (delError) {
      setError(
        /policy|permission|row-level/i.test(delError.message)
          ? "Removing your pin needs the latest database update (migration 0009)."
          : `Couldn’t remove your location: ${delError.message}`,
      );
      return;
    }
    setMine(null);
  }, [coupleId, myId, setAutoShare]);

  // ---------- Incoming "where are you?" ----------
  const handleIncoming = useCallback(
    (req: LocationRequest) => {
      if (!isOpen(req)) return;
      if (autoShareRef.current) {
        shareNow().then((ok) => {
          if (ok) {
            setAutoAnswered(true);
            setTimeout(() => setAutoAnswered(false), 4000);
          } else {
            setIncoming(req); // couldn't auto-answer: let them decide
          }
        });
        return;
      }
      setIncoming(req);
      navigator.vibrate?.([30, 60, 30]);
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted" &&
        document.hidden
      ) {
        new Notification(`${partnerFirst} is asking where you are`, {
          body: "Open LoveLink to share your location, or say not now.",
          icon: "/icons/icon-192.png",
        });
      }
    },
    [shareNow, partnerFirst],
  );

  useEffect(() => {
    if (!coupleId || !myId) return;
    // Something may have been asked while the app was closed.
    supabase
      .from("location_requests")
      .select("*")
      .eq("couple_id", coupleId)
      .eq("requested_for", myId)
      .is("fulfilled_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .then(({ data }) => {
        const latest = (data as LocationRequest[] | null)?.[0];
        if (latest) handleIncoming(latest);
      });

    const channel = supabase
      .channel(`location-requests:${coupleId}:${myId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "location_requests",
          filter: `couple_id=eq.${coupleId}`,
        },
        (payload: { eventType?: string; new?: unknown }) => {
          const req = payload.new as LocationRequest;
          if (!req?.id) return;
          if (req.requested_for === myId) {
            if (payload.eventType === "INSERT") handleIncoming(req);
            else if (!isOpen(req))
              setIncoming((cur) => (cur?.id === req.id ? null : cur));
          } else if (req.id === outgoingIdRef.current) {
            if (req.declined_at) settleOutgoing("declined");
            else if (req.fulfilled_at) settleOutgoing("shared");
          }
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coupleId, myId]);

  const answerIncoming = useCallback(
    async (share: boolean) => {
      const req = incoming;
      if (!req) return;
      if (share) {
        await shareNow();
        return;
      }
      setIncoming(null);
      const { error: upErr } = await supabase
        .from("location_requests")
        .update({ declined_at: new Date().toISOString() })
        .eq("id", req.id);
      if (upErr)
        console.warn(
          "LoveLink: decline not saved (run migration 0009?)",
          upErr.message,
        );
    },
    [incoming, shareNow],
  );

  // ---------- Outgoing "where are you?" ----------
  function settleOutgoing(status: OutgoingStatus) {
    clearTimeout(unansweredTimer.current);
    outgoingIdRef.current = null;
    setOutgoing(status);
    setTimeout(
      () => setOutgoing((s) => (s === status ? "idle" : s)),
      status === "declined" ? 6000 : 4000,
    );
  }

  const askPartner = useCallback(async () => {
    if (!coupleId || !myId || !partnerId) {
      setError("Link with your partner first.");
      return;
    }
    setError(null);
    setOutgoing("sending");
    outgoingAtRef.current = Date.now();
    const { data, error: reqError } = await supabase
      .from("location_requests")
      .insert({
        couple_id: coupleId,
        requested_by: myId,
        requested_for: partnerId,
      })
      .select()
      .single();
    if (reqError) {
      setOutgoing("idle");
      setError(`Couldn’t send your request: ${reqError.message}`);
      return;
    }
    outgoingIdRef.current = (data as LocationRequest | null)?.id ?? null;
    setOutgoing("waiting");
    clearTimeout(unansweredTimer.current);
    unansweredTimer.current = setTimeout(() => {
      setOutgoing((s) => (s === "waiting" ? "unanswered" : s));
    }, 90_000);
  }, [coupleId, myId, partnerId]);

  useEffect(() => () => clearTimeout(unansweredTimer.current), []);

  return (
    <LocationContext.Provider
      value={{
        mine,
        partner,
        loading,
        sharing,
        error,
        clearError: () => setError(null),
        autoShare,
        setAutoShare,
        shareNow,
        stopSharing,
        outgoing,
        askPartner,
        incoming,
        answerIncoming,
        autoAnswered,
      }}
    >
      {children}
    </LocationContext.Provider>
  );
}

export function useLocationShare() {
  const ctx = useContext(LocationContext);
  if (!ctx)
    throw new Error("useLocationShare must be used within LocationProvider");
  return ctx;
}
