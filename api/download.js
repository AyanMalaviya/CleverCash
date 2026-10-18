// website/api/download.js
// Universal Vercel Serverless Function for APK Downloads & Standby Page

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
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

    const rawUrl = (versionData.directApkUrl || versionData.downloadUrl || '').trim();
    const isCircular = rawUrl.includes('/download') && (rawUrl.includes('clevercash.online') || rawUrl.includes('clevercash.vercel.app') || rawUrl.startsWith('/'));
    const isPrivateGitHub = rawUrl.includes('github.com/AyanMalaviya/CleverCash');

    // If a valid external URL is configured, perform standard HTTP 302 redirect
    if (rawUrl && !isCircular && !isPrivateGitHub && (rawUrl.startsWith('http://') || rawUrl.startsWith('https://'))) {
      if (typeof res.redirect === 'function') {
        return res.redirect(302, rawUrl);
      }
      res.writeHead(302, {
        'Location': rawUrl,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache, no-store, must-revalidate'
      });
      return res.end();
    }

    // Graceful standalone download standby page
    const version = versionData.latestVersion || '1.0.2';
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Download CleverCash v${version}</title>
  <link rel="icon" type="image/png" href="/assets/favicon.png">
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-[#07080d] text-white flex items-center justify-center min-h-screen p-4 font-sans antialiased">
  <div class="max-w-md w-full bg-[#12141e] border border-white/10 rounded-3xl p-8 text-center shadow-2xl">
    <div class="w-16 h-16 bg-indigo-600/20 border border-indigo-500/30 rounded-2xl flex items-center justify-center mx-auto mb-5 text-2xl font-bold text-indigo-400">
      ⚡
    </div>
    <div class="inline-block px-3 py-1 bg-indigo-500/10 border border-indigo-500/20 rounded-full text-xs font-semibold text-indigo-400 mb-3">
      v${version} Android Release
    </div>
    <h1 class="text-2xl font-extrabold text-white mb-3">CleverCash APK</h1>
    <p class="text-sm text-gray-400 leading-relaxed mb-6">
      Download the latest release directly from GitHub or launch the instant PWA without installation.
    </p>

    <div class="space-y-3">
      <a href="https://github.com/AyanMalaviya/clevercash.prod/releases/latest" class="block w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-semibold text-sm transition shadow-lg shadow-indigo-600/30">
        Download Latest APK on GitHub
      </a>
      <a href="/split" class="block w-full py-3 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 font-semibold text-sm transition">
        Launch CleverSplit™ Web App (iOS & Web)
      </a>
      <a href="/" class="block text-xs text-gray-500 hover:text-gray-400 pt-3 transition">
        ← Back to CleverCash Homepage
      </a>
    </div>
  </div>
</body>
</html>`;

    if (typeof res.status === 'function' && typeof res.send === 'function') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(html);
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': Buffer.byteLength(html)
    });
    return res.end(html);
  } catch (err) {
    // Ultimate fallback if anything unexpected fails: redirect to latest GitHub release
    try {
      res.writeHead(302, { 'Location': 'https://github.com/AyanMalaviya/clevercash.prod/releases/latest' });
      return res.end();
    } catch (e) {
      return res.end();
    }
  }
};
