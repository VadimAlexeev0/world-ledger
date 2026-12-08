import type { source } from "@world-ledger/db/schema/ingest";

import type { PageFurniture } from "./extract";
import type { ListingPage } from "./feed";

export type SourceDefinition = Omit<
  typeof source.$inferInsert,
  "createdAt" | "updatedAt"
>;

// Origin group is the unit of independence: outlets sharing an owner or state count once.
// Bloc is a coarse geopolitical alignment used to tell cross-bloc from same-bloc corroboration;
// an exile or opposition outlet takes the camp its editorial line sides with, not its country's.
//
// The bar for a source: original reporting, full article text without a paywall, and a distinct
// viewpoint. Feeds are home desks where possible, because a regional outlet's world desk mostly
// relays wire copy. Sources that fell short (paywall teasers, agency relays) were removed.
//
// A source whose pages or listing only a rendered browser can read (`fetchMode: "browser"`, or a
// listing page with `render`) stays in the registry but is read only while browser rendering is
// on (`isActive`); it is off by default, because Browser Run bills for browser time.
export const sources: SourceDefinition[] = [
  // Reuters publishes no RSS; its Google News sitemap lists the latest articles, which sit
  // behind a bot wall that Browser Run passes for most pages. AP refuses both paths.
  {
    id: "reuters",
    name: "Reuters",
    homepage: "https://www.reuters.com",
    kind: "wire",
    originGroup: "thomson-reuters",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: [
      "https://www.reuters.com/arc/outboundfeeds/news-sitemap/?outputType=xml",
    ],
    fetchMode: "browser",
  },
  {
    id: "bbc",
    name: "BBC News",
    homepage: "https://www.bbc.co.uk/news",
    kind: "public_broadcaster",
    originGroup: "uk-bbc",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: ["https://feeds.bbci.co.uk/news/world/rss.xml"],
  },
  {
    id: "foxnews",
    name: "Fox News",
    homepage: "https://www.foxnews.com",
    kind: "outlet",
    originGroup: "us-fox",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: [
      "https://moxie.foxnews.com/google-publisher/world.xml",
      "https://moxie.foxnews.com/google-publisher/politics.xml",
    ],
    // Switched off by the owner on 21 Oct 2026 in pruning the Western sources: its world coverage mostly relays wire copy, about 4 a day.
    active: false,
  },
  // Politico and Politico Europe share an owner, so they count as one origin.
  {
    id: "politico",
    name: "Politico",
    homepage: "https://www.politico.com",
    kind: "outlet",
    originGroup: "de-axelspringer",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: [
      "https://rss.politico.com/politics-news.xml",
      "https://rss.politico.com/defense.xml",
    ],
    fetchMode: "browser",
  },
  {
    id: "politicoeu",
    name: "Politico Europe",
    homepage: "https://www.politico.eu",
    kind: "outlet",
    originGroup: "de-axelspringer",
    bloc: "west",
    country: "BE",
    language: "en",
    feeds: ["https://www.politico.eu/feed/"],
  },
  {
    id: "france24",
    name: "France 24",
    homepage: "https://www.france24.com",
    kind: "state_media",
    originGroup: "fr-state",
    bloc: "west",
    country: "FR",
    language: "en",
    feeds: ["https://www.france24.com/en/rss"],
  },
  {
    id: "kyivindependent",
    name: "The Kyiv Independent",
    homepage: "https://kyivindependent.com",
    kind: "outlet",
    originGroup: "ua-kyivindependent",
    bloc: "west",
    country: "UA",
    language: "en",
    feeds: ["https://kyivindependent.com/news-archive/rss/"],
  },
  {
    id: "timesofisrael",
    name: "The Times of Israel",
    homepage: "https://www.timesofisrael.com",
    kind: "outlet",
    originGroup: "il-timesofisrael",
    bloc: "west",
    country: "IL",
    language: "en",
    // The region and domestic-politics desks; the home feed adds diaspora, blogs and features
    // (news-scope, 8 Dec 2026: 42 a day down to about 28).
    feeds: [
      "https://www.timesofisrael.com/israel-and-the-region/feed/",
      "https://www.timesofisrael.com/israel-inside/feed/",
    ],
    fetchMode: "browser",
  },
  // The Israeli right's paper, close to Netanyahu. Haaretz, its counterpart on the left, serves
  // three in four reports as a premium teaser behind a registration wall.
  {
    id: "israelhayom",
    name: "Israel Hayom",
    homepage: "https://www.israelhayom.com",
    kind: "outlet",
    originGroup: "il-israelhayom",
    bloc: "west",
    country: "IL",
    language: "en",
    feeds: ["https://www.israelhayom.com/feed/"],
    fetchMode: "browser",
  },
  {
    id: "yonhap",
    name: "Yonhap",
    homepage: "https://en.yna.co.kr",
    kind: "wire",
    originGroup: "kr-yonhap",
    bloc: "west",
    country: "KR",
    language: "en",
    // The all-news feed is mostly sport and markets; the North Korea and national desks are its
    // own reporting.
    feeds: [
      "https://en.yna.co.kr/RSS/nk.xml",
      "https://en.yna.co.kr/RSS/national.xml",
    ],
  },
  // Pyongyang's own voice: the party's and the foreign ministry's statements and the leader's acts.
  {
    id: "kcna",
    name: "KCNA",
    homepage: "http://www.kcna.kp/en",
    kind: "state_media",
    originGroup: "kp-state",
    bloc: "dprk",
    country: "KP",
    language: "en",
    // Top news and documents (statements); home and social news are domestic propaganda.
    feeds: [
      "http://www.kcna.kp/en/article/list/6a47505ba5268fd7749c0fe11e4b24b4",
      "http://www.kcna.kp/en/article/list/1afa96195f9b303902490a126ab7285f",
    ],
  },
  {
    id: "japantimes",
    name: "The Japan Times",
    homepage: "https://www.japantimes.co.jp",
    kind: "outlet",
    originGroup: "jp-japantimes",
    bloc: "west",
    country: "JP",
    language: "en",
    feeds: ["https://www.japantimes.co.jp/feed/"],
    fetchMode: "browser",
  },
  {
    id: "tass",
    name: "TASS",
    homepage: "https://tass.com",
    kind: "state_media",
    originGroup: "ru-state",
    bloc: "russia",
    country: "RU",
    language: "en",
    feeds: ["https://tass.com/rss/v2.xml"],
  },
  {
    id: "kremlin",
    name: "President of Russia",
    homepage: "http://en.kremlin.ru",
    kind: "official",
    originGroup: "ru-state",
    bloc: "russia",
    country: "RU",
    language: "en",
    feeds: ["http://en.kremlin.ru/events/president/news/feed"],
  },
  {
    id: "rt",
    name: "RT",
    homepage: "https://www.rt.com",
    kind: "state_media",
    originGroup: "ru-state",
    bloc: "russia",
    country: "RU",
    language: "en",
    feeds: ["https://www.rt.com/rss/news/", "https://www.rt.com/rss/russia/"],
  },
  // Pro-war, privately owned: front-line detail the state wire leaves out.
  {
    id: "readovka",
    name: "Readovka",
    homepage: "https://readovka.news",
    kind: "outlet",
    originGroup: "ru-readovka",
    bloc: "russia",
    country: "RU",
    language: "ru",
    feeds: ["https://readovka.news/rss"],
  },
  {
    id: "cgtn",
    name: "CGTN",
    homepage: "https://www.cgtn.com",
    kind: "state_media",
    originGroup: "cn-state",
    bloc: "china",
    country: "CN",
    language: "en",
    feeds: ["https://www.cgtn.com/subscribe/rss/section/world.xml"],
  },
  // The People's Daily's nationalist tabloid. Its RSS feed is stale; the news sitemap is current.
  {
    id: "globaltimes",
    name: "Global Times",
    homepage: "https://www.globaltimes.cn",
    kind: "state_media",
    originGroup: "cn-state",
    bloc: "china",
    country: "CN",
    language: "en",
    feeds: ["https://www.globaltimes.cn/sitemap.xml"],
  },
  {
    id: "xinhua",
    name: "Xinhua",
    homepage: "https://english.news.cn",
    kind: "state_media",
    originGroup: "cn-state",
    bloc: "china",
    country: "CN",
    language: "en",
    // Its politics, foreign-relations and Hong Kong, Macao and Taiwan desks; the world desk relays.
    feeds: [
      "https://english.news.cn/list/china-politics.htm",
      "https://english.news.cn/list/china-chinaworld.htm",
      "https://english.news.cn/list/china-HKMacaoTaiwan.htm",
    ],
  },
  {
    id: "scmp",
    name: "South China Morning Post",
    homepage: "https://www.scmp.com",
    kind: "outlet",
    originGroup: "cn-alibaba",
    bloc: "china",
    country: "HK",
    language: "en",
    // The China desk; the all-news feed is mostly Hong Kong pages and world wire copy.
    feeds: ["https://www.scmp.com/rss/4/feed"],
    fetchMode: "browser",
  },
  // Press TV is omitted: its origin answers Cloudflare subrequests and Browser Run with 526.
  {
    id: "tehrantimes",
    name: "Tehran Times",
    homepage: "https://www.tehrantimes.com",
    kind: "state_media",
    originGroup: "ir-state",
    bloc: "iran",
    country: "IR",
    language: "en",
    feeds: ["https://www.tehrantimes.com/rss"],
  },
  // Close to the Revolutionary Guards.
  {
    id: "tasnim",
    name: "Tasnim News Agency",
    homepage: "https://www.tasnimnews.ir/en",
    kind: "state_media",
    originGroup: "ir-state",
    bloc: "iran",
    country: "IR",
    language: "en",
    feeds: ["https://www.tasnimnews.ir/en/rss/feed/0/0/8/1/TopStories"],
  },
  // The Houthi movement's channel, which takes the camp of its Iranian allies. Saba, the agency
  // the Houthis run in Sanaa, refuses Cloudflare subrequests and Browser Run with 403.
  {
    id: "almasirah",
    name: "Al-Masirah",
    homepage: "https://english.masirahtv.net",
    kind: "state_media",
    originGroup: "ye-houthi",
    bloc: "iran",
    country: "YE",
    language: "en",
    feeds: ["https://english.almasirah.net.ye/rss.php"],
  },
  // The Palestinian Authority's agency publishes no feed; its latest-news page is read for links
  // (listingPages).
  {
    id: "wafa",
    name: "WAFA",
    homepage: "https://english.wafa.ps",
    kind: "state_media",
    originGroup: "ps-state",
    bloc: "palestine",
    country: "PS",
    language: "en",
    feeds: ["https://english.wafa.ps/Pages/LastNews"],
  },
  {
    id: "aljazeera",
    name: "Al Jazeera",
    homepage: "https://www.aljazeera.com",
    kind: "state_media",
    originGroup: "qa-state",
    bloc: "gulf",
    country: "QA",
    language: "en",
    feeds: ["https://www.aljazeera.com/xml/rss/all.xml"],
  },
  {
    id: "anadolu",
    name: "Anadolu Agency",
    homepage: "https://www.aa.com.tr",
    kind: "state_media",
    originGroup: "tr-state",
    bloc: "turkey",
    country: "TR",
    language: "en",
    feeds: ["https://www.aa.com.tr/en/rss/default?cat=guncel"],
    fetchMode: "browser",
  },
  {
    id: "dawn",
    name: "Dawn",
    homepage: "https://www.dawn.com",
    kind: "outlet",
    originGroup: "pk-dawn",
    bloc: "pakistan",
    country: "PK",
    language: "en",
    // The Pakistan desk: the home feed adds sport, business and the world desk's wire copy
    // (news-scope, 8 Dec 2026: 38 a day down to about 29).
    feeds: ["https://www.dawn.com/feeds/pakistan"],
    fetchMode: "browser",
  },
  {
    id: "premiumtimes",
    name: "Premium Times",
    homepage: "https://www.premiumtimesng.com",
    kind: "outlet",
    originGroup: "ng-premiumtimes",
    bloc: "africa",
    country: "NG",
    language: "en",
    feeds: ["https://www.premiumtimesng.com/feed"],
  },
  {
    id: "dailymaverick",
    name: "Daily Maverick",
    homepage: "https://www.dailymaverick.co.za",
    kind: "outlet",
    originGroup: "za-dailymaverick",
    bloc: "africa",
    country: "ZA",
    language: "en",
    feeds: ["https://www.dailymaverick.co.za/dmrss/"],
  },
  {
    id: "indianexpress",
    name: "The Indian Express",
    homepage: "https://indianexpress.com",
    kind: "outlet",
    originGroup: "in-express",
    bloc: "india",
    country: "IN",
    language: "en",
    feeds: ["https://indianexpress.com/section/india/feed/"],
  },
  {
    id: "scroll",
    name: "Scroll.in",
    homepage: "https://scroll.in",
    kind: "outlet",
    originGroup: "in-scroll",
    bloc: "india",
    country: "IN",
    language: "en",
    feeds: ["https://feeds.feedburner.com/ScrollinArticles.rss"],
  },
  {
    id: "medyascope",
    name: "Medyascope",
    homepage: "https://medyascope.tv",
    kind: "outlet",
    originGroup: "tr-medyascope",
    bloc: "turkey",
    country: "TR",
    language: "tr",
    feeds: ["https://medyascope.tv/feed/"],
  },
  {
    id: "meduza",
    name: "Meduza",
    homepage: "https://meduza.io/en",
    kind: "outlet",
    originGroup: "ru-meduza",
    bloc: "west",
    country: "LV",
    language: "en",
    feeds: ["https://meduza.io/rss/en/all"],
  },
  {
    id: "madamasr",
    name: "Mada Masr",
    homepage: "https://www.madamasr.com/en",
    kind: "outlet",
    originGroup: "eg-madamasr",
    bloc: "west",
    country: "EG",
    language: "en",
    feeds: ["https://www.madamasr.com/en/feed/"],
  },
  {
    id: "saudigazette",
    name: "Saudi Gazette",
    homepage: "https://saudigazette.com.sa",
    kind: "state_media",
    originGroup: "sa-state",
    bloc: "gulf",
    country: "SA",
    language: "en",
    feeds: ["https://saudigazette.com.sa/rssFeed/74"],
  },
  // Its pages are built by scripts, so they are read through the browser.
  {
    id: "spa",
    name: "Saudi Press Agency",
    homepage: "https://www.spa.gov.sa/en",
    kind: "state_media",
    originGroup: "sa-state",
    bloc: "gulf",
    country: "SA",
    language: "en",
    feeds: ["https://www.spa.gov.sa/en"],
    fetchMode: "browser",
  },
  {
    id: "thenational",
    name: "The National",
    homepage: "https://www.thenationalnews.com",
    kind: "state_media",
    originGroup: "ae-state",
    bloc: "gulf",
    country: "AE",
    language: "en",
    feeds: [
      "https://www.thenationalnews.com/arc/outboundfeeds/rss/?outputType=xml",
    ],
  },
  {
    id: "rappler",
    name: "Rappler",
    homepage: "https://www.rappler.com",
    kind: "outlet",
    originGroup: "ph-rappler",
    bloc: "asean",
    country: "PH",
    language: "en",
    feeds: ["https://www.rappler.com/feed/"],
  },
  {
    id: "vnexpress",
    name: "VnExpress International",
    homepage: "https://e.vnexpress.net",
    kind: "state_media",
    originGroup: "vn-state",
    bloc: "asean",
    country: "VN",
    language: "en",
    feeds: ["https://e.vnexpress.net/rss/news.rss"],
  },
  {
    id: "hkfp",
    name: "Hong Kong Free Press",
    homepage: "https://hongkongfp.com",
    kind: "outlet",
    originGroup: "hk-hkfp",
    bloc: "west",
    country: "HK",
    language: "en",
    feeds: ["https://hongkongfp.com/feed/"],
  },
  {
    id: "taipeitimes",
    name: "Taipei Times",
    homepage: "https://www.taipeitimes.com",
    kind: "outlet",
    originGroup: "tw-libertytimes",
    bloc: "west",
    country: "TW",
    language: "en",
    feeds: ["https://www.taipeitimes.com/xml/index.rss"],
    // Switched off by the owner on 21 Oct 2026 in pruning the Western sources: HTTP 403 on 14 of 170 capture runs and nothing captured on 21 Oct; Taiwan's presidency and foreign ministry stay.
    active: false,
  },
  {
    id: "agenciabrasil",
    name: "Agência Brasil",
    homepage: "https://agenciabrasil.ebc.com.br",
    kind: "state_media",
    originGroup: "br-state",
    bloc: "latam",
    country: "BR",
    language: "pt",
    // Politics and international: the latest-news feed is mostly local crime and services
    // (news-scope, 8 Dec 2026: about 50 a day down to about 5).
    feeds: [
      "https://agenciabrasil.ebc.com.br/rss/politica/feed.xml",
      "https://agenciabrasil.ebc.com.br/rss/internacional/feed.xml",
    ],
  },
  {
    id: "eltiempo",
    name: "El Tiempo",
    homepage: "https://www.eltiempo.com",
    kind: "outlet",
    originGroup: "co-eltiempo",
    bloc: "latam",
    country: "CO",
    language: "es",
    feeds: ["https://www.eltiempo.com/rss/colombia.xml"],
  },
  {
    id: "africanews",
    name: "Africanews",
    homepage: "https://www.africanews.com",
    kind: "outlet",
    originGroup: "eu-euronews",
    bloc: "africa",
    country: "CG",
    language: "en",
    feeds: ["https://www.africanews.com/feed/rss"],
  },
  // Independent outlets whose own reporting surfaces what larger newsrooms leave out (owner review,
  // 2026-10-18): ground reporting from war zones, investigations, and places few others cover.
  {
    id: "dropsite",
    name: "Drop Site News",
    homepage: "https://www.dropsitenews.com",
    kind: "outlet",
    originGroup: "us-dropsite",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: ["https://www.dropsitenews.com/feed"],
  },
  {
    id: "972mag",
    name: "+972 Magazine",
    homepage: "https://www.972mag.com",
    kind: "outlet",
    originGroup: "il-972mag",
    bloc: "west",
    country: "IL",
    language: "en",
    feeds: ["https://www.972mag.com/feed/"],
    fetchMode: "browser",
  },
  {
    id: "intercept",
    name: "The Intercept",
    homepage: "https://theintercept.com",
    kind: "outlet",
    originGroup: "us-intercept",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: ["https://theintercept.com/feed/?rss"],
  },
  {
    // Added by the owner on 8 Dec 2026. Its news desk reports the wars the US and its allies wage
    // from an anti-interventionist stance; its op-eds are on antiwar.com, not in this feed.
    id: "antiwar",
    name: "Antiwar.com",
    homepage: "https://news.antiwar.com",
    kind: "outlet",
    originGroup: "us-antiwar",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: ["https://news.antiwar.com/feed/"],
  },
  {
    id: "responsiblestatecraft",
    name: "Responsible Statecraft",
    homepage: "https://responsiblestatecraft.org",
    kind: "outlet",
    originGroup: "us-quincy",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: ["https://responsiblestatecraft.org/feeds/feed.rss"],
    // Switched off by the owner on 21 Oct 2026 in pruning the Western sources: the Quincy Institute's site is mostly argument, which scope excludes as opinion.
    active: false,
  },
  {
    id: "bellingcat",
    name: "Bellingcat",
    homepage: "https://www.bellingcat.com",
    kind: "outlet",
    originGroup: "nl-bellingcat",
    bloc: "west",
    country: "NL",
    language: "en",
    feeds: ["https://www.bellingcat.com/feed/"],
  },
  {
    id: "occrp",
    name: "OCCRP",
    homepage: "https://www.occrp.org/en",
    kind: "outlet",
    originGroup: "occrp",
    bloc: "west",
    country: "NL",
    language: "en",
    feeds: ["https://www.occrp.org/en/feed"],
  },
  {
    id: "declassifieduk",
    name: "Declassified UK",
    homepage: "https://www.declassifieduk.org",
    kind: "outlet",
    originGroup: "uk-declassified",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: ["https://www.declassifieduk.org/feed/"],
  },
  {
    id: "airwars",
    name: "Airwars",
    homepage: "https://airwars.org",
    kind: "outlet",
    originGroup: "uk-airwars",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: ["https://airwars.org/feed/"],
  },
  {
    id: "eurasianet",
    name: "Eurasianet",
    homepage: "https://eurasianet.org",
    kind: "outlet",
    originGroup: "us-eurasianet",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: ["https://eurasianet.org/rss"],
  },
  // The plain /rss.xml feed stopped updating; /rss/all.xml is current.
  {
    id: "newhumanitarian",
    name: "The New Humanitarian",
    homepage: "https://www.thenewhumanitarian.org",
    kind: "outlet",
    originGroup: "ch-newhumanitarian",
    bloc: "west",
    country: "CH",
    language: "en",
    feeds: ["https://www.thenewhumanitarian.org/rss/all.xml"],
    fetchMode: "browser",
  },
  {
    id: "irrawaddy",
    name: "The Irrawaddy",
    homepage: "https://www.irrawaddy.com",
    kind: "outlet",
    originGroup: "mm-irrawaddy",
    bloc: "west",
    country: "TH",
    language: "en",
    feeds: ["https://www.irrawaddy.com/feed"],
  },
  {
    id: "dabanga",
    name: "Radio Dabanga",
    homepage: "https://www.dabangasudan.org/en",
    kind: "outlet",
    originGroup: "nl-dabanga",
    bloc: "africa",
    country: "NL",
    language: "en",
    feeds: ["https://www.dabangasudan.org/en/feed"],
  },
  {
    id: "ayin",
    name: "Ayin",
    homepage: "https://3ayin.com/en",
    kind: "outlet",
    originGroup: "sd-ayin",
    bloc: "africa",
    country: "SD",
    language: "en",
    feeds: ["https://3ayin.com/en/feed/"],
  },
  {
    id: "libyaherald",
    name: "Libya Herald",
    homepage: "https://libyaherald.com",
    kind: "outlet",
    originGroup: "ly-libyaherald",
    bloc: "africa",
    country: "LY",
    language: "en",
    feeds: ["https://libyaherald.com/rss.xml"],
  },
  {
    id: "haitiantimes",
    name: "The Haitian Times",
    homepage: "https://haitiantimes.com",
    kind: "outlet",
    originGroup: "us-haitiantimes",
    bloc: "latam",
    country: "US",
    language: "en",
    feeds: ["https://haitiantimes.com/feed/"],
  },
  {
    id: "efectococuyo",
    name: "Efecto Cocuyo",
    homepage: "https://efectococuyo.com",
    kind: "outlet",
    originGroup: "ve-efectococuyo",
    bloc: "latam",
    country: "VE",
    language: "es",
    feeds: ["https://efectococuyo.com/feed/"],
    // Switched off by the owner on 21 Oct 2026: 19 of 118 capture runs failed (HTTP 403) and
    // nothing was captured that day.
    active: false,
  },
  {
    id: "thewire",
    name: "The Wire",
    homepage: "https://thewire.in",
    kind: "outlet",
    originGroup: "in-thewire",
    bloc: "india",
    country: "IN",
    language: "en",
    feeds: ["https://thewire.in/news-sitemap.xml"],
    fetchMode: "browser",
  },
  {
    id: "newscientist",
    name: "New Scientist",
    homepage: "https://www.newscientist.com",
    kind: "outlet",
    originGroup: "uk-dmgt",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: ["https://www.newscientist.com/feed/home/"],
  },
  {
    id: "science",
    name: "Science",
    homepage: "https://www.science.org",
    kind: "outlet",
    originGroup: "us-aaas",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: ["https://www.science.org/rss/news_current.xml"],
    fetchMode: "browser",
    // Switched off by the owner on 21 Oct 2026 in pruning the Western sources: its feed returned HTTP 403 and captured nothing on 21 Oct; New Scientist covers science.
    active: false,
  },
  // Governments and multilateral bodies in their own words: statements, readouts, briefings and
  // transcripts (owner picks, 2026-10-18). Each joins its state's origin group, so a ministry and
  // the state's media never corroborate each other.
  {
    id: "whitehouse",
    name: "The White House",
    homepage: "https://www.whitehouse.gov",
    kind: "official",
    originGroup: "us-gov",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: ["https://www.whitehouse.gov/news/feed/"],
  },
  {
    id: "statedept",
    name: "U.S. Department of State",
    homepage: "https://www.state.gov",
    kind: "official",
    originGroup: "us-gov",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: ["https://www.state.gov/rss-feed/press-releases/feed/"],
  },
  // Releases and transcripts; its pages refuse Worker subrequests (403) but serve Browser Run.
  {
    id: "wardept",
    name: "U.S. Department of War",
    homepage: "https://www.war.gov",
    kind: "official",
    originGroup: "us-gov",
    bloc: "west",
    country: "US",
    language: "en",
    feeds: [
      "https://www.war.gov/DesktopModules/ArticleCS/RSS.ashx?ContentType=9&Site=945&max=20",
      "https://www.war.gov/DesktopModules/ArticleCS/RSS.ashx?ContentType=13&Site=945&max=20",
    ],
    fetchMode: "browser",
  },
  {
    id: "number10",
    name: "Prime Minister's Office, 10 Downing Street",
    homepage:
      "https://www.gov.uk/government/organisations/prime-ministers-office-10-downing-street",
    kind: "official",
    originGroup: "uk-gov",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: [
      // GOV.UK renamed the office's slug; the old one matched nothing from 8 Dec 2026.
      "https://www.gov.uk/search/news-and-communications.atom?organisations%5B%5D=prime-ministers-office-no-10",
    ],
  },
  {
    id: "fcdo",
    name: "Foreign, Commonwealth & Development Office",
    homepage:
      "https://www.gov.uk/government/organisations/foreign-commonwealth-development-office",
    kind: "official",
    originGroup: "uk-gov",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: [
      "https://www.gov.uk/search/news-and-communications.atom?organisations%5B%5D=foreign-commonwealth-development-office",
    ],
  },
  {
    id: "ukmod",
    name: "UK Ministry of Defence",
    homepage: "https://www.gov.uk/government/organisations/ministry-of-defence",
    kind: "official",
    originGroup: "uk-gov",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: [
      "https://www.gov.uk/search/news-and-communications.atom?organisations%5B%5D=ministry-of-defence",
    ],
  },
  {
    id: "elysee",
    name: "Élysée",
    homepage: "https://www.elysee.fr/en",
    kind: "official",
    originGroup: "fr-state",
    bloc: "west",
    country: "FR",
    language: "en",
    feeds: ["https://www.elysee.fr/en/emmanuel-macron"],
  },
  {
    id: "francediplomacy",
    name: "France Diplomacy",
    homepage: "https://www.diplomatie.gouv.fr/en",
    kind: "official",
    originGroup: "fr-state",
    bloc: "west",
    country: "FR",
    language: "en",
    feeds: ["https://www.diplomatie.gouv.fr/en/press/news"],
  },
  {
    id: "germanyfo",
    name: "German Federal Foreign Office",
    homepage: "https://www.auswaertiges-amt.de/en",
    kind: "official",
    originGroup: "de-gov",
    bloc: "west",
    country: "DE",
    language: "en",
    feeds: ["https://www.auswaertiges-amt.de/en/newsroom/news"],
  },
  // The Secretary-General's statements and the Security Council's meetings; the feed also carries
  // the General Assembly's committees.
  {
    id: "un",
    name: "United Nations",
    homepage: "https://press.un.org/en",
    kind: "official",
    originGroup: "un",
    bloc: "un",
    country: "US",
    language: "en",
    feeds: ["https://press.un.org/en/rss.xml"],
  },
  // The press corner's pages are built by scripts from its API, which capture reads instead.
  {
    id: "eucommission",
    name: "European Commission",
    homepage: "https://ec.europa.eu/commission/presscorner",
    kind: "official",
    originGroup: "eu",
    bloc: "west",
    country: "BE",
    language: "en",
    feeds: ["https://ec.europa.eu/commission/presscorner/api/rss?language=en"],
  },
  {
    id: "eeas",
    name: "EU External Action Service",
    homepage: "https://www.eeas.europa.eu",
    kind: "official",
    originGroup: "eu",
    bloc: "west",
    country: "BE",
    language: "en",
    feeds: ["https://www.eeas.europa.eu/eeas/press-material_en"],
  },
  {
    id: "nato",
    name: "NATO",
    homepage: "https://www.nato.int",
    kind: "official",
    originGroup: "nato",
    bloc: "west",
    country: "BE",
    language: "en",
    feeds: [
      "https://www.nato.int/en/news-and-events/articles/news",
      "https://www.nato.int/en/news-and-events/events/transcripts",
    ],
  },
  // The spokesperson's daily briefings and remarks.
  {
    id: "chinamfa",
    name: "Ministry of Foreign Affairs of China",
    homepage: "https://www.fmprc.gov.cn/eng",
    kind: "official",
    originGroup: "cn-state",
    bloc: "china",
    country: "CN",
    language: "en",
    feeds: ["https://www.fmprc.gov.cn/eng/xw/fyrbt/"],
    // Switched off by the owner on 21 Oct 2026: 15 of 118 capture runs failed (HTTP 403) and
    // nothing was captured that day. Xinhua, CGTN and the Global Times carry its briefings.
    active: false,
  },
  // The spokesperson's page; its top news relays Xinhua.
  {
    id: "chinamod",
    name: "Ministry of National Defense of China",
    homepage: "http://eng.mod.gov.cn",
    kind: "official",
    originGroup: "cn-state",
    bloc: "china",
    country: "CN",
    language: "en",
    feeds: ["http://eng.mod.gov.cn/2025xb/P/index.html"],
  },
  {
    id: "kantei",
    name: "Prime Minister of Japan",
    homepage: "https://japan.kantei.go.jp",
    kind: "official",
    originGroup: "jp-gov",
    bloc: "west",
    country: "JP",
    language: "en",
    feeds: ["https://japan.kantei.go.jp/index-e2.rdf"],
  },
  // Press releases; the minister's press conferences are listed days before their English text.
  // The site refuses Worker subrequests (403) but serves Browser Run.
  {
    id: "japanmofa",
    name: "Ministry of Foreign Affairs of Japan",
    homepage: "https://www.mofa.go.jp",
    kind: "official",
    originGroup: "jp-gov",
    bloc: "west",
    country: "JP",
    language: "en",
    feeds: ["https://www.mofa.go.jp/press/release/index.html"],
    fetchMode: "browser",
  },
  {
    id: "taiwanpresident",
    name: "Office of the President of Taiwan",
    homepage: "https://english.president.gov.tw",
    kind: "official",
    originGroup: "tw-gov",
    bloc: "west",
    country: "TW",
    language: "en",
    feeds: ["https://english.president.gov.tw/Page/35"],
  },
  {
    id: "taiwanmofa",
    name: "Ministry of Foreign Affairs of Taiwan",
    homepage: "https://en.mofa.gov.tw",
    kind: "official",
    originGroup: "tw-gov",
    bloc: "west",
    country: "TW",
    language: "en",
    feeds: ["https://en.mofa.gov.tw/News.aspx?n=1328&sms=273"],
  },
  // Press releases and the spokesperson's briefings, from the fragments its pages load; the
  // article pages are built by scripts, so they are read through the browser.
  {
    id: "indiamea",
    name: "Ministry of External Affairs of India",
    homepage: "https://www.mea.gov.in",
    kind: "official",
    originGroup: "in-gov",
    bloc: "india",
    country: "IN",
    language: "en",
    feeds: [
      "https://www.mea.gov.in/FrontEnd/FetchPublicationListingData?publicationId=51&page=1&PageSize=20&PLngId=1",
      "https://www.mea.gov.in/FrontEnd/FetchPublicationListingData?publicationId=49&page=1&PageSize=20&PLngId=1",
    ],
    fetchMode: "browser",
  },
  // Its pages refuse Worker subrequests (Cloudflare 530) but serve Browser Run.
  {
    id: "iranmfa",
    name: "Ministry of Foreign Affairs of Iran",
    homepage: "https://en.mfa.ir",
    kind: "official",
    originGroup: "ir-state",
    bloc: "iran",
    country: "IR",
    language: "en",
    feeds: ["https://en.mfa.ir/portal/newsarchive/699"],
    fetchMode: "browser",
  },
];

