// Brand, section metadata, and editorial/static page copy for Briefline.
// The layout and typography mirror the WorldAtlas daily news briefing format.

export const SITE = {
  name: 'Briefline',
  origin: 'https://briefline-news.web.app',
  tagline: 'Today’s news, clearly.',
  shortDescription:
    'A date-wise briefing of genuine news from trusted publishers — world, India, business, technology, science, health and sport. No war or conflict coverage, and no story is repeated on another day.',
  email: 'uniquegene09@gmail.com',
  adsenseClient: 'ca-pub-2705278692493149',
  adsensePub: 'pub-2705278692493149',
};

export const CATEGORY_ORDER = ['world', 'india', 'business', 'technology', 'science', 'health', 'sports'];

export const CATEGORY_META = {
  world: {
    name: 'World',
    short: 'Governance, economies, society and the environment beyond borders.',
    intro:
      'World coverage here focuses on governance, diplomacy, economies, society and the environment rather than war or armed conflict. Stories are drawn from established international newsrooms and arranged so you can see what changed and when. Each entry carries a short excerpt, the publisher’s name and a direct link to the original article. Briefline does not reproduce full reports or aggregate rumours; if a story matters to you, follow the link and read it at the source.',
  },
  india: {
    name: 'India',
    short: 'Policy, public life and change across the country.',
    intro:
      'This section follows the decisions, institutions and everyday changes shaping India. Briefline picks up reporting on public policy, courts, states, cities, education and public services from established Indian newsrooms, then presents each story as a short, attributed excerpt with a link to the original. We avoid war and armed-conflict coverage, and we do not repeat a headline on a later day. Use this page to scan what is moving, then go to the publisher for the full report and context.',
  },
  business: {
    name: 'Business & Economy',
    short: 'Companies, markets, jobs, trade and the rules that shape them.',
    intro:
      'Business & Economy coverage tracks companies, markets, jobs, trade and the policies that shape how economies work. This section collects reporting from financial and general newsrooms on earnings, investment, regulation, technology and consumer trends. Every item is a brief, attributed excerpt that points to the full article on the publisher’s site. We skip market hype, stock tips and promotional copy, and we never repeat a story on a later day. Read this page as a starting map, not as investment advice.',
  },
  technology: {
    name: 'Technology',
    short: 'Platforms, research, privacy and the rules governing them.',
    intro:
      'Technology stories here are about products, platforms, research, privacy and the rules governing them. Briefline follows reporting from established newsrooms on artificial intelligence, semiconductors, telecom, cybersecurity, consumer devices and the companies behind them. Each entry gives you the headline, a short excerpt and a link to the original report, with the publisher’s lead photo where its feed supplies one, an original Briefline illustration otherwise, and no copied articles. We avoid press-release filler and unverified rumours, and we keep war and conflict out of the feed.',
  },
  science: {
    name: 'Science & Environment',
    short: 'Space, climate, ecology, research and how the planet works.',
    intro:
      'Science & Environment coverage spans space, climate, ecology, physics, research and the discoveries shaping how we understand the planet. Stories come from publishers and institutions with editorial or scientific accountability, and each is summarised in a single attributed excerpt with a link to the original. Briefline favours findings and missions over sensational claims, avoids war-related research coverage, and keeps a clean chronological record. For methods, numbers and caveats, always consult the full study or report at the source.',
  },
  health: {
    name: 'Health',
    short: 'Medicine, public health, wellbeing and the systems that deliver care.',
    intro:
      'Health coverage focuses on medicine, public health, mental wellbeing, nutrition and the systems that deliver care. This section gathers reporting from established newsrooms and health publishers, presenting each headline with a short, attributed excerpt and a direct link to the full article. Briefline does not offer diagnosis or treatment advice, and nothing here should replace a conversation with a qualified clinician. We avoid miracle-cure claims and conflict-related health coverage, and we never repeat a story once it has been published.',
  },
  sports: {
    name: 'Sports',
    short: 'Results, people, competitions and the business of sport.',
    intro:
      'Sports coverage here is about results, people, competitions, governance and the business of sport. Briefline collects reporting from established sports desks and newsrooms, covering cricket, football, athletics, tennis and more in short, attributed excerpts that link to the original article. We leave out war and armed-conflict coverage, gossip and unverified transfer chatter, and we do not repeat a story on a later day. For match detail, interviews and analysis, follow the link to the publisher.',
  },
};

