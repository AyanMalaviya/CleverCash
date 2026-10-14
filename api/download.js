const versionData = require('../version.json');

module.exports = (req, res) => {
  const targetUrl = versionData.downloadUrl || 'https://github.com/AyanMalaviya/CleverCash/releases/latest';
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  return res.redirect(302, targetUrl);
};