// A site whose article pages are built by scripts from an API: where the API serves an article,
// and the page made from its answer for extraction.
export interface ArticleApi {
  url: (page: URL) => string | null;
  page: (body: unknown) => string | null;
}

const PRESS_CORNER_REFERENCE =
  /\/detail\/en\/(?<type>[a-z]+)_(?<year>\d+)_(?<number>\d+)$/u;

const htmlContent = (body: unknown): string | null => {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const resource: unknown = Reflect.get(body, "docuLanguageResource");
  if (typeof resource !== "object" || resource === null) {
    return null;
  }
  const content: unknown = Reflect.get(resource, "htmlContent");
  return typeof content === "string" ? content : null;
};

// ".../detail/en/statement_26_2194" is STATEMENT/26/2194 in the press corner's API.
const pressCorner: ArticleApi = {
  url: (page) => {
    const reference = PRESS_CORNER_REFERENCE.exec(page.pathname)?.groups;
    return reference
      ? `https://ec.europa.eu/commission/presscorner/api/documents?reference=${reference.type?.toUpperCase()}/${reference.year}/${reference.number}&language=en`
      : null;
  },
  page: (body) => {
    const content = htmlContent(body);
    return content
      ? `<html lang="en"><body><article>${content}</article></body></html>`
      : null;
  },
};