export const PUBLISHERS = [
  'BBC News',
  'The Hindu',
  'The Indian Express',
  'Hindustan Times',
  'NDTV',
  'The Better India',
  'Mint',
  'The Economic Times',
  'ScienceDaily',
  'Phys.org',
  'NASA',
  'Medical Xpress',
];

export const STATIC_PAGES = {
  about: {
    path: '/about/',
    nav: 'About',
    eyebrow: 'ABOUT / HOW BRIEFLINE WORKS',
    title: 'News, without the noise.',
    pageTitle: 'About Briefline — A calmer daily news briefing',
    description:
      'How Briefline works: genuine publisher headlines, short attributed excerpts, no war coverage, no repeated stories, and a link to the original report every time.',
    dek: 'Briefline is a standalone, chronological news briefing built for scanning. It tells you what happened, credits who reported it, and sends you to the publisher for the full story.',
    body: `
<article>
  <span class="mono eyebrow">01 / WHAT BRIEFLINE IS</span>
  <h2>A briefing, not a newsroom.</h2>
  <p>Most news feeds are built to keep you scrolling. Briefline is built to help you finish. Each day gets one clean page: the latest headlines from established publishers, grouped by India Standard Time, with a short excerpt and a link to the original report.</p>
  <p>Briefline is an independent news digest. We do not write the news, and we do not pretend to. We collect publicly available headlines and summaries from publisher RSS feeds, apply a strict editorial filter, and present what remains in a readable, date-wise briefing.</p>
</article>

<article>
  <span class="mono eyebrow">02 / HOW THE BRIEFING IS ASSEMBLED</span>
  <h2>Five steps, every time.</h2>
  <ul class="contact-list">
    <li><strong>Publisher feeds.</strong> We read public RSS feeds from established newsrooms and science institutions. No scraped pages, no paywall workarounds.</li>
    <li><strong>Filtering.</strong> Items outside the current IST window are dropped, along with war and armed-conflict stories, promotional filler, listicles and unverified junk.</li>
    <li><strong>Deduplication.</strong> Matching URLs and similar headlines are checked against every story already published. The first accepted version wins; repeats are discarded.</li>
    <li><strong>Attribution.</strong> Each accepted story keeps its original headline, excerpt, publisher name, publication time and outbound link.</li>
    <li><strong>Publishing.</strong> When new stories pass the filter, the static site is rebuilt and deployed. The latest briefing checks for new stories automatically.</li>
  </ul>
</article>

<article>
  <span class="mono eyebrow">03 / WHAT WE COVER</span>
  <h2>Seven sections. One day at a time.</h2>
  <p>Every briefing is grouped into the same seven sections: World, India, Business &amp; Economy, Technology, Science &amp; Environment, Health and Sports. Today’s stories lead the home page; earlier dates stay in the <a href="/archive/">archive</a>.</p>
  <p>Each story shows its publisher and publication time in India Standard Time, and links directly to the original report. Where a publisher supplies a lead photo in its public RSS feed, we show that photo with a clear source credit; when no photo is available we use an original Briefline illustration. No full articles, no war or armed-conflict coverage and no story repeated on another day.</p>
</article>

<article>
  <span class="mono eyebrow">04 / OUR SOURCES</span>
  <h2>Public feeds from named newsrooms.</h2>
  <p>Briefline draws from the public feeds of established publishers. The list may evolve as feeds change, but we only add outlets with named editorial accountability. Current sources include ${PUBLISHERS.join(', ')}.</p>
</article>

<article>
  <span class="mono eyebrow">05 / INDEPENDENCE AND FUNDING</span>
  <h2>Editorial placement is never sold.</h2>
  <p>No company can pay to appear in the briefing, and sponsored content is not mixed into the wire. Briefline is supported by standard display advertising served by Google AdSense. Advertising is separated from editorial judgement, and ad targeting is controlled by Google’s systems and your own ad settings.</p>
</article>

<article>
  <span class="mono eyebrow">06 / CORRECTIONS AND REMOVALS</span>
  <h2>Publishers own their reporting.</h2>
  <p>If you are a publisher and want an item corrected or removed, or if you spot a broken link or a filtering mistake, email <a href="mailto:${SITE.email}">${SITE.email}</a> with the headline and link. We aim to respond within a few working days and will correct or remove the item where appropriate. For the full rulebook, read our <a href="/standards/">editorial standards</a>.</p>
</article>
`,
  },

  standards: {
    path: '/standards/',
    nav: 'Standards',
    eyebrow: 'STANDARDS / EDITORIAL RULES',
    title: 'How we choose what makes the briefing.',
    pageTitle: 'Editorial Standards — Sourcing & Corrections | Briefline',
    description:
      'Briefline’s editorial rules: which publishers we use, what we publish, how we exclude war and conflict coverage, why stories never repeat, and how corrections work.',
    dek: 'A short, public rulebook for a short, public briefing. These are the standards used every time the site updates.',
    body: `
<article>
  <span class="mono eyebrow">01 / SOURCING</span>
  <h2>Public feeds from accountable newsrooms.</h2>
  <p>We use public RSS feeds from established newsrooms, financial press and science institutions. A source is included only when it has a named editorial team or institution behind it. We do not scrape publisher pages, bypass paywalls, or republish content from anonymous aggregators.</p>
</article>

<article>
  <span class="mono eyebrow">02 / WHAT WE PUBLISH</span>
  <h2>Pointers, not substitutes.</h2>
  <ul class="contact-list">
    <li><strong>The headline</strong> as supplied by the publisher, lightly cleaned of stray encoding and whitespace.</li>
    <li><strong>A short excerpt</strong> from the feed summary, capped to keep the item a pointer rather than a substitute for the article.</li>
    <li><strong>Attribution</strong> — the publisher’s name, publication time in IST, and a direct link to the original article.</li>
    <li><strong>A credited photo or illustration</strong> — the publisher’s own lead image from its public RSS feed, shown with a source credit, or an original Briefline illustration when no photo is supplied.</li>
  </ul>
  <p>We do not reproduce full articles or rewrite reporting as if it were our own. Publisher photos remain the property of their publishers; if a publisher asks us to remove a photo, we remove it promptly.</p>
</article>

<article>
  <span class="mono eyebrow">03 / NO WAR OR ARMED-CONFLICT COVERAGE</span>
  <h2>Conflict stays out, by design.</h2>
  <p>Briefline deliberately excludes war, armed conflict, military strikes, armed clashes and conflict-related casualty coverage. The filter checks headlines and excerpts against a maintained set of conflict terms before a story can enter the archive. This is a design choice: the briefing is meant to stay useful for readers who want to step away from conflict coverage.</p>
</article>

<article>
  <span class="mono eyebrow">04 / NEVER TWICE</span>
  <h2>A story is accepted once.</h2>
  <p>Every accepted item is recorded in a seen index by its canonical URL and in a recent-title similarity check. On later runs the same URL — or a headline that closely matches a recent story — is rejected even if another feed or another day carries it. This keeps the archive free of reruns and syndication echoes.</p>
</article>

<article>
  <span class="mono eyebrow">05 / FRESHNESS AND TIME ZONE</span>
  <h2>One IST calendar date per story.</h2>
  <p>Stories are assigned to the India Standard Time (UTC+05:30) calendar date of their publication. The live briefing focuses on stories published today; late items from yesterday may fill remaining room before that date is frozen. Updates run several times an hour, and the site rebuilds only when new stories are accepted.</p>
</article>

<article>
  <span class="mono eyebrow">06 / OTHER FILTERING</span>
  <h2>No padding. No filler.</h2>
  <p>We remove items that fail basic quality checks: missing or malformed links, off-topic filler, promotional listicles, repetitive sports gossip, and stories with insufficient text to identify the subject. A section is never padded with weak items just to fill a quota.</p>
</article>

<article>
  <span class="mono eyebrow">07 / CORRECTIONS AND TAKEDOWNS</span>
  <h2>Fix it promptly.</h2>
  <p>Publishers remain responsible for their articles and may update or withdraw them at any time. If a headline, excerpt or image is wrong, or a publisher asks for an item or photo to be removed, we will correct or remove it promptly. Email <a href="mailto:${SITE.email}">${SITE.email}</a> with the item link and the reason. Broken outbound links are removed as soon as we verify them.</p>
</article>

<article>
  <span class="mono eyebrow">08 / INDEPENDENCE AND ADVERTISING</span>
  <h2>Ads never pick the stories.</h2>
  <p>Briefline does not accept payment for inclusion in the briefing. Display advertising is served separately by Google AdSense and does not influence which stories are selected or how they are presented. We do not run sponsored articles disguised as news.</p>
</article>

<article>
  <span class="mono eyebrow">09 / AUTOMATION AND OVERSIGHT</span>
  <h2>Mechanical steps, human rules.</h2>
  <p>The briefing is assembled with a deterministic pipeline: fetch feeds, apply filters, deduplicate, assign an IST date, publish. Automated handling is limited to those mechanical steps. The editorial rules themselves are maintained by the site’s operator, who reviews filters and responds to corrections. No AI is used to invent or rewrite news stories.</p>
</article>
`,
  },

  privacy: {
    path: '/privacy/',
    nav: 'Privacy',
    eyebrow: 'PRIVACY / HOW DATA IS HANDLED',
    title: 'What we do with your data. Spoiler: very little.',
    pageTitle: 'Privacy Policy — Data, Cookies & Advertising | Briefline',
    description:
      'How Briefline handles data: no accounts or personal profiles, standard hosting logs, and Google AdSense advertising cookies and choices.',
    dek: 'Last updated: 21 December 2026. This policy explains what is stored when you visit Briefline, and what is handled by our hosting and advertising providers.',
    body: `
<article>
  <span class="mono eyebrow">01 / OVERVIEW</span>
  <h2>A news briefing with no sign-up.</h2>
  <p>Briefline does not have accounts, comments, newsletters or paywalls. We do not ask for your name, phone number or email address, and we do not sell personal information. This policy explains what is processed when you visit Briefline at <span class="legal-url">briefline-news.web.app</span>.</p>
</article>

<article>
  <span class="mono eyebrow">02 / INFORMATION PROCESSED WHEN YOU VISIT</span>
  <h2>Standard hosting logs only.</h2>
  <p>Briefline is served as a static site through Firebase Hosting (Google Cloud). Like almost every web host, the serving infrastructure processes technical request data such as your IP address, browser type, the page requested, the time of the request and a referring address. This is used for delivering pages, security, abuse prevention and aggregate performance measurement. Briefline itself does not combine these logs into personal profiles.</p>
  <p>If you email us, we receive your email address and whatever you choose to include. We use it only to answer your message and keep a record of corrections or rights requests.</p>
</article>

<article>
  <span class="mono eyebrow">03 / COOKIES AND LOCAL STORAGE</span>
  <h2>No first-party tracking cookies.</h2>
  <p>Briefline itself does not set analytics or tracking cookies and does not store theme or profile settings in your browser. Your browser may cache pages and the site’s news feed metadata so the briefing can check for newer stories; that stays on your device and is not sent to us.</p>
</article>

<article>
  <span class="mono eyebrow">04 / ADVERTISING AND GOOGLE ADSENSE</span>
  <h2>Ads served by Google AdSense.</h2>
  <p>Briefline displays display advertising served by Google AdSense. Google and its partners may use cookies, web beacons and similar technologies to serve ads based on your prior visits to this and other websites.</p>
  <ul class="contact-list">
    <li><strong>Personalised ads.</strong> Google’s use of advertising cookies enables it and its partners to serve ads to you based on your visits to Briefline and other sites on the internet.</li>
    <li><strong>Opt out.</strong> You can opt out of personalised advertising in Google’s <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener noreferrer">Ads Settings</a>, or opt out of some third-party vendors’ cookies at <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer">aboutads.info/choices</a>.</li>
    <li><strong>How Google uses data.</strong> Read <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">Google’s Privacy &amp; Terms</a> and its <a href="https://policies.google.com/technologies/ads" target="_blank" rel="noopener noreferrer">advertising technologies page</a>.</li>
  </ul>
  <p>Where the law requires it, a consent prompt from Google’s consent management platform will ask for your choices before personalised advertising cookies are used.</p>
</article>

<article>
  <span class="mono eyebrow">05 / EXTERNAL LINKS</span>
  <h2>Publishers have their own policies.</h2>
  <p>Every news item links to an external publisher’s website. Once you leave Briefline, that publisher’s own privacy policy and cookie practices apply. We encourage you to read them. Briefline is not responsible for the content or data practices of external sites.</p>
</article>

<article>
  <span class="mono eyebrow">06 / CHILDREN</span>
  <h2>Not directed at children.</h2>
  <p>Briefline is a general-audience news service and is not directed to children under 13. We do not knowingly collect personal information from children.</p>
</article>

<article>
  <span class="mono eyebrow">07 / YOUR CHOICES AND RIGHTS</span>
  <h2>You stay in control.</h2>
  <p>Because we do not maintain user accounts or marketing databases, there is usually no personal profile to access or delete. If you contacted us by email and want that correspondence deleted, email <a href="mailto:${SITE.email}">${SITE.email}</a> and we will remove it unless we need to keep it to handle a legal or rights request. Depending on where you live, you may also have rights to object to or complain about data processing with your local privacy authority.</p>
</article>

<article>
  <span class="mono eyebrow">08 / CHANGES AND CONTACT</span>
  <h2>Updates and questions.</h2>
  <p>We will update this page if the site’s data practices change, and revise the date at the top. Continued use of Briefline after an update means you accept the revised policy. Questions about privacy can be sent to <a href="mailto:${SITE.email}">${SITE.email}</a> or through our <a href="/contact/">contact page</a>.</p>
</article>
`,
  },

  terms: {
    path: '/terms/',
    nav: 'Terms',
    eyebrow: 'TERMS / USING BRIEFLINE',
    title: 'The rules for using Briefline.',
    pageTitle: 'Terms of Use — Briefline',
    description:
      'The terms that apply when you use Briefline: the site’s role as a news digest, external publisher links, intellectual property, advertising and disclaimers.',
    dek: 'Last updated: 21 December 2026. By using Briefline, you agree to these straightforward terms.',
    body: `
<article>
  <span class="mono eyebrow">01 / WHAT BRIEFLINE IS</span>
  <h2>A free digest that links out.</h2>
  <p>Briefline is a free news digest that links to reporting published elsewhere. It collects headlines and short excerpts from publisher RSS feeds for the current and recent India Standard Time dates. Every item links to the original article on the publisher’s site. Briefline is not a newsroom, does not independently report the stories it lists, and does not guarantee that a publisher’s article is complete, accurate or still available.</p>
</article>

<article>
  <span class="mono eyebrow">02 / ACCEPTABLE USE</span>
  <h2>Read, share, don’t abuse.</h2>
  <p>You may read, link to and share Briefline pages for personal, non-commercial use. You may not scrape the site at scale, attempt to disrupt it, misrepresent Briefline as the original publisher of a story, or use it to break the law. Automated access should respect the robots policy and avoid excessive requests.</p>
</article>

<article>
  <span class="mono eyebrow">03 / INTELLECTUAL PROPERTY</span>
  <h2>Everyone keeps their own work.</h2>
  <p>Headlines, article excerpts, photographs and publisher names belong to their respective publishers and are shown for attribution and navigation. The Briefline name, design, original editorial copy, original illustrations and site code belong to Briefline. Nothing in these terms transfers publisher rights to us or our branding to anyone else.</p>
</article>

<article>
  <span class="mono eyebrow">04 / THIRD-PARTY LINKS AND ADVERTISING</span>
  <h2>Links out and ads are separate.</h2>
  <p>Briefline contains links to third-party sites and displays advertising served by Google AdSense. We do not control publisher websites or advertisers and are not responsible for their content, products, privacy practices or availability. An advertisement is not an endorsement.</p>
</article>

<article>
  <span class="mono eyebrow">05 / NO PROFESSIONAL ADVICE</span>
  <h2>Information, not advice.</h2>
  <p>Briefline’s summaries are for general information only. Nothing on the site is legal, medical, financial or investment advice. Always consult a qualified professional and the original reporting before acting on any information.</p>
</article>

<article>
  <span class="mono eyebrow">06 / AVAILABILITY AND CHANGES</span>
  <h2>The site can change.</h2>
  <p>We may add, remove, filter or change sections and features at any time, and the site may be unavailable during maintenance or hosting problems. We do not promise uninterrupted access.</p>
</article>

<article>
  <span class="mono eyebrow">07 / DISCLAIMER AND LIMITATION</span>
  <h2>Provided as is.</h2>
  <p>Briefline is provided “as is” and “as available” to the extent permitted by law. We work to keep excerpts accurate and filters consistent, but we are not liable for errors in publisher feeds, omissions, or losses arising from your use of the site or reliance on linked content.</p>
</article>

<article>
  <span class="mono eyebrow">08 / CHANGES AND GOVERNING LAW</span>
  <h2>Updates and jurisdiction.</h2>
  <p>We may update these terms by posting a revised version on this page. Continued use after changes means you accept them. These terms are governed by the laws applicable in India, without affecting mandatory consumer protections in your place of residence.</p>
</article>

<article>
  <span class="mono eyebrow">09 / CONTACT</span>
  <h2>Questions about these terms.</h2>
  <p>Questions about these terms can be sent to <a href="mailto:${SITE.email}">${SITE.email}</a> or through our <a href="/contact/">contact page</a>.</p>
</article>
`,
  },

  contact: {
    path: '/contact/',
    nav: 'Contact',
    eyebrow: 'CONTACT / GET IN TOUCH',
    title: 'Corrections, removals and feedback.',
    pageTitle: 'Contact Briefline — Corrections & Feedback',
    description:
      'Contact Briefline to report a wrong excerpt, request removal of an item, flag a broken link, or send feedback about the daily news briefing.',
    dek: 'One inbox handles everything: corrections, publisher removal requests, broken links and general feedback. Email is the fastest way to reach us.',
    body: `
<article>
  <span class="mono eyebrow">01 / EMAIL US</span>
  <h2>One inbox handles everything.</h2>
  <p>Briefline is a small, text-first service, so we do not run a phone line or live chat. Email is the fastest way to reach us, and we usually reply within a few working days.</p>
  <div class="contact-card">
    <div>
      <span class="mono eyebrow">EMAIL ADDRESS</span>
      <a class="contact-email" href="mailto:${SITE.email}">${SITE.email}</a>
      <p>Include the headline, the Briefline page and the original article link so we can find exactly what you are referring to.</p>
    </div>
    <a class="button primary" href="mailto:${SITE.email}?subject=Briefline%20feedback">Write to us ${'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h10v10"></path><path d="M7 17 17 7"></path></svg>'}</a>
  </div>
</article>

<article>
  <span class="mono eyebrow">02 / WHAT TO WRITE ABOUT</span>
  <h2>Useful reasons to get in touch.</h2>
  <ul class="contact-list">
    <li><strong>Report a correction.</strong> If an excerpt is truncated badly, a headline is garbled, or a category is clearly wrong, send the item’s headline and link. We will check the publisher’s feed and fix or remove the entry.</li>
    <li><strong>Publisher removal requests.</strong> If you are a publisher or an authorised representative and want an item removed from Briefline, email us from a domain associated with the publication where possible. Include the link on Briefline or the original article URL. We action verified requests promptly.</li>
    <li><strong>Broken links.</strong> If a “Read at” link leads to a missing page, paywall error or unrelated article, tell us the Briefline page and headline. We remove links that no longer resolve to the intended reporting.</li>
    <li><strong>Advertising and partnerships.</strong> Display advertising on Briefline is served through Google AdSense. We do not sell sponsored stories, paid placements or links inside the briefing.</li>
    <li><strong>News tips and story submissions.</strong> Briefline does not accept anonymous tips or publish submitted articles. The briefing is built only from the public feeds of established publishers, so the best way to flag a story is to share the original publisher’s report.</li>
  </ul>
</article>

<article>
  <span class="mono eyebrow">03 / HOW WE HANDLE IT</span>
  <h2>Checked against the source.</h2>
  <p>Corrections are checked against the publisher’s feed and, where needed, the original article. We fix or remove entries where appropriate and keep a record of the request. For the full rulebook, read our <a href="/standards/">editorial standards</a>; for data handling, read our <a href="/privacy/">privacy policy</a>.</p>
</article>
`,
  },
};
