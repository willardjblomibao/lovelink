import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { reverseGeocode } from '@/lib/utils';
import type { PartnerLocation } from '@/types';

export function useLocation(coupleId: string | null, myId: string | null, partnerId: string | null) {
  const [mine, setMine] = useState<PartnerLocation | null>(null);
  const [partner, setPartner] = useState<PartnerLocation | null>(null);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [autoShare, setAutoShare] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (!coupleId) return;
    const { data } = await supabase.from('locations').select('*').eq('couple_id', coupleId);
    for (const row of (data as PartnerLocation[]) ?? []) {
      if (row.user_id === myId) setMine(row);
      else if (row.user_id === partnerId) setPartner(row);
    }
    setLoading(false);
  }, [coupleId, myId, partnerId]);

  useEffect(() => {
    load();
  }, [load]);

  // Load this user's own auto-share preference so the toggle reflects reality
  // across devices/sessions rather than resetting on refresh.
  useEffect(() => {
    if (!myId) return;
    supabase
      .from('users')
      .select('auto_share_location')
      .eq('id', myId)
      .single()
      .then(({ data }) => {
        if (data) setAutoShare(Boolean((data as { auto_share_location: boolean }).auto_share_location));
      });
  }, [myId]);

  useEffect(() => {
    if (!coupleId) return;
    const channel = supabase
      .channel(`locations:${coupleId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'locations', filter: `couple_id=eq.${coupleId}` },
        (payload) => {
          const row = payload.new as PartnerLocation;
          if (row.user_id === myId) setMine(row);
          else if (row.user_id === partnerId) setPartner(row);
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [coupleId, myId, partnerId]);

  const shareCurrentLocation = useCallback(() => {
    if (!coupleId || !myId) {
      setError('You need to be linked with your partner before sharing your location.');
      return;
    }
    if (!('geolocation' in navigator)) {
      setError('Location isn\u2019t supported on this device/browser.');
      return;
    }
    setSharing(true);
    setError(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const basePayload = {
          couple_id: coupleId,
          user_id: myId,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy_meters: pos.coords.accuracy,
          updated_at: new Date().toISOString()
        };

        // Save immediately so the partner sees a pin without waiting on geocoding,
        // then upgrade the row with a human-readable place name once it resolves.
        const { data, error: upsertError } = await supabase
          .from('locations')
          .upsert({ ...basePayload, label: null }, { onConflict: 'couple_id,user_id' })
          .select()
          .single();

        if (upsertError) {
          console.error('LoveLink: failed to save location', upsertError);
          setSharing(false);
          setError(`Couldn\u2019t save your location: ${upsertError.message}`);
          return;
        }

        setMine((data as PartnerLocation) ?? ({ ...basePayload, label: null } as PartnerLocation));
        setSharing(false);

        // If this share was fulfilling a partner's "Locate me" request, mark it done.
        await supabase
          .from('location_requests')
          .update({ fulfilled_at: new Date().toISOString() })
          .eq('couple_id', coupleId)
          .eq('requested_for', myId)
          .is('fulfilled_at', null);

        try {
          const label = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
          if (!label) return;

          const { data: labeled, error: labelError } = await supabase
            .from('locations')
            .update({ label })
            .eq('couple_id', coupleId)
            .eq('user_id', myId)
            .select()
            .single();

          // Only upgrade state if the label attach actually succeeded — never
          // clear a location that was already saved just because this step failed.
          if (!labelError && labeled) {
            setMine(labeled as PartnerLocation);
          }
        } catch {
          // Silently ignore geocoding/label failures — the coordinates are already saved.
        }
      },
      (err) => {
        setSharing(false);
        if (err.code === err.PERMISSION_DENIED) {
          setError('Location permission was denied. Enable it in your browser/site settings to share.');
        } else {
          setError('Couldn\u2019t get your location. Try again.');
        }
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 }
    );
  }, [coupleId, myId]);

  // "Locate partner" — ask them to share right now. If their app is open and
  // they've opted into auto-share, this resolves near-instantly. Otherwise it
  // just leaves the request queued and we fall back to their last known pin
  // (already showing above) — there's no way to pull a location from someone
  // who isn't signed in anywhere, and that's intentional.
  const requestPartnerLocation = useCallback(async () => {
    if (!coupleId || !myId || !partnerId) {
      setError('You need to be linked with your partner first.');
      return;
    }
    setRequestSent(true);
    const { error: reqError } = await supabase
      .from('location_requests')
      .insert({ couple_id: coupleId, requested_by: myId, requested_for: partnerId });
    if (reqError) {
      setRequestSent(false);
      setError(`Couldn\u2019t send a locate request: ${reqError.message}`);
    } else {
      setTimeout(() => setRequestSent(false), 4000);
    }
  }, [coupleId, myId, partnerId]);

  // Listen for incoming "locate me" requests from the partner and, only if
  // this user has explicitly opted into auto-share, respond automatically.
  useEffect(() => {
    if (!coupleId || !myId) return;
    const channel = supabase
      .channel(`location-requests:${coupleId}:${myId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'location_requests',
          filter: `requested_for=eq.${myId}`
        },
        () => {
          if (autoShare) {
            shareCurrentLocation();
          }
          // If auto-share is off, we deliberately do nothing automatic here —
          // the requester's insert + the UI's own toast/banner is enough to
          // prompt this user to tap "Share" themselves.
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [coupleId, myId, autoShare, shareCurrentLocation]);

  const setAutoShareEnabled = useCallback(
    async (enabled: boolean) => {
      setAutoShare(enabled);
      if (!myId) return;
      const { error: prefError } = await supabase
        .from('users')
        .update({ auto_share_location: enabled })
        .eq('id', myId);
      if (prefError) {
        console.error('LoveLink: failed to update auto-share preference', prefError);
      }
    },
    [myId]
  );

  // While auto-share is on and the tab is open/visible, keep this user's pin
  // fresh in the background of the app itself (not the device/OS — a browser
  // tab can't run once it's fully closed or the person is signed out).
  useEffect(() => {
    if (!autoShare || !coupleId || !myId || !('geolocation' in navigator)) {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    const id = navigator.geolocation.watchPosition(
      () => shareCurrentLocation(),
      () => {
        /* ignore transient watch errors; the next tick or manual share will retry */
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 }
    );
    watchIdRef.current = id;
    return () => {
      navigator.geolocation.clearWatch(id);
      watchIdRef.current = null;
    };
    // shareCurrentLocation is stable via useCallback on [coupleId, myId]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoShare, coupleId, myId]);

  return {
    mine,
    partner,
    loading,
    sharing,
    error,
    autoShare,
    setAutoShareEnabled,
    requestSent,
    requestPartnerLocation,
    shareCurrentLocation
  };
}
