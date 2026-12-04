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
        timeout: 12000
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
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            latitude: Number(pos.coords.latitude.toFixed(6)),
            longitude: Number(pos.coords.longitude.toFixed(6)),
            accuracyMeters: Math.round(pos.coords.accuracy || 15),
            speed: pos.coords.speed,
            time: pos.timestamp || Date.now(),
            source: 'web_browser'
          });
        },
        (err) => reject(new Error(err.message || 'Location permission denied.')),
        { enableHighAccuracy: true, timeout: 10000 }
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
    onError?: (errMsg: string) => void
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
              onError?.('Background location permission required. Opening Android App Settings...');
              BackgroundGeolocation.openSettings().catch(() => {});
            } else {
              onError?.(error.message || 'Background GPS error');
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
        onError?.(err.message || 'Browser GPS permission denied.');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );

    return async () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }
};
