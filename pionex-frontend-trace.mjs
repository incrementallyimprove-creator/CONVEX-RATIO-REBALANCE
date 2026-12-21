const DETAIL_PAGE = "https://www.pionex.com/en/orders/bot/running/all?orderId=8cb99e89-c7bd-4bf5-ab09-11e3604d13ce&orderType=futures_combo";
const SHARE_PAGE = "https://share.pionex.com/s/23kfstHl?l=en";
const MAX_ASSETS = 24;
const MAX_MATCHES = 48;
const TERMS = [
  "futuresComboCheck", "futuresComboClose", "futuresComboTransfer",
  "futures_combo/", "exchangeFuturesComboOrder", "tradingBotApiHost",
  "bu_order_id", "buOrderId", "orderId", "orderType", "futuresCombo", "futures_combo", "kolFHost", "kolTApi", "getRunTimeHost", "getOrderDetail", "queryOrderDetail", "getBotOrderDetail", "getBotDetail", "getOrderInfo", "fetchOrderDetail", "queryBotOrder", "getBotOrder", "tradingBotApiHost",
];

function unique(values) {
  return [...new Set(values)];
}

function scriptUrls(html, baseUrl) {
  const values = [];
  const patterns = [
    /<script\b[^>]*?src=["']([^"']+)["']/gi,
    /<link\b[^>]*?href=["']([^"']+\.m?js(?:\?[^"']*)?)["']/gi,
  ];
  for (const pattern of patterns) {
    for (const match of html.matchAll(pattern)) {
      try {
        const url = new URL(match[1], baseUrl);
        if (url.protocol === "https:" && /\.m?js(?:$|\?)/i.test(url.href)) values.push(url.href);
      } catch {}
    }
  }
  return unique(values).slice(0, MAX_ASSETS);
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.origin + url.pathname;
  } catch {
    return "<invalid-url>";
  }
}

