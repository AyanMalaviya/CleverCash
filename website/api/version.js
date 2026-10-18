// website/api/version.js
// Safe version API endpoint for in-app updates and website

let versionData = {
  latestVersion: "1.0.2",
  downloadUrl: "https://clevercash.online/download",
  directApkUrl: "https://github.com/AyanMalaviya/clevercash.prod/releases/download/v1.0.2/CleverCash.v1.0.2.apk",
  releaseNotes: "• UI/UX Updates\n• Added multiple themes\n• More customizability\n• Settings overhaul\n• Bug fixes and performance improvements",
  publishedAt: "2026-10-18",
  minAppVersion: "1.0.0"
};

try {
  versionData = require('./version.json');
} catch (e1) {
  try {
    versionData = require('../version.json');
  } catch (e2) {}
}

module.exports = (req, res) => {
  try {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=300');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');

    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    if (typeof res.json === 'function') {
      return res.status(200).json(versionData);
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(versionData));
  } catch (err) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(versionData));
  }
};
