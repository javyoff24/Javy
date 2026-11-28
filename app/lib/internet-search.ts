export type WebImageResult = { title: string; imageUrl: string; sourceUrl: string; domain: string };

export type WebSearchResult = {
  title: string;
  url: string;
  snippet: string;
  domain: string;
  publishedAt?: string;
};

const cache = new Map<string, { expiresAt: number; results: WebSearchResult[] }>();
const CACHE_TTL = 5 * 60 * 1000;
const MAX_CACHE = 150;
const FETCH_TIMEOUT = 11000;

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function cleanText(value: string): string {
  return decodeHtml(value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " "))
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

function unwrapUrl(href: string): string | null {
  try {
    let candidate = decodeHtml(href.trim());
    if (candidate.startsWith("//")) candidate = "https:" + candidate;
    const parsed = new URL(candidate, "https://duckduckgo.com");
    if (/(^|\.)duckduckgo\.com$/i.test(parsed.hostname) && parsed.pathname.startsWith("/l/")) {
      const target = parsed.searchParams.get("uddg") || parsed.searchParams.get("rut");
      if (target) return unwrapUrl(target);
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (/(^|\.)(duckduckgo|bing)\.com$/i.test(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function domainOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./i, ""); } catch { return ""; }
}

function extractAnchorResults(html: string, limit: number): WebSearchResult[] {
  const output: WebSearchResult[] = [];
  const seen = new Set<string>();
  const anchors = html.matchAll(/<a\b([^>]*?)>([\s\S]*?)<\/a>/gi);
  for (const match of anchors) {
    const attrs = match[1];
    if (!/(?:result__a|b_algo|result-link|result__url)/i.test(attrs + " " + match[2])) continue;
    const href = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    const url = href ? unwrapUrl(href) : null;
    const title = cleanText(match[2]);
    if (!url || !title || title.length < 2 || seen.has(url)) continue;
    const domain = domainOf(url);
    const index = match.index ?? 0;
    const surrounding = html.slice(Math.max(0, index - 900), Math.min(html.length, index + match[0].length + 1800));
    const snippetMatch = surrounding.match(/<(?:p|div|span)\b[^>]*class=["'][^"']*(?:result__snippet|b_caption|snippet)[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div|span)>/i);
    output.push({ title, url, snippet: snippetMatch ? cleanText(snippetMatch[1]).slice(0, 500) : "", domain });
    seen.add(url);
    if (output.length >= limit) break;
  }
  return output;
}

function parseBingRss(xml: string, limit: number): WebSearchResult[] {
  const output: WebSearchResult[] = [];
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const item of items) {
    const title = cleanText(item.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "");
    const rawLink = cleanText(item.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "");
    const url = unwrapUrl(rawLink);
    if (!title || !url || output.some((entry) => entry.url === url)) continue;
    const snippet = cleanText(item.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || "");
    const rawDate = cleanText(item.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || "");
    const parsedDate = rawDate ? new Date(rawDate) : null;
    const publishedAt = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : undefined;
    output.push({ title, url, snippet: snippet.slice(0, 500), domain: domainOf(url), ...(publishedAt ? { publishedAt } : {}) });
    if (output.length >= limit) break;
  }
  return output;
}

function parseDuckDuckGo(html: string, limit: number): WebSearchResult[] {
  const blocks = html.match(/<div\b[^>]*class=["'][^"']*\bresult\b[^"']*["'][^>]*>[\s\S]*?(?=<div\b[^>]*class=["'][^"']*\bresult\b|$)/gi) || [];
  const output: WebSearchResult[] = [];
  for (const block of blocks) {
    const anchor = block.match(/<a\b([^>]*?)>([\s\S]*?)<\/a>/i);
    if (!anchor || !/result__a/i.test(anchor[1])) continue;
    const href = anchor[1].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    const url = href ? unwrapUrl(href) : null;
    const title = cleanText(anchor[2]);
    if (!url || !title || output.some((entry) => entry.url === url)) continue;
    const snippetMatch = block.match(/<(?:a|div|span)\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
    output.push({ title, url, snippet: snippetMatch ? cleanText(snippetMatch[1]).slice(0, 500) : "", domain: domainOf(url) });
    if (output.length >= limit) break;
  }
  return output.length ? output : extractAnchorResults(html, limit);
}

const SEARCH_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
  "Accept-Language": "uz,en-US;q=0.9,en;q=0.8,ru;q=0.7",
};

async function fetchText(url: string, accept: string): Promise<string> {
  const response = await fetch(url, {
    headers: { ...SEARCH_HEADERS, Accept: accept },
    cache: "no-store",
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT),
  });
  if (!response.ok) throw new Error("Search provider HTTP " + response.status);
  return response.text();
}

export function shouldSearchWeb(message: string): boolean {
  const text = message.toLocaleLowerCase("uz").trim();
  if (!text || /^(salom|assalomu alaykum|rahmat|katta rahmat|ok|okay|xo'p|tushunarli|ha|yo'q)[!. ]*$/i.test(text)) return false;

  const searchIntent = /internet(?:dan|da|ga)?|\bweb(?:dan|da)?\b|sayt(?:dan|da)?|google(?:da)?|qidir\w*|qid\w*|izla\w*|izlab\s+ber|topib\s+ber|tekshir\w*|aniqla\w*|surishtir\w*|manba\w*|havola\w*|link(?:lar)?|source(?:s)?|search|look\s*up|find\s+out|verify|fact[ -]?check|research|browse|check\s+online|поищи|найди|проверь|источник\w*|ссылк\w*|поиск/i;
  const currentInfo = /eng\s+so['’ʻ]?nggi|so['’ʻ]?nggi|oxirgi|yangilik\w*|xabar\w*|bugun|kecha|ertaga|hozir|ayni\s+payt|joriy|real[ -]?time|latest|breaking|today|yesterday|tomorrow|current|recent|this week|this month|right now|news|updates?|live|weather|forecast|ob[ -]?havo|valyuta|dollar|dollarning|usd|bitcoin|btc|kriptovalyuta|kripto|ethereum|kursi?|exchange rate|stock price|birja|aksiyalar|narxi|narxlar|inflatsiya|statistika|reyting|ranking|natija\w*|score|standings|сегодня|вчера|завтра|последн\w*|новост\w*|курс\w*|погод\w*|цена|стоимость|рейтинг/i;
  const factualTopic = /chiq\w*|qachon\s+chiq|chiqish\s+sanasi|rasman\s+chiq|release\s+date|released|top\s+\d+|best\s+\d+|eng\s+yaxshi|eng\s+zo['’ʻ]?r|tavsiya|recommend|review|taqqosla|solishtir|farqi|vs\.?\b|versus|ro['’ʻ]?yxat|kim\b|nima\b|qanday\b|qayer\w*|qachon\b|necha\b|qancha\b|haqida\b|ma['’ʻ]?lumot|tarix\w*|sabab\w*|foyda\w*|zarar\w*|xususiyat\w*|imkoniyat\w*|qoida\w*|qonun\w*|rasmiy\w*|kompaniya|prezident|davlat|shahar|aholi|population\b|history\b|facts\b|price\b|cost\b|specs\b|version\b|what\b|who\b|where\b|when\b|why\b|how\b|tell me about|explain\b|define\b|compare\b|recommend\b|review\b|обзор\w*|сравни\w*|разниц\w*|когда\b|почему\b|сколько\b|что\b|кто\b|где\b|как\b|истори\w*|характеристик\w*|официальн\w*|дата\s+выхода/i;

  return searchIntent.test(text) || currentInfo.test(text) || factualTopic.test(text) || /202[4-9]|20[3-9]\d/.test(text) || /[?؟]/.test(text);
}

export async function searchImages(query: string, limit = 8): Promise<WebImageResult[]> {
  const normalized = query.trim().replace(/\s+/g, " ").slice(0, 250);
  if (!normalized) return [];
  try {
    const initial = new URL("https://duckduckgo.com/");
    initial.searchParams.set("q", normalized);
    initial.searchParams.set("iax", "images");
    initial.searchParams.set("ia", "images");
    const html = await fetchText(initial.toString(), "text/html,application/xhtml+xml");
    const token = html.match(/vqd=["']([^"']+)["']/i)?.[1] || html.match(/\bvqd=([^&"' ]+)/i)?.[1];
    if (!token) return [];
    const endpoint = new URL("https://duckduckgo.com/i.js");
    endpoint.searchParams.set("q", normalized);
    endpoint.searchParams.set("o", "json");
    endpoint.searchParams.set("l", "us-en");
    endpoint.searchParams.set("vqd", token);
    endpoint.searchParams.set("f", ",,,,,");
    const response = await fetch(endpoint.toString(), {
      headers: { ...SEARCH_HEADERS, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT),
    });
    if (!response.ok) return [];
    const data: any = await response.json();
    const output: WebImageResult[] = [];
    const seen = new Set<string>();
    for (const item of Array.isArray(data.results) ? data.results : []) {
      const imageUrl = typeof item.image === "string" ? item.image : typeof item.thumbnail === "string" ? item.thumbnail : "";
      const sourceUrl = typeof item.url === "string" ? item.url : typeof item.source === "string" ? item.source : "";
      if (!/^https?:\/\//i.test(imageUrl) || seen.has(imageUrl)) continue;
      output.push({ title: typeof item.title === "string" ? item.title : normalized, imageUrl, sourceUrl, domain: domainOf(sourceUrl) });
      seen.add(imageUrl);
      if (output.length >= Math.min(Math.max(limit, 1), 10)) break;
    }
    return output;
  } catch (error) {
    console.error(JSON.stringify({ type: "javy_image_search_error", provider: "duckduckgo-images", error: error instanceof Error ? error.message : String(error) }));
    return [];
  }
}

async function searchOfficialFinance(query: string): Promise<WebSearchResult[]> {
  const normalized = query.toLocaleLowerCase("uz");
  const results: WebSearchResult[] = [];
  const headers = { ...SEARCH_HEADERS, Accept: "application/json" };

  if (/dollar|dollarning|\\busd\\b|so['’ʻ]?m|sum|uzs|valyuta|exchange rate|kurs/i.test(normalized)) {
    try {
      const response = await fetch("https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/", {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        const data: any = await response.json();
        const item = Array.isArray(data) ? data[0] : null;
        if (item?.Rate) {
          results.push({
            title: "O‘zbekiston Markaziy banki — AQSh dollari kursi",
            url: "https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/",
            snippet: "Sana: " + String(item.Date || "Markaziy bank ma’lumoti") + ". 1 USD = " + (Number(item.Rate) / Math.max(1, Number(item.Nominal) || 1)).toLocaleString("en-US") + " UZS. Kurs Markaziy bankning rasmiy ma’lumotidan olindi.",
            domain: "cbu.uz",
          });
        }
      }
    } catch (error) {
      console.error(JSON.stringify({ type: "javy_finance_source_error", provider: "cbu-usd", error: error instanceof Error ? error.message : String(error) }));
    }
  }

  if (/bitcoin|bitkoin|\\bbtc\\b|kriptovalyuta|kripto|ethereum|\\beth\\b/i.test(normalized)) {
    try {
      const response = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,uzs", {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        const data: any = await response.json();
        const price = data?.bitcoin;
        if (price && (typeof price.usd === "number" || typeof price.uzs === "number")) {
          results.push({
            title: "CoinGecko — Bitcoin narxi",
            url: "https://www.coingecko.com/en/coins/bitcoin",
            snippet: "Joriy API kotirovkasi: " + (typeof price.usd === "number" ? "1 BTC = $" + price.usd.toLocaleString("en-US") : "") + (typeof price.uzs === "number" ? " (taxminan " + price.uzs.toLocaleString("en-US") + " UZS)" : "") + ". Bu bozor narxi; birja vaqti va platformasiga qarab farq qilishi mumkin.",
            domain: "coingecko.com",
          });
        }
      }
    } catch (error) {
      console.error(JSON.stringify({ type: "javy_finance_source_error", provider: "coingecko-bitcoin", error: error instanceof Error ? error.message : String(error) }));
    }
  }

  return results;
}


const SEARCH_STOP_WORDS = new Set([
  "bugun","bugungi","hozir","hozirgi","paytda","nima","nimalar","bolyapti","bo'lyapti","bo‘lyapti","ayt","ber","qilib","qil","uchun","haqida","qanday","qanaqa","qachon","qayerda","necha","qancha","men","sen","siz","va","yoki","bilan","ham","bu","shu","the","and","for","from","with","what","when","where","who","why","how","is","are","was","were","in","on","at","to","of","a","an","latest","current","today","now","happening","news","tell","me","please","что","как","где","когда","почему","сейчас","сегодня","последние","новости","происходит","это","и","в","на","по","для"
]);

function searchTokens(value: string): string[] {
  return Array.from(new Set(
    value.toLocaleLowerCase("uz")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .match(/[a-zа-яёқғҳў0-9]{3,}/gi) || []
  )).filter((token) => !SEARCH_STOP_WORDS.has(token));
}

function isBroadCurrentEventsQuery(query: string): boolean {
  const normalized = query.toLocaleLowerCase("uz");
  const broadIntent = /hozirgi paytda nima|nima bo['’ʻ]?lyapti|nimalar bo['’ʻ]?lyapti|bugun nima gap|dunyoda nima gap|current events|what(?:'s| is) happening|what is going on|latest news|today'?s news|последние новости|что происходит сейчас/i.test(normalized);
  return broadIntent || (/(yangilik|news|новост|hozir|bugun|today|latest|current)/i.test(normalized) && searchTokens(normalized).length === 0);
}

const TRUSTED_NEWS_DOMAINS = [
  "kun.uz","gazeta.uz","daryo.uz","uza.uz","uznews.uz","qalampir.uz","spot.uz","bbc.com","reuters.com","apnews.com","theguardian.com","aljazeera.com","dw.com","euronews.com","france24.com","cnn.com","bloomberg.com","ft.com","nytimes.com"
];

const NEWS_TERMS = /yangilik|xabar|news|breaking|latest|today|live|politic|government|president|election|econom|market|world|uzbekistan|o['’ʻ]?zbekiston|sport|war|conflict|technology|health|новост|событи|политик|экономик|мир|узбекистан/i;

function filterRelevantResults(query: string, results: WebSearchResult[], broadNews: boolean): WebSearchResult[] {
  const terms = searchTokens(query);
  return results.filter((item) => {
    const text = (item.title + " " + item.snippet + " " + item.domain).toLocaleLowerCase("uz");
    if (broadNews) {
      return TRUSTED_NEWS_DOMAINS.some((domain) => item.domain === domain || item.domain.endsWith("." + domain))
        || NEWS_TERMS.test(item.title + " " + item.snippet);
    }
    if (terms.length === 0) return true;
    const matches = terms.filter((term) => text.includes(term));
    const required = terms.length <= 2 ? 1 : Math.max(1, Math.ceil(terms.length * 0.2));
    return matches.length >= required;
  });
}

export async function searchWeb(query: string, limit = 7): Promise<WebSearchResult[]> {
  const normalized = query.trim().replace(/\s+/g, " ").slice(0, 350);
  if (!normalized) return [];
  const key = normalized.toLowerCase();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.results;
  if (cached) cache.delete(key);

  const officialFinanceResults = await searchOfficialFinance(normalized);
  if (officialFinanceResults.length) {
    cache.set(key, { expiresAt: Date.now() + CACHE_TTL, results: officialFinanceResults });
    return officialFinanceResults;
  }

  const broadNews = isBroadCurrentEventsQuery(normalized);
  const effectiveQuery = broadNews ? "O‘zbekiston va dunyo bugungi so‘nggi yangiliklar" : normalized;
  const recent = /latest|breaking|today|current|recent|news|eng\s+so['’ʻ]?nggi|so['’ʻ]?nggi|oxirgi|yangilik|bugun|hozir|chiqdimi|chiqdi|chiqadimi|chiqqan|qachon\s+chiq|release\s+date|released/i.test(effectiveQuery);
  const params = new URLSearchParams({ q: effectiveQuery });
  if (recent) params.set("df", "w");

  const providers: { name: string; run: () => Promise<WebSearchResult[]> }[] = [
    { name: "Google News UZ", run: async () => {
      const url = new URL("https://news.google.com/rss/search");
      url.searchParams.set("q", effectiveQuery);
      url.searchParams.set("hl", "uz"); url.searchParams.set("gl", "UZ"); url.searchParams.set("ceid", "UZ:uz");
      return parseBingRss(await fetchText(url.toString(), "application/rss+xml,application/xml,text/xml"), 10);
    }},
    { name: "Google News EN", run: async () => {
      const url = new URL("https://news.google.com/rss/search");
      url.searchParams.set("q", effectiveQuery);
      url.searchParams.set("hl", "en-US"); url.searchParams.set("gl", "US"); url.searchParams.set("ceid", "US:en");
      return parseBingRss(await fetchText(url.toString(), "application/rss+xml,application/xml,text/xml"), 10);
    }},
    { name: "DuckDuckGo", run: async () => parseDuckDuckGo(await fetchText("https://html.duckduckgo.com/html/?" + params.toString(), "text/html,application/xhtml+xml"), 10) },
    { name: "DuckDuckGo Lite", run: async () => extractAnchorResults(await fetchText("https://lite.duckduckgo.com/lite/?" + params.toString(), "text/html,application/xhtml+xml"), 10) },
    { name: "Bing RSS", run: async () => {
      const url = new URL("https://www.bing.com/search");
      url.searchParams.set("format", "rss"); url.searchParams.set("q", effectiveQuery);
      return parseBingRss(await fetchText(url.toString(), "application/rss+xml,application/xml,text/xml"), 10);
    }},
    { name: "Yahoo RSS", run: async () => {
      const url = new URL("https://search.yahoo.com/rss");
      url.searchParams.set("p", effectiveQuery);
      return parseBingRss(await fetchText(url.toString(), "application/rss+xml,application/xml,text/xml"), 10);
    }},
    { name: "Wikipedia", run: async () => {
      const languages = /o['’ʻ]?zbek|uzbek|o‘zbekiston/i.test(effectiveQuery) ? ["uz", "en"] : ["en", "uz"];
      const responses = await Promise.allSettled(languages.map(async (language) => {
        const url = new URL("https://" + language + ".wikipedia.org/w/api.php");
        url.searchParams.set("action","query"); url.searchParams.set("list","search");
        url.searchParams.set("srsearch",effectiveQuery); url.searchParams.set("srlimit","6");
        url.searchParams.set("format","json"); url.searchParams.set("utf8","1");
        const response = await fetch(url.toString(), { headers:{...SEARCH_HEADERS,Accept:"application/json"}, cache:"no-store", signal:AbortSignal.timeout(FETCH_TIMEOUT) });
        if (!response.ok) throw new Error("Wikipedia HTTP " + response.status);
        const data:any = await response.json();
        return (Array.isArray(data?.query?.search) ? data.query.search : []).map((item:any) => ({
          title:cleanText(String(item.title||"")),
          url:"https://"+language+".wikipedia.org/wiki/"+encodeURIComponent(String(item.title||"").replace(/ /g,"_")),
          snippet:cleanText(String(item.snippet||"")).slice(0,500), domain:language+".wikipedia.org"
        })).filter((item:WebSearchResult)=>item.title);
      }));
      return responses.flatMap(result=>result.status==="fulfilled"?result.value:[]);
    }},
  ];

  if (process.env.TAVILY_API_KEY) providers.push({ name:"Tavily", run:async()=>{
    const response=await fetch("https://api.tavily.com/search",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({api_key:process.env.TAVILY_API_KEY,query:effectiveQuery,topic:recent?"news":"general",search_depth:"advanced",max_results:8,include_answer:false}),cache:"no-store",signal:AbortSignal.timeout(FETCH_TIMEOUT)});
    if(!response.ok) throw new Error("Tavily HTTP "+response.status);
    const data:any=await response.json();
    return (Array.isArray(data?.results)?data.results:[]).map((item:any)=>({title:String(item.title||""),url:String(item.url||""),snippet:String(item.content||"").slice(0,500),domain:domainOf(String(item.url||"")),...(item.published_date?{publishedAt:String(item.published_date)}:{})})).filter((item:WebSearchResult)=>/^https?:\/\//i.test(item.url)&&item.title);
  }});
  if (process.env.BRAVE_SEARCH_API_KEY) providers.push({ name:"Brave Search", run:async()=>{
    const url=new URL("https://api.search.brave.com/res/v1/web/search");url.searchParams.set("q",effectiveQuery);url.searchParams.set("count","8");if(recent)url.searchParams.set("freshness","pw");
    const response=await fetch(url.toString(),{headers:{...SEARCH_HEADERS,Accept:"application/json","X-Subscription-Token":process.env.BRAVE_SEARCH_API_KEY!},cache:"no-store",signal:AbortSignal.timeout(FETCH_TIMEOUT)});
    if(!response.ok)throw new Error("Brave HTTP "+response.status);
    const data:any=await response.json();
    return (Array.isArray(data?.web?.results)?data.web.results:[]).map((item:any)=>({title:String(item.title||""),url:String(item.url||""),snippet:String(item.description||"").slice(0,500),domain:domainOf(String(item.url||""))})).filter((item:WebSearchResult)=>/^https?:\/\//i.test(item.url)&&item.title);
  }});
  if (process.env.SERPER_API_KEY) providers.push({ name:"Serper", run:async()=>{
    const response=await fetch("https://google.serper.dev/search",{method:"POST",headers:{"Content-Type":"application/json","X-API-KEY":process.env.SERPER_API_KEY!},body:JSON.stringify({q:effectiveQuery,num:8,...(recent?{tbs:"qdr:w"}:{})}),cache:"no-store",signal:AbortSignal.timeout(FETCH_TIMEOUT)});
    if(!response.ok)throw new Error("Serper HTTP "+response.status);
    const data:any=await response.json();
    return (Array.isArray(data?.organic)?data.organic:[]).map((item:any)=>({title:String(item.title||""),url:String(item.link||""),snippet:String(item.snippet||"").slice(0,500),domain:domainOf(String(item.link||""))})).filter((item:WebSearchResult)=>/^https?:\/\//i.test(item.url)&&item.title);
  }});

  const settled=await Promise.allSettled(providers.map(provider=>provider.run()));
  const terms=searchTokens(effectiveQuery);
  const merged=new Map<string,WebSearchResult>();
  for(const result of settled){
    if(result.status!=="fulfilled")continue;
    const filtered = filterRelevantResults(effectiveQuery,result.value,broadNews);
    const usable = filtered.length ? filtered : result.value;
    for(const item of usable){
      const canonical=item.url.replace(/#.*$/,"").replace(/\/$/,"").toLowerCase();
      if(canonical&&!merged.has(canonical))merged.set(canonical,item);
    }
  }
  const score=(item:WebSearchResult)=>{
    const title=item.title.toLocaleLowerCase("uz"), body=(item.snippet+" "+item.domain).toLocaleLowerCase("uz");
    const titleMatches=terms.filter(term=>title.includes(term)).length;
    const bodyMatches=terms.filter(term=>body.includes(term)).length;
    return (terms.length?titleMatches/terms.length*3+bodyMatches/terms.length:0)+(title?0.2:0)+(item.publishedAt?0.15:0);
  };
  const relevant=[...merged.values()].sort((a,b)=>score(b)-score(a)).slice(0,Math.min(Math.max(limit,1),12));
  if(relevant.length){
    cache.set(key,{expiresAt:Date.now()+CACHE_TTL,results:relevant});
    if(cache.size>MAX_CACHE)cache.delete(cache.keys().next().value as string);
  }else{
    console.error(JSON.stringify({type:"javy_search_empty",providers:settled.map((result,index)=>({name:providers[index].name,status:result.status,error:result.status==="rejected"?String(result.reason).slice(0,180):null}))}));
  }
  return relevant;
}


export type ResearchedPage = WebSearchResult & {
  pageText?: string;
  pageError?: string;
};

function isPublicWebUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (url.username || url.password) return false;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false;
    const private172 = host.match(/^172\.(\d+)\./);
    if (private172 && Number(private172[1]) >= 16 && Number(private172[1]) <= 31) return false;
    if (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) return false;
    return true;
  } catch {
    return false;
  }
}

function extractReadablePage(html: string): string {
  const withoutNoise = html
    .replace(/<(script|style|noscript|svg|canvas|nav|footer|header|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/article|\/section|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return cleanText(withoutNoise)
    .replace(/\s*\n\s*/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
    .slice(0, 9000);
}

async function fetchResearchPage(item: WebSearchResult): Promise<ResearchedPage> {
  let currentUrl = item.url;
  try {
    for (let redirect = 0; redirect <= 3; redirect++) {
      if (!isPublicWebUrl(currentUrl)) throw new Error("Xavfsiz bo‘lmagan manzil");
      const response = await fetch(currentUrl, {
        headers: {
          ...SEARCH_HEADERS,
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
        },
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(9000),
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || redirect === 3) throw new Error("Yo‘naltirish chegarasi");
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      if (!response.ok) throw new Error("Sahifa HTTP " + response.status);
      const contentType = response.headers.get("content-type") || "";
      if (!/text\/html|application\/xhtml\+xml|text\/plain/i.test(contentType)) {
        throw new Error("Sahifa matn/HTML formatida emas");
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error("Sahifa tarkibini o‘qib bo‘lmadi");
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (total < 180_000) {
        const part = await reader.read();
        if (part.done) break;
        chunks.push(part.value);
        total += part.value.byteLength;
      }
      try { await reader.cancel(); } catch {}
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        const slice = chunk.subarray(0, Math.min(chunk.length, total - offset));
        bytes.set(slice, offset);
        offset += slice.length;
        if (offset >= total) break;
      }
      const raw = new TextDecoder("utf-8").decode(bytes);
      const pageText = extractReadablePage(raw);
      if (pageText.length < 160) throw new Error("Sahifada yetarli matn topilmadi");
      return { ...item, pageText };
    }
    throw new Error("Sahifani ochib bo‘lmadi");
  } catch (error) {
    return {
      ...item,
      pageError: error instanceof Error ? error.message.slice(0, 140) : "Sahifa o‘qilmadi",
    };
  }
}

/** Opens selected search hits and extracts bounded readable text for source-grounded answers. */
export async function researchWeb(
  query: string,
  results: WebSearchResult[],
  maxPages = 4,
): Promise<ResearchedPage[]> {
  const selected = results
    .filter((item) => isPublicWebUrl(item.url))
    .slice(0, Math.min(Math.max(maxPages, 1), 5));
  return Promise.all(selected.map(fetchResearchPage));
}
