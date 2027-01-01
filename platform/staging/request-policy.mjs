// Public request shape only. The ledger still validates values, permissions and
// idempotency inside the transaction. Client data cannot add account fields.
const asset = ['asset','amount','requestId','revision'];
const reaction = ['id','thread','n'];
const fields = {
  participation:['lang'],performance:['lang'],weeklyCoach:['lang'],friendRoom:[],friendCreate:[],friendJoin:['code'],friendLeave:[],
  opsAnalytics:['scope'],opsAlerts:[],opsAck:['id'],opsMember:['ref','before'],opsAppeals:[],
  opsRestrict:['ref','revision','hours','note'],opsReview:['ref','revision','appealId','decision','note'],
  mySupport:[],submitAppeal:['revision','note'],
  opsIdentity:[],operations:[],opsSave:['revision','note','changes'],balance:[],forecast:[], pointHistory:['before','page','start'], history:[], daily:['slot','side'], join:['answers','thread'], feed:['thread'],
  pick:['id','thread','side','expectedReward'], notice:['id','thread','enabled'], comment:['id','thread','text'],
  like:reaction, unlike:reaction, delete:reaction, report:reaction,
  missions:[], missionVisit:['kind'], missionClaim:['key'],
  invite:[], inviteLookup:['code'], inviteRedeem:['code'],
  flash:['selected','multi'], flashRanks:['period'], flashStart:['picks','stake','requestId'], flashFlip:['id'],
  assets:[], earnMetrics:[], earnRate:[], earnClaim:asset, assetSend:[...asset,'recipient'],
  earnDeposit:[...asset,'rate','all'], earnRedeem:[...asset,'rate','all'],
  pushState:['subscription'], pushSave:['subscription','prefs'], pushRemove:['subscription'],
  pushLocale:['subscription','lang','zone'],
};
const common = ['action','roundId','token'];
export function allowedInput(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const {action,roundId} = value;
  if (typeof action !== 'string' || !Object.hasOwn(fields,action)) return false;
  if (roundId != null && (typeof roundId !== 'string' || roundId.length > 128)) return false;
  return Object.keys(value).every(k=>common.includes(k) || fields[action].includes(k));
}

// The PWA uses same-origin fetch without cookies. Older non-browser clients
// may omit browser metadata but must still use JSON, the app header and auth.
export function allowedRequest(headers, hosted = process.env.RENDER === 'true') {
  if (headers['x-cojam-extra'] !== '1' || headers['content-type'] !== 'application/json') return false;
  const site = headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return false;
  const {origin,host} = headers;
  if (origin === undefined) return true;
  if (!host) return false;
  return origin === 'https://' + host || (!hosted && origin === 'http://' + host);
}