// Page furniture (strip, dropLines) is what the site prints around and inside its articles beyond
// what extraction removes everywhere: promo blocks, author bios, timestamps (audit 2026-10-18).
export interface SourceTrim extends PageFurniture {
  // Pages of the feed outside the outlet's own national or world reporting.
  skipPath?: RegExp;
  // Feed items that only repeat or anticipate the outlet's full stories.
  skipTitle?: RegExp;
  // Copies credited only to news agencies, which the outlet relays rather than reports.
  skipAgencyCopies?: boolean;
  // The agency's credit printed in the body, for an outlet whose byline names only itself.
  agencyCredit?: RegExp;
  // The notice on a premium article, whose captured body is then only a teaser.
  paywall?: RegExp;
  // Feed items linking to another site's article, which would be filed under this source.
  ownSiteOnly?: boolean;
  // A feed naming a host that does not resolve, and the host that serves its articles.
  hostFix?: { from: string; to: string };
  // Articles read from the site's API rather than its script-built pages.
  articleApi?: ArticleApi;
  // An address naming the story and its version, for a source that re-issues stories as they
  // develop: named groups `story` and `version` (sources.md §6).
  versions?: RegExp;
}

// Outlets whose feeds mix their own reporting with local pages, agency relays, flashes or premium
// teasers (2026-10-18).
export const sourceTrims: Record<string, SourceTrim> = {
  // AFP and AP copies are the agency's reporting, not the outlet's voice (a quarter of Dawn's).
  dawn: { skipAgencyCopies: true, dropLines: /^Published in Dawn, /u },
  hkfp: {
    skipAgencyCopies: true,
    strip: "section.below-content, .author-bio",
  },
  // Its feed also carries sponsored posts and podcasts through toi.li links and ad redirects.
  timesofisrael: {
    skipAgencyCopies: true,
    ownSiteOnly: true,
    strip: ".crm-post-module, li.subscribe, .newsletter-article",
  },
  vnexpress: { skipAgencyCopies: true },
  // The feed carries its podcasts.
  politicoeu: { skipPath: /^\/podcast\//u },
  // Substack's stub for a post kept to paying subscribers, and the outlet's own plugs in the body.
  dropsite: {
    paywall: /This post is for paid subscribers/u,
    dropLines:
      /^(?:➡️ FOLLOW Drop Site|LISTEN to the show|SUBSCRIBE to Drop Site|Don’t like social media\?|Drop Site’s ongoing collaboration|Stay INFORMED on our latest)/u,
  },
  // The feed also links to partners' articles (Lawfare) and project pages.
  airwars: { ownSiteOnly: true },
  // The writer's bio and the comment notice close every article (probe, 8 Dec 2026).
  antiwar: {
    dropLines:
      /^(?:.+ is the news editor of Antiwar\.com|.+ is a .+ (?:for|at) Antiwar\.com|Join the Discussion!|We welcome thoughtful and respectful comments|For more details, please see our Comment Policy)/u,
  },
  dabanga: { skipTitle: /^Op-ed:/u },
  // Its morning briefing restates in a line each the stories it publishes in full; in the third dry
  // run one briefing opened 28 thin stories, each costing an editor run (21 Oct 2026).
  anadolu: {
    skipTitle: /^Morning Briefing\b/iu,
    skipPath: /\/morning-briefing-/u,
  },
  newhumanitarian: { skipPath: /^\/newsletter\//u },
  // Its news sitemap names thewirenews.in, which does not resolve; PTI copies sit under /ptiprnews/.
  thewire: {
    hostFix: { from: "thewirenews.in", to: "thewire.in" },
    skipPath: /^\/ptiprnews\//u,
  },
  // Its feed also carries video interviews at undated one-segment paths, which hold no text.
  france24: { skipPath: /^\/en\/[^/]+$/u },
  // Signed columns ("X yazdı | …") are opinion, kept to subscribers at first; a page whose story
  // is locked otherwise yields the newsletter form and the appeal for support.
  medyascope: {
    // Columns, and numbered programme episodes ("Tarık Çelenk ile Sağduyu (122): …"): talk shows,
    // not reporting (news-scope). Its section feeds refuse automated fetches, so the home feed stays.
    skipTitle: / yazdı \||\bile [^:(]+\(\d+\)\s*:/u,
    strip: ".newsletter-block",
    dropLines: /^Medyascope’u senin desteğin ayakta tutuyor\..*$/u,
  },
  // Its feed names some articles without their slug, a link that redirects to itself.
  thehindu: { skipPath: /\/\/article\d+\.ece$/u },
  // The world desk relays other outlets' news; Russian positions sit on the politics and defense desks.
  // "IN BRIEF" pieces gather statements it carries in full as flashes.
  tass: {
    skipPath: /^\/(?:world|society|sport|culture)\//u,
    skipTitle: /^IN BRIEF:/u,
  },
  // Front and Taiwan pages are its own reporting; world and business pages relay agencies.
  taipeitimes: {
    skipPath: /^\/News\/(?:world|biz|feat|lang|sport|editorials|life)\//u,
  },
  // One-line flashes that a full story follows, and digests of stories already carried.
  yonhap: {
    // Its daily round of the Seoul papers' editorials is opinion (news-scope).
    skipTitle:
      /^(?:\(URGENT\)|\(EDITORIAL from |Yonhap News Summary|Today in Korean history|Summary of |Key developments on |Top headlines in major )/u,
    dropLines: /^\(END\)$/u,
    // AEN, the date, the story's number, its version (00 first, 51 "(LEAD)", 52 "(2nd LD)"), the desk.
    versions: /\/AEN(?<story>\d{12})(?<version>\d{2})\d{3}$/u,
  },
  // Two in three of its stories are AP's, credited in the body under its own byline.
  africanews: {
    agencyCredit:
      /^(?:By (?:AP|AFP|Reuters)|Copyright \d{4} The Associated Press.*)$/mu,
    dropLines:
      /^(?:Copyright © africanews|\d+ (?:minutes?|hours?|days?) ago|-)$/u,
  },
  aljazeera: { dropLines: /^(?:\d\d:\d\d|Published On \d.+)$/u },
  almasirah: {
    strip: ".btn-tag",
    dropLines: /^about \d+ (?:minutes?|hours?|days?)$/u,
  },
  bbc: {
    dropLines:
      /^(?:By[A-Z][\p{L} .'-]+|Updated \d+ (?:minutes?|hours?|days?) ago)$/u,
  },
  eltiempo: { strip: ".c-sugerencia, .c-leatambien" },
  // The featured video's title and caption, the audio player, the gallery's buttons.
  foxnews: {
    strip: ".featured-video, .video-ct, .beyondwords-wrapper",
    dropLines: /^(?:prev|next)$/u,
  },
  meduza: {
    dropLines:
      /^(?:At Meduza, we are committed to transparency about our use of artificial intelligence|If you find any errors in this translation|To read Meduza’s exclusive content in English)/u,
  },
  premiumtimes: { strip: ".premi-after-content" },
  // An AI summary above the article repeats it.
  rappler: {
    strip: "#ira-content-summary",
    dropLines:
      /^(?:Already have Rappler\+\?.*|How does this make you feel\?)$/u,
  },
  readovka: {
    dropLines:
      /^(?:(?:сегодня|вчера) в \d\d:\d\d|Фотографии в материале:.*|Ссылка на источник:.*|Использованы материалы следующих авторов:|Поделиться:)$/u,
  },
  // Its sitemap tags the translation desks' copies (German, French, Portuguese, Latin American
  // Spanish) as English; commentary and Breakingviews are opinion.
  // Morning Bid is a markets column.
  reuters: {
    skipPath: /^\/(?:de|fr|pt|latam|commentary|breakingviews)\//u,
    skipTitle: /^Morning Bid:/u,
    dropLines:
      /^(?:Our Standards: The Thomson Reuters Trust Principles.*|Jumpstart your morning.*|The Reuters Power Up newsletter.*|Summary|Companies|\[\d+\/\d+\].*)$/u,
  },
  scmp: {
    dropLines: /^(?:\d\d:\d\d|SCMP Plus is a new premium news platform.*)$/u,
  },
  scroll: { strip: ".mail-us-section" },
  newscientist: {
    dropLines: /^(?:\d{1,2} \p{L}+ \d{4}|[\p{L} ]+(?: \/ [\p{L} ]+)+)$/u,
  },
  // Its feeds name rt-english.com, which redirects readers to www.rt.com.
  rt: { hostFix: { from: "rt-english.com", to: "www.rt.com" } },
  xinhua: { skipTitle: /^Urgent:/u },
  // The Secretary-General's statements and the Security Council's meetings; the Assembly's
  // committees and other bodies are left out.
  un: {
    skipPath: /^\/en\/\d{4}\/(?!(?:sc|sgsm)\d+\.doc\.htm$)/u,
    dropLines: /^For information media\. Not an official record\.$/u,
  },
  eucommission: { articleApi: pressCorner },
  statedept: { strip: ".header_banner_container, #breadcrumb__wrapper" },
  wardept: { dropLines: /^Immediate Release$/u },
  francediplomacy: {
    strip:
      ".block-related-content-block, .diplomatie--hdp-date, .diplomatie--text-color-grey",
    dropLines: /^Contenus qui pourraient vous intéresser$/u,
  },
  japanmofa: { dropLines: /^(?:Top > .+|Press Releases)$/u },
  chinamod: { dropLines: /^loading\.\.\.$/u },
  // Leads that name the speaker and the occasion, which the body leaves out ("Vladimir Putin sent
  // greetings…", "The minister delivers remarks at…").
  tasnim: { lead: "h3.lead" },
  kremlin: { lead: ".read__lead" },
  number10: { lead: ".gem-c-lead-paragraph" },
  fcdo: { lead: ".gem-c-lead-paragraph" },
  ukmod: { lead: ".gem-c-lead-paragraph" },
  // Its sign-off: the credit, the time and a serial number.
  spa: { dropLines: /^(?:-- SPA|\d\d:\d\d Local Time \d\d:\d\d GMT|\d{4})$/u },
};

// Sources without a feed: the feed URL is their latest-news page, read for links to articles.
export const listingPages: Record<string, ListingPage> = {
  wafa: { articlePath: /^\/Pages\/Details\/\d+$/u },
  kcna: { articlePath: /^\/en\/article\/detail\/[\da-f]{32}$/u },
  xinhua: { articlePath: /^\/\d{8}\/[\da-f]{32}\/c\.html$/u },
  spa: { articlePath: /^\/en\/N\d+$/u, render: true },
  elysee: {
    articlePath: /^\/en\/emmanuel-macron\/\d{4}\/\d\d\/\d\d\/[\da-z-]+$/u,
  },
  francediplomacy: {
    articlePath:
      /^\/en\/presse-et-ressources\/decouvrir-et-informer\/actualites\/[^/]+$/u,
  },
  // Shorter IDs are overview pages.
  germanyfo: { articlePath: /^\/en\/newsroom\/news\/\d{7}-\d{7}$/u },
  // Its navigation links share the pattern; the press material sits in cards. Headquarters only:
  // the delegations post local events, calls for applications and op-eds.
  eeas: {
    articlePath: /^\/eeas\/[\da-z-]+_en$/u,
    links: "h3.card-title a",
    render: true,
  },
  nato: {
    articlePath:
      /^\/en\/news-and-events\/(?:articles\/news|events\/transcripts)\/\d{4}\/\d\d\/\d\d\/[\da-z-]+(?:\?selectedLocale=)?$/u,
    links: "a.result-card-link",
    render: true,
  },
  chinamfa: {
    articlePath:
      /^\/eng\/xw\/fyrbt\/(?:lxjzh|fyrbt)\/\d{6}\/t\d{8}_\d+\.html$/u,
  },
  chinamod: { articlePath: /^\/2025xb\/P\/\d+\.html$/u, render: true },
  japanmofa: {
    articlePath: /^\/press\/release\/pressite_\d+_\d+\.html$/u,
    render: true,
  },
  taiwanpresident: { articlePath: /^\/NEWS\/\d+$/u },
  taiwanmofa: { articlePath: /^\/News_Content\.aspx\?n=1328&s=\d+$/u },
  indiamea: {
    articlePath: /^\/(?:press-releases|media-briefings)\?dtl\/\d+\//u,
  },
  iranmfa: { articlePath: /^\/portal\/newsview\/\d+$/u, render: true },
};

/** Whether only a rendered browser can read the source: its articles, or the page that lists them. */
export const needsBrowser = (definition: SourceDefinition): boolean =>
  definition.fetchMode === "browser" ||
  listingPages[definition.id]?.render === true;

/**
 * Whether the pipeline reads a source: switched on in the registry and, where it needs a rendered
 * page, only while browser rendering is on.
 */
export const isActive = (
  definition: SourceDefinition,
  browserRendering: boolean
): boolean =>
  definition.active !== false &&
  (browserRendering || !needsBrowser(definition));
