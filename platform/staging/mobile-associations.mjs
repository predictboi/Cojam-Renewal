// This service only serves QA. Bind both manifests to the QA origin and app
// ID in code so a staging certificate cannot be enabled on a different site.
const host = 'cojam-daily-qa-6h.onrender.com';
const app = 'app.cojam.daily.qa';
const apple = '/.well-known/apple-app-site-association';
const android = '/.well-known/assetlinks.json';

export function mobileAssociations({QA_IOS_TEAM_ID, QA_ANDROID_SHA256_CERT_FINGERPRINTS}) {
  const files = new Map();
  if (/^[A-Z0-9]{10}$/.test(QA_IOS_TEAM_ID ?? '')) {
    files.set(apple, JSON.stringify({webcredentials:{apps:[QA_IOS_TEAM_ID + '.' + app]}}));
  }
  // A signing key rotation can require both fingerprints. Reject the whole
  // list on malformed input instead of silently dropping a signer.
  const fingerprints = (QA_ANDROID_SHA256_CERT_FINGERPRINTS ?? '').split(',').map(s=>s.trim().toUpperCase());
  if (fingerprints.every(s=>/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(s))) {
    files.set(android, JSON.stringify([{
      relation:['delegate_permission/common.get_login_creds'],
      target:{namespace:'android_app',package_name:app,sha256_cert_fingerprints:[...new Set(fingerprints)]},
    }]));
  }

  const allowed = req=>[host,host + ':443'].includes(req.headers.host?.toLowerCase());
  const exceptions = Array.from(files.keys(),path=>'Allow: ' + path + '$\n').join('');
  return {
    robots:req=>'User-agent: *\n' + (allowed(req) ? exceptions : '') + 'Disallow: /\n',
    serve(req,reply) {
      const body = allowed(req) && files.get(req.url);
      if (!body) return reply(404);
      if (req.method !== 'GET') return reply(405);
      return reply(200,body,'application/json');
    },
  };
}
