const fs = require('fs');
const path = require('path');
const { uploadsDir } = require('../utils/uploadStorage');

const BUNDLED_APK_PATH = path.join(__dirname, '..', 'public', 'downloads', 'rps-latest.apk');
const PERSISTENT_APK_PATH = path.join(uploadsDir, 'downloads', 'rps-latest.apk');

function resolveApkPath() {
  const candidates = [
    process.env.ANDROID_APK_PATH ? path.resolve(process.env.ANDROID_APK_PATH) : null,
    PERSISTENT_APK_PATH,
    BUNDLED_APK_PATH,
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

exports.getVersion = (_req, res) => {
  res.json({
    platform: 'android',
    versionCode: Number(process.env.ANDROID_APP_VERSION_CODE || 3),
    versionName: process.env.ANDROID_APP_VERSION_NAME || '2.0.1',
    minSupportedVersionCode: Number(process.env.ANDROID_MIN_SUPPORTED_VERSION_CODE || 2),
    downloadUrl: process.env.ANDROID_APK_URL || '/api/app/download',
    apiDownloadUrl: '/api/app/download',
    apkAvailable: Boolean(resolveApkPath()),
    releaseNotes:
      process.env.ANDROID_RELEASE_NOTES ||
      'RPS v2: redesigned game HUD, Plinko & Dragon Tower, infinite visual puzzles, tactile Member Stock pack rips, and instant Market.',
  });
};

exports.downloadApk = (_req, res) => {
  const apkPath = resolveApkPath();
  if (!apkPath) {
    return res.status(404).json({ message: 'Android APK has not been published yet.' });
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="rps-latest.apk"');
  return res.sendFile(apkPath);
};
