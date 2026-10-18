const versionData = require('../version.json');

module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

  const rawUrl = (versionData.directApkUrl || versionData.downloadUrl || '').trim();
  const isCircular = rawUrl.includes('/download') && (rawUrl.includes('clevercash.online') || rawUrl.includes('clevercash.vercel.app') || rawUrl.startsWith('/'));
  const isPrivateGitHub = rawUrl.includes('github.com/AyanMalaviya/CleverCash');

  // If a valid external URL (not circular and not private github release) is configured:
  if (rawUrl && !isCircular && !isPrivateGitHub && (rawUrl.startsWith('http://') || rawUrl.startsWith('https://'))) {
    return res.redirect(302, rawUrl);
  }

  // Graceful standalone download standby page
  const version = versionData.latestVersion || '1.0.2';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(`
<!DOCTYPE html>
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
      The standalone Android APK for v${version} is currently being synchronized. Set your direct download link in <code class="bg-black/40 px-1.5 py-0.5 rounded text-indigo-300">version.json</code> or get in touch for early builds.
    </p>

    <div class="space-y-3">
      <a href="/split" class="block w-full py-3.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition shadow-lg shadow-indigo-600/30">
        Open CleverSplit™ PWA (iOS & Web)
      </a>
      <a href="mailto:ayanmalaviya111@gmail.com?subject=CleverCash%20APK%20Request%20v${version}" class="block w-full py-3 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 font-semibold text-sm transition">
        Request APK via Email
      </a>
      <a href="/" class="block text-xs text-gray-500 hover:text-gray-400 pt-3 transition">
        ← Back to CleverCash Homepage
      </a>
    </div>
  </div>
</body>
</html>
  `);
};
