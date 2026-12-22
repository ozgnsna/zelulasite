const fs = require("node:fs");
const assert = require("node:assert/strict");
const ts = require("typescript");
const vm = require("node:vm");

const calls = [];
const saved = new Map();
const env = { NEXT_PUBLIC_GOOGLE_ADS_ID: "AW-123", NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL: "abc" };
let marketing = false;
let admin = false;
const mocks = {
  trackMetaPurchase() {},
  configureGoogleTags() {},
  bindAdminAnalyticsExclusionListener() {},
  isAnalyticsExcludedPath: () => false,
  shouldExcludeStorefrontAnalytics: async () => admin,
  getCookieConsent: () => ({ marketing, analytics: false }),
};
const browser = { location: { pathname: "/odeme/basarili" }, gtag: (...args) => calls.push(args) };
function load() {
  const api = {};
  const js = ts.transpileModule(fs.readFileSync("src/lib/analytics.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(js, {
    exports: api, require: () => mocks, window: browser, process: { env },
    sessionStorage: { getItem: k => saved.get(k), setItem: (k,v) => saved.set(k,v) },
  });
  return api;
}
async function test() {
  const api = load();
  const order = { transaction_id: "test-1", value: 590, items: [] };
  const tick = () => new Promise(resolve => setImmediate(resolve));
  api.trackPurchase(order);
  await tick();
  assert.deepEqual(calls.map(c => c[1]), ["purchase"]);
  marketing = true;
  await Promise.all([api.retryAdsPurchase(order), api.retryAdsPurchase(order)]);
  load().trackPurchase(order);
  await tick();
  assert.deepEqual(calls.map(c => c[1]), ["purchase", "conversion"]);
  assert.deepEqual({...calls[1][2]}, { send_to: "AW-123/abc", transaction_id: "test-1", value: 590, currency: "TRY" });
  const second = {...order, transaction_id:"test-2"};
  admin = true;
  api.trackPurchase(second);
  await api.retryAdsPurchase(second);
  assert.equal(calls.length, 2);
  admin = false;
  env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL = "AW-456/wrong";
  await api.retryAdsPurchase(second);
  assert.equal(calls.length, 2);
  env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL = "AW-123/abc";
  api.trackPurchase(second);
  await tick();
  assert.deepEqual(calls.slice(2).map(c => c[1]), ["conversion", "purchase"]);
  console.log("Purchase signal checks passed");
}
test().catch(error => { console.error(error); process.exitCode = 1; });

function testPendingRefresh() {
  const timers = new Map();
  let refreshes = 0;
  let cleanup;
  const component = {};
  const hooks = {
    useRouter: () => ({ refresh: () => refreshes++ }),
    useEffect: setup => { cleanup = setup(); },
  };
  const js = ts.transpileModule(fs.readFileSync("src/components/analytics/PurchaseTracker.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(js, {
    exports: component, require: () => hooks,
    window: {
      setTimeout(fn, ms) { timers.set(ms, fn); return ms; },
      clearTimeout(ms) { timers.delete(ms); },
    },
  });
  component.PendingPaytrRefresh();
  assert.deepEqual([...timers.keys()], [2000, 5000, 10000, 20000, 40000]);
  timers.get(2000)();
  assert.equal(refreshes, 1);
  cleanup();
  assert.equal(timers.size, 0);
  console.log("Pending refresh checks passed");
}
testPendingRefresh();
