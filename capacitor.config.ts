import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.wixfox.maaashapuralpg',
  appName: 'Maa Ashapura Sales',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  android: {
    useLegacyBridge: true
  },
  plugins: {
    CapacitorHttp: {
      enabled: true
    }
  }
};

export default config;
