import { UPDATE_CONFIG } from '../config/updateConfig';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const appPackage = require('../../package.json') as { version: string };

export interface AppUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  latestTag: string;
  apkUrl?: string;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
}

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
}

interface GitHubRelease {
  tag_name: string;
  name: string;
  body: string;
  published_at: string;
  prerelease: boolean;
  assets: GitHubReleaseAsset[];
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
  return normalizeVersion(appPackage.version || '0.0.0');
};

const pickApkAsset = (assets: GitHubReleaseAsset[]): GitHubReleaseAsset | undefined => {
  return assets.find(a => a.name.toLowerCase().endsWith('.apk'));
};

class AppUpdateService {
  static async checkForUpdate(): Promise<AppUpdateInfo> {
    const currentVersion = getCurrentVersion();
    const url = `https://api.github.com/repos/${UPDATE_CONFIG.owner}/${UPDATE_CONFIG.repo}/releases/latest`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch release info (${response.status})`);
    }

    const release: GitHubRelease = await response.json();

    if (!UPDATE_CONFIG.allowPrerelease && release.prerelease) {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        latestTag: release.tag_name,
      };
    }

    const latestVersion = normalizeVersion(release.tag_name || release.name || '0.0.0');
    const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
    const apkAsset = pickApkAsset(release.assets || []);

    return {
      hasUpdate,
      currentVersion,
      latestVersion,
      latestTag: release.tag_name,
      apkUrl: apkAsset?.browser_download_url,
      releaseName: release.name,
      releaseNotes: release.body,
      publishedAt: release.published_at,
    };
  }
}

export default AppUpdateService;
