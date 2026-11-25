import { Linking, NativeModules } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { UPDATE_CONFIG } from '../config/updateConfig';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const appPackage = require('../../package.json') as { version: string };

export interface AppUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  latestVersionCode?: number;
  apkUrl?: string;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  isMandatory?: boolean;
  fileSizeMb?: number;
  source: 'odoo' | 'github' | 'none';
}

const normalizeVersion = (raw: string): string => {
  if (!raw) return '0.0.0';
  return raw.trim().replace(/^v/i, '');
};

const compareVersions = (a: string, b: string): number => {
  const pa = normalizeVersion(a).split('.').map(x => parseInt(x, 10) || 0);
  const pb = normalizeVersion(b).split('.').map(x => parseInt(x, 10) || 0);
  const max = Math.max(pa.length, pb.length);

  for (let i = 0; i < max; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }

  return 0;
};

const getCurrentVersion = (): string => {
  return normalizeVersion(appPackage.version || '7.7.0');
};

const CURRENT_VERSION_CODE = 10;

class AppUpdateService {
  /**
   * Check for updates from the connected Odoo Server (pos_mobile_app_updater addon)
   * Falls back to GitHub Releases if Odoo addon is not installed or returns no release.
   */
  static async checkForUpdate(): Promise<AppUpdateInfo> {
    const currentVersion = getCurrentVersion();

    // 1. Primary Check: Direct Odoo call_kw/pos.app.version/search_read (Works 100% reliably without requiring server restart)
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');

      if (serverAddress) {
        const cleanServer = serverAddress.replace(/\/+$/, '');

        try {
          const rpcPayload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.app.version',
              method: 'search_read',
              args: [[['is_active', '=', true]]],
              kwargs: {
                fields: [
                  'id',
                  'name',
                  'version_name',
                  'version_code',
                  'apk_filename',
                  'apk_file_size',
                  'release_notes',
                  'is_mandatory',
                  'published_date',
                ],
                limit: 1,
                order: 'version_code desc, id desc',
              },
            },
            id: Date.now(),
          };

          const rpcRes = await fetch(`${cleanServer}/web/dataset/call_kw/pos.app.version/search_read`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: sessionId ? `session_id=${sessionId}` : '',
            },
            body: JSON.stringify(rpcPayload),
          });

          if (rpcRes.ok) {
            const json = await rpcRes.json();
            if (json.result && json.result.length > 0) {
              const latest = json.result[0];
              const latestVer = normalizeVersion(latest.version_name || '0.0.0');
              const latestCode = parseInt(latest.version_code, 10) || 0;
              const hasUpdate = latestCode > CURRENT_VERSION_CODE || compareVersions(latestVer, currentVersion) > 0;

              const filename = latest.apk_filename || `Richi_POS_v${latestVer}.apk`;
              // Native Odoo /web/content endpoint that streams binary directly!
              const apkDownloadUrl = `${cleanServer}/web/content?model=pos.app.version&id=${latest.id}&field=apk_file&filename=${encodeURIComponent(filename)}&download=true`;

              console.log('📦 AppUpdateService - Odoo release data (RPC):', {
                version: latestVer,
                code: latestCode,
                hasUpdate,
                apkDownloadUrl,
              });

              return {
                hasUpdate,
                currentVersion,
                latestVersion: latestVer,
                latestVersionCode: latestCode,
                apkUrl: apkDownloadUrl,
                releaseName: latest.name || `Version ${latestVer}`,
                releaseNotes: typeof latest.release_notes === 'string' ? latest.release_notes : '',
                publishedAt: latest.published_date,
                isMandatory: Boolean(latest.is_mandatory),
                fileSizeMb: latest.apk_file_size,
                source: 'odoo',
              };
            }
          }
        } catch (rpcErr) {
          console.log('ℹ️ AppUpdateService - Odoo RPC check failed, trying fallback:', rpcErr);
        }

        // Secondary attempt: /pos_app/check_update custom endpoint
        const db = await AsyncStorage.getItem('lastDatabase');
        const dbQuery = db ? `?db=${encodeURIComponent(db)}` : '';
        const odooUrl = `${cleanServer}/pos_app/check_update${dbQuery}`;

        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 4000);
          const response = await fetch(odooUrl, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: controller.signal,
          });
          clearTimeout(timeoutId);

          if (response.ok) {
            const data = await response.json();
            if (data.status === 'success' && data.has_update) {
              const latestVer = normalizeVersion(data.version_name || '0.0.0');
              const latestCode = parseInt(data.version_code, 10) || 0;
              const hasUpdate = latestCode > CURRENT_VERSION_CODE || compareVersions(latestVer, currentVersion) > 0;

              let apkDownloadUrl = data.apk_url || '';
              if (apkDownloadUrl.startsWith('/')) {
                apkDownloadUrl = `${cleanServer}${apkDownloadUrl}`;
              }

              return {
                hasUpdate,
                currentVersion,
                latestVersion: latestVer,
                latestVersionCode: latestCode,
                apkUrl: apkDownloadUrl,
                releaseName: data.name || `Version ${latestVer}`,
                releaseNotes: data.release_notes || '',
                publishedAt: data.published_date,
                isMandatory: Boolean(data.is_mandatory),
                fileSizeMb: data.file_size_mb,
                source: 'odoo',
              };
            }
          }
        } catch (fetchErr) {
          console.log('ℹ️ AppUpdateService - Custom endpoint unavailable');
        }
      }
    } catch (e) {
      console.warn('⚠️ AppUpdateService - Error during Odoo update check:', e);
    }

    // 2. Fallback attempt: GitHub Releases
    try {
      const url = `https://api.github.com/repos/${UPDATE_CONFIG.owner}/${UPDATE_CONFIG.repo}/releases/latest`;
      const response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/vnd.github+json' },
      });

      if (response.ok) {
        const release = await response.json();
        if (!UPDATE_CONFIG.allowPrerelease && release.prerelease) {
          return {
            hasUpdate: false,
            currentVersion,
            latestVersion: currentVersion,
            source: 'none',
          };
        }

        const latestVersion = normalizeVersion(release.tag_name || release.name || '0.0.0');
        const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
        const apkAsset = release.assets?.find((a: any) => a.name?.toLowerCase().endsWith('.apk'));

        return {
          hasUpdate,
          currentVersion,
          latestVersion,
          apkUrl: apkAsset?.browser_download_url,
          releaseName: release.name,
          releaseNotes: release.body,
          publishedAt: release.published_at,
          isMandatory: false,
          source: 'github',
        };
      }
    } catch (gitErr) {
      console.warn('⚠️ AppUpdateService - GitHub check failed:', gitErr);
    }

    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      source: 'none',
    };
  }

  /**
   * Downloads the APK file locally with progress tracking and immediately triggers the Android Package Installer.
   */
  static async downloadAndInstall(
    apkUrl: string,
    onProgress?: (percent: number, writtenMb: string, totalMb: string) => void,
  ): Promise<{ success: boolean; filePath?: string; error?: string }> {
    try {
      if (!apkUrl) {
        return { success: false, error: 'Empty APK URL' };
      }

      console.log('📥 AppUpdateService - Starting APK download from:', apkUrl);

      const filename = 'Richi_POS_Update.apk';
      const destPath = `${RNFS.CachesDirectoryPath}/${filename}`;

      // Clean old temp file if present
      try {
        const exists = await RNFS.exists(destPath);
        if (exists) {
          await RNFS.unlink(destPath);
        }
      } catch (cleanErr) {
        // ignore
      }

      const sessionId = await AsyncStorage.getItem('session_id');

      const downloadResult = await RNFS.downloadFile({
        fromUrl: apkUrl,
        toFile: destPath,
        headers: sessionId
          ? {
              Cookie: `session_id=${sessionId}`,
              Accept: '*/*',
            }
          : { Accept: '*/*' },
        progressDivider: 2,
        progress: (res) => {
          if (onProgress) {
            const writtenMb = (res.bytesWritten / (1024 * 1024)).toFixed(1);
            if (res.contentLength > 0) {
              const percent = Math.min(100, Math.round((res.bytesWritten / res.contentLength) * 100));
              const totalMb = (res.contentLength / (1024 * 1024)).toFixed(1);
              onProgress(percent, writtenMb, totalMb);
            } else {
              onProgress(50, writtenMb, `${writtenMb}+`);
            }
          }
        },
      }).promise;

      if (downloadResult.statusCode === 200) {
        console.log('✅ AppUpdateService - APK downloaded successfully to:', destPath);

        // Also copy to Download directory for user accessibility
        try {
          const publicDownloadPath = `${RNFS.DownloadDirectoryPath}/${filename}`;
          await RNFS.copyFile(destPath, publicDownloadPath);
          console.log('📁 Copied update APK to public Downloads folder:', publicDownloadPath);
        } catch (copyErr) {
          console.log('ℹ️ Public download folder copy skipped:', copyErr);
        }

        // Trigger Android package installer via RNShare file provider
        await AppUpdateService.installLocalApk(destPath);
        return { success: true, filePath: destPath };
      } else {
        throw new Error(`Server returned HTTP status ${downloadResult.statusCode}`);
      }
    } catch (error: any) {
      console.warn('⚠️ AppUpdateService - In-app download failed:', error);
      // DO NOT automatically open browser on failure; let the modal show status and give user the choice
      return { success: false, error: error?.message || 'Download failed' };
    }
  }

  /**
   * Triggers the Android Package Installer for an already downloaded APK file.
   */
  static async installLocalApk(filePath: string): Promise<boolean> {
    try {
      console.log('🚀 AppUpdateService - Launching installer for:', filePath);
      const { ApkInstaller } = NativeModules;
      if (ApkInstaller?.installApk) {
        await ApkInstaller.installApk(filePath);
        return true;
      }
      await Share.open({
        url: `file://${filePath}`,
        type: 'application/vnd.android.package-archive',
        showAppsToView: true,
      });
      return true;
    } catch (error) {
      console.log('ℹ️ Installer dismissed or launched:', error);
      return false;
    }
  }

  /**
   * Opens the download URL in the device browser as fallback.
   */
  static async openDownloadUrl(apkUrl: string): Promise<boolean> {
    try {
      if (!apkUrl) return false;
      await Linking.openURL(apkUrl);
      return true;
    } catch (error) {
      console.error('❌ AppUpdateService - Failed to open APK download URL:', error);
      return false;
    }
  }
}

export default AppUpdateService;