function sanitizeSnippet(value, maxLength = 360) {
  return value
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi, "[uuid]")
    .replace(/([?&](?:orderId|buOrderId|userId|uid|token|signature|sign|key)=)[^&"'\s]+/gi, "$1[redacted]")
    .replace(/[A-Za-z0-9_-]{48,}/g, "[long-value]")
    .replace(/\s+/g, " ")
    .slice(0, maxLength);
}

function bundleInsights(source) {
  const hostContexts = {};
  for (const term of ["kolFHost", "kolTApi", "tradingBotApiHost", "getRunTimeHost"]) {
    const contexts = [];
    let position = -1;
    while ((position = source.indexOf(term, position + 1)) >= 0 && contexts.length < 12) {
      contexts.push(sanitizeSnippet(source.slice(Math.max(0, position - 260), Math.min(source.length, position + term.length + 420))));
    }
    if (contexts.length) hostContexts[term] = contexts;
  }
  const hostCandidates = [];
  const hostPattern = /(?:kolFHost|kolTApi|tradingBotApiHost)\s*[:=]\s*["']([^"']+)["']/g;
  for (const match of source.matchAll(hostPattern)) hostCandidates.push({ host: match[1] });
  const routes = unique([...source.matchAll(/["'](\/futures_combo\/[^"']{0,180})["']/g)].map((match) => sanitizeSnippet(match[1]))).slice(0, 40);
  const methods = unique([...source.matchAll(/\\bfuturesCombo[A-Z][A-Za-z0-9_]*/g)].map((match) => match[0])).slice(0, 60);
  const providerTerms = [
    "getTradeDependencyInstance", "setTradeDependency", "getRunTimeHost", "getRunTimeHost:()=>({", "getAccessToken:e=>", "tradingBotApiHost",
    "HOST_CONFIG", "hostConfig", "runtimeHost", "api.pionex.com",
    "trading_bot_api", "tradingBotApi", "getApiHost", "getTradeHost",
    "AccessToken", "AuthType.Access", "Authorization"
  ];
  const providerContexts = [];
  for (const term of providerTerms) {
    let position = -1;
    let count = 0;
    while ((position = source.indexOf(term, position + 1)) >= 0 && count < 4 && providerContexts.length < 48) {
      const context = source.slice(Math.max(0, position - 1800), Math.min(source.length, position + term.length + 2400));
      providerContexts.push({ term, context: sanitizeSnippet(context, 3900) });
      count++;
    }
  }
  const detailApiContexts = [];
  const detailTerms = ["futures_combo", "futuresCombo", "exchangeFuturesComboOrder", "getOrderDetail", "queryOrderDetail", "getBotOrderDetail", "getBotDetail", "getOrderInfo", "fetchOrderDetail", "queryBotOrder", "getBotOrder", "getOrderList", "getOrder"];
  for (const term of detailTerms) {
    let position = -1;
    let count = 0;
    while ((position = source.indexOf(term, position + 1)) >= 0 && count < 6 && detailApiContexts.length < 54) {
      const context = source.slice(Math.max(0, position - 900), Math.min(source.length, position + term.length + 1300));
      detailApiContexts.push({ term, context: sanitizeSnippet(context, 1900) });
      count++;
    }
  }
  return { futuresComboRouteLiterals: routes, futuresComboMethodNames: methods, hostContexts, hostCandidates, providerContexts, detailApiContexts };
}

function findMatches(text, source) {
  const matches = [];
  const lower = text.toLowerCase();
  for (const term of TERMS) {
    let at = 0;
    let perTerm = 0;
    while ((at = lower.indexOf(term.toLowerCase(), at)) >= 0 && perTerm < 3) {
      matches.push({
        source,
        term,
        context: sanitizeSnippet(text.slice(Math.max(0, at - 320), Math.min(text.length, at + term.length + 420))),
      });
      at += term.length;
      perTerm++;
      if (matches.length >= MAX_MATCHES) return matches;
    }
  }
  return matches;
}

export async function tracePionexFrontend({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== "function") throw new Error("A Fetch-compatible implementation is required");
  const pages = [];
  const assets = [];
  const matches = [];
  const bundleFindings = [];
  const sourceMapFindings = [];
  const pageUrls = [DETAIL_PAGE, SHARE_PAGE];

  for (const pageUrl of pageUrls) {
    try {
      const response = await fetchImpl(pageUrl, {
        method: "GET",
        headers: { Accept: "text/html" },
        signal: AbortSignal.timeout(12_000),
      });
      const html = await response.text();
      pages.push({
        page: pageUrl.includes("share.pionex.com") ? "public-share" : "frontend-detail",
        status: response.status,
        htmlBytes: Buffer.byteLength(html),
        scriptCount: scriptUrls(html, pageUrl).length,
      });
      matches.push(...findMatches(html, pageUrl.includes("share.pionex.com") ? "public-share-html" : "detail-html"));
      for (const assetUrl of scriptUrls(html, pageUrl)) {
        if (assets.length >= MAX_ASSETS) break;
        try {
          const assetResponse = await fetchImpl(assetUrl, {
            method: "GET",
            headers: { Accept: "application/javascript,text/javascript,*/*" },
            signal: AbortSignal.timeout(12_000),
          });
          const source = await assetResponse.text();
          assets.push({ url: safeUrl(assetUrl), status: assetResponse.status, bytes: Buffer.byteLength(source) });
          if (assetResponse.ok) {
            matches.push(...findMatches(source, safeUrl(assetUrl)));
            bundleFindings.push({ asset: safeUrl(assetUrl), ...bundleInsights(source) });

            // Public source maps can retain original module boundaries and source
            // text omitted from minified bundles. Inspect only explicit sourceMappingURL
            // references; never guess map paths or retry blocked page/share endpoints.
            const mapReference = source.match(/(?:\/\/[#@] sourceMappingURL=)([^\\s*]+)/);
            if (mapReference && assets.length < MAX_ASSETS) {
              try {
                const mapUrl = new URL(mapReference[1], assetUrl);
                if (mapUrl.protocol === "https:" && mapUrl.origin === new URL(assetUrl).origin) {
                  const mapResponse = await fetchImpl(mapUrl.href, {
                    method: "GET",
                    headers: { Accept: "application/json,*/*" },
                    signal: AbortSignal.timeout(12_000),
                  });
                  const mapText = await mapResponse.text();
                  assets.push({ url: safeUrl(mapUrl.href), status: mapResponse.status, bytes: Buffer.byteLength(mapText), kind: "source-map" });
                  if (mapResponse.ok) {
                    const map = JSON.parse(mapText);
                    const sourcesContent = Array.isArray(map.sourcesContent) ? map.sourcesContent : [];
                    const sourceNames = Array.isArray(map.sources) ? map.sources : [];
                    const findings = [];
                    for (let sourceIndex = 0; sourceIndex < sourcesContent.length; sourceIndex++) {
                      const sourceText = sourcesContent[sourceIndex];
                      if (typeof sourceText !== "string") continue;
                      const insight = bundleInsights(sourceText);
                      if (insight.providerContexts.length || insight.detailApiContexts.length || insight.futuresComboRouteLiterals.length) {
                        findings.push({ source: sanitizeSnippet(String(sourceNames[sourceIndex] || "source"), 180), ...insight });
                      }
                      matches.push(...findMatches(sourceText, safeUrl(mapUrl.href)));
                    }
                    sourceMapFindings.push({ map: safeUrl(mapUrl.href), sourcesInspected: sourcesContent.length, sourceFindings: findings.slice(0, 24) });
                  }
                }
              } catch (error) {
                sourceMapFindings.push({ asset: safeUrl(assetUrl), error: error?.name === "TimeoutError" ? "TIMEOUT" : "SOURCE_MAP_UNAVAILABLE_OR_INVALID" });
              }
            }
          }
        } catch (error) {
          assets.push({
            url: safeUrl(assetUrl),
            status: null,
            error: error?.name === "TimeoutError" ? "TIMEOUT" : "FETCH_FAILED",
          });
        }
      }
    } catch (error) {
      pages.push({
        page: pageUrl.includes("share.pionex.com") ? "public-share" : "frontend-detail",
        status: null,
        error: error?.name === "TimeoutError" ? "TIMEOUT" : "FETCH_FAILED",
      });
    }
  }

  const hostCandidates = unique(bundleFindings.flatMap((item) => item.hostCandidates || []).map((item) => item.host));
  // The share-service endpoint returned a Cloudflare 403 from GitHub Actions.
  // Do not retry or attempt to evade that protection. Continue tracing static
  // frontend code and use the authenticated Pionex API client for verified API calls.
  const publicOrderProbe = {
    attempted: false,
    reason: "Disabled after HTTP 403 from share.pionex.com; no challenge bypass or retry attempted.",
  };

  return {
    method: "Unauthenticated public GET of detail/share HTML and referenced JavaScript assets",
    pages,
    assetsInspected: assets.length,
    assets,
    bundleFindings,
    sourceMapFindings,
    runtimeHostCandidates: hostCandidates,
    publicOrderProbe,
    matchedTerms: unique(matches.map((item) => item.term)),
    matches: matches.slice(0, MAX_MATCHES),
    limitations: "This inspects publicly served HTML and static bundles only; it cannot see authenticated in-app XHR responses or browser session state.",
  };
}
