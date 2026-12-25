import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type { BackgroundGeolocationPlugin, Location } from '@capacitor-community/background-geolocation';

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');

const OFFLINE_GPS_QUEUE_KEY = 'mae_offline_gps_queue_v1';

export interface GpsPositionUpdate {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  speed?: number | null;
  time: number;
  source: 'android_apk_background' | 'web_browser';
}

export interface QueuedGpsPing extends GpsPositionUpdate {
  agentId: string;
  queuedAt: string;
}

export function loadOfflineGpsQueue(): QueuedGpsPing[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OFFLINE_GPS_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineGpsPing(ping: QueuedGpsPing): QueuedGpsPing[] {
  const existing = loadOfflineGpsQueue();
  const next = [ping, ...existing].slice(0, 200);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(OFFLINE_GPS_QUEUE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function replaceOfflineGpsQueue(pings: QueuedGpsPing[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (pings.length === 0) {
      localStorage.removeItem(OFFLINE_GPS_QUEUE_KEY);
    } else {
      localStorage.setItem(OFFLINE_GPS_QUEUE_KEY, JSON.stringify(pings.slice(0, 200)));
    }
  } catch {}
}

/** Actionable messages for the standard GeolocationPositionError codes. */
export function describeGeolocationError(code?: number, fallback?: string): string {
  switch (code) {
    case 1: // PERMISSION_DENIED
      return 'Location permission denied. Please allow Location access (browser Site Settings → Location), then tap Retry GPS.';
    case 2: // POSITION_UNAVAILABLE
      return 'GPS position unavailable. Turn ON device Location/GPS (and move to open sky), then tap Retry GPS.';
    case 3: // TIMEOUT
      return 'GPS took too long to lock. Move outdoors / near a window, then tap Retry GPS.';
    default:
      return fallback || 'Unable to read GPS. Turn on Location and tap Retry GPS.';
  }
}

export function clearOfflineGpsQueue(): void {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(OFFLINE_GPS_QUEUE_KEY);
  }
}

export const nativeGpsService = {
  isAndroidNativeApk(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  },

  isNativePlatform(): boolean {
    return Capacitor.isNativePlatform();
  },

  async getCurrentPosition(): Promise<GpsPositionUpdate> {
    if (Capacitor.isNativePlatform()) {
      await Geolocation.requestPermissions();
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 15000
      });
      return {
        latitude: Number(pos.coords.latitude.toFixed(6)),
        longitude: Number(pos.coords.longitude.toFixed(6)),
        accuracyMeters: Math.round(pos.coords.accuracy || 10),
        speed: pos.coords.speed,
        time: pos.timestamp || Date.now(),
        source: 'android_apk_background'
      };
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      throw new Error('Geolocation is not supported on this device/browser.');
    }

    return new Promise((resolve, reject) => {
      const toResult = (pos: GeolocationPosition): GpsPositionUpdate => ({
        latitude: Number(pos.coords.latitude.toFixed(6)),
        longitude: Number(pos.coords.longitude.toFixed(6)),
        accuracyMeters: Math.round(pos.coords.accuracy || 15),
        speed: pos.coords.speed,
        time: pos.timestamp || Date.now(),
        source: 'web_browser'
      });
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve(toResult(pos)),
        (err) => {
          // If high-accuracy GPS times out or is unavailable indoors, fall back to network/cell location
          if (err && (err.code === 2 || err.code === 3)) {
            navigator.geolocation.getCurrentPosition(
              (fallbackPos) => resolve(toResult(fallbackPos)),
              (fallbackErr) => reject(new Error(describeGeolocationError(fallbackErr?.code, fallbackErr?.message))),
              { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
            );
          } else {
            reject(new Error(describeGeolocationError(err?.code, err?.message)));
          }
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
      );
    });
  },

  /**
   * Starts continuous GPS tracking.
   * Inside Capacitor Android APK, uses native Foreground Service Notification so tracking
   * continues reliably even when screen is locked or app is minimized.
   */
  async startContinuousTracking(
    onUpdate: (pos: GpsPositionUpdate) => void,
    onError?: (errMsg: string, isFatalPermissionError?: boolean) => void
  ): Promise<() => Promise<void>> {
    if (Capacitor.isNativePlatform()) {
      const watcherId = await BackgroundGeolocation.addWatcher(
        {
          backgroundTitle: 'Maa Ashapura Sales GPS Active',
          backgroundMessage: 'Sharing live field location with Maa Ashapura CRM (Tap to open).',
          requestPermissions: true,
          stale: false,
          distanceFilter: 20
        },
        (location?: Location, error?: { message?: string; code?: string }) => {
          if (error) {
            if (error.code === 'NOT_AUTHORIZED') {
              onError?.('Background location permission required. Opening Android App Settings...', true);
              BackgroundGeolocation.openSettings().catch(() => {});
            } else {
              onError?.(error.message || 'Background GPS error', false);
            }
            return;
          }
          if (location) {
            onUpdate({
              latitude: Number(location.latitude.toFixed(6)),
              longitude: Number(location.longitude.toFixed(6)),
              accuracyMeters: Math.round(location.accuracy || 10),
              speed: location.speed,
              time: location.time || Date.now(),
              source: 'android_apk_background'
            });
          }
        }
      );

      return async () => {
        await BackgroundGeolocation.removeWatcher({ id: watcherId });
      };
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      throw new Error('Geolocation not supported in this browser.');
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        onUpdate({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracyMeters: Math.round(pos.coords.accuracy || 15),
          speed: pos.coords.speed,
          time: pos.timestamp || Date.now(),
          source: 'web_browser'
        });
      },
      (err) => {
        onError?.(describeGeolocationError(err.code, err.message), err.code === 1);
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 }
    );

    return async () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }
};
