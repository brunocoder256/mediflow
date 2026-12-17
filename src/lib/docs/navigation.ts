// Central documentation content model.
//
// Phase 1 intentionally ships the documentation *foundation*: the category
// structure, routing metadata and search index. Detailed articles are added
// here in later phases — this file is the single source of truth so navigation,
// breadcrumbs, search and future article pages never drift apart.

export type DocIconKey =
  | "rocket"
  | "package"
  | "shopping-cart"
  | "truck"
  | "rotate-ccw"
  | "bar-chart"
  | "users"
  | "wifi-off"
  | "life-buoy"
  | "info";

export interface DocCategory {
  /** URL segment under /docs */
  slug: string;
  title: string;
  description: string;
  icon: DocIconKey;
  /** Display + navigation order */
  order: number;
  /** Search synonyms that are safe, non-fabricated terms */
  keywords: string[];
}

export interface DocSection {
  /** Anchor id, used by the future table of contents */
  id: string;
  heading: string;
  paragraphs: string[];
}

export interface DocArticle {
  /** URL segment under /docs/{category} */
  slug: string;
  /** Parent category slug */
  category: string;
  title: string;
  description: string;
  /** Ordering within the category */
  order: number;
  keywords?: string[];
  /** Article body — structured so a table of contents can be derived */
  sections: DocSection[];
  /** Slugs of related articles (may span categories) */
  related?: string[];
  /** ISO date, displayed when an article is published */
  updatedAt?: string;
}

export const DOCS_HOME = {
  slug: "",
  title: "Documentation",
  description:
    "Guides, feature explanations and answers to help you run your pharmacy with MediFlow IQ.",
  href: "/docs",
} as const;

export function docsCategoryHref(slug: string): string {
  return `/docs/${slug}`;
}

export function docsArticleHref(categorySlug: string, articleSlug: string): string {
  return `/docs/${categorySlug}/${articleSlug}`;
}

export const DOC_CATEGORIES: DocCategory[] = [
  {
    slug: "about-mediflow-iq",
    title: "About MediFlow IQ",
    description:
      "Learn about MediFlow IQ, its founder, vision, technology and product principles.",
    icon: "info",
    order: 0,
    keywords: ["about", "founder", "Ewo Bruno", "vision", "mission", "technology", "MediFlow IQ"],
  },
  {
    slug: "getting-started",
    title: "Getting Started",
    description:
      "Learn the basics of MediFlow IQ, account setup and navigating the application.",
    icon: "rocket",
    order: 1,
    keywords: ["account", "setup", "onboarding", "navigation", "sign in", "login", "basics"],
  },
  {
    slug: "products-inventory",
    title: "Products & Inventory",
    description:
      "Understand product management, stock records, batches and inventory operations.",
    icon: "package",
    order: 2,
    keywords: ["products", "stock", "batches", "expiry", "inventory", "quantities"],
  },
  {
    slug: "point-of-sale",
    title: "Point of Sale",
    description: "Learn about sales workflows, transactions and receipts.",
    icon: "shopping-cart",
    order: 3,
    keywords: ["sales", "pos", "checkout", "transactions", "receipts", "payments"],
  },
  {
    slug: "purchases-suppliers",
    title: "Purchases & Suppliers",
    description:
      "Understand purchasing, stock receiving and supplier management.",
    icon: "truck",
    order: 4,
    keywords: ["purchases", "suppliers", "receiving", "orders", "stock in"],
  },
  {
    slug: "returns",
    title: "Returns Management",
    description: "Learn how returns are recorded and managed.",
    icon: "rotate-ccw",
    order: 5,
    keywords: ["returns", "refunds", "purchase returns", "credit notes"],
  },
  {
    slug: "reports",
    title: "Reports & Business Intelligence",
    description:
      "Explore business reports, sales analysis and inventory insights.",
    icon: "bar-chart",
    order: 6,
    keywords: ["reports", "analytics", "sales reports", "inventory reports", "insights"],
  },
  {
    slug: "users-roles",
    title: "Users & Roles",
    description:
      "Understand user accounts, roles, permissions and team access.",
    icon: "users",
    order: 7,
    keywords: ["users", "roles", "permissions", "access", "team", "accounts"],
  },
  {
    slug: "offline-sync",
    title: "Offline & Sync",
    description:
      "Learn how MediFlow IQ handles offline work and data synchronization.",
    icon: "wifi-off",
    order: 8,
    keywords: ["offline", "sync", "synchronization", "connectivity", "queued sales"],
  },
  {
    slug: "help-support",
    title: "Help & Support",
    description:
      "Find guidance, troubleshooting help and ways to contact the support team.",
    icon: "life-buoy",
    order: 9,
    keywords: ["help", "support", "troubleshooting", "contact", "assistance"],
  },
];

// Published guides. Routes, search, breadcrumbs and adjacent navigation are
// derived from this list, so new articles only need to be added here.

export const DOC_ARTICLES: DocArticle[] = [
  {
    slug: "create-your-account",
    category: "getting-started",
    title: "Create Your MediFlow IQ Account",
    description:
      "Learn how to submit an account registration and what to expect during approval.",
    order: 1,
    updatedAt: "2026-12-14",
    keywords: ["create account", "registration", "approval", "sign up"],
    sections: [
      {
        id: "registration",
        heading: "Submit an account registration",
        paragraphs: [
          "To begin, use the Create Account page to provide the pharmacy or drug-shop details requested by MediFlow IQ. The information submitted helps the team set up and review the account.",
          "MediFlow IQ uses an account registration and approval process rather than automatic account activation.",
        ],
      },
      {
        id: "approval",
        heading: "Account approval",
        paragraphs: [
          "After registration, the MediFlow IQ team verifies the account and confirms the applicable monthly payment before approval.",
          "Once the account is approved, authorized team members can sign in and begin setting up the pharmacy's products, users and opening stock.",
        ],
      },
    ],
    related: ["sign-in-and-access", "set-up-your-pharmacy"],
  },
  {
    slug: "sign-in-and-access",
    category: "getting-started",
    title: "Sign In and Access MediFlow IQ",
    description:
      "Understand how approved users sign in and how roles control access to MediFlow IQ.",
    order: 2,
    updatedAt: "2026-12-14",
    keywords: ["sign in", "login", "access", "roles", "permissions"],
    sections: [
      {
        id: "sign-in",
        heading: "Sign in",
        paragraphs: [
          "Approved users sign in through the MediFlow IQ sign-in page using the account credentials created for them.",
          "If an account is pending approval or is not active, use the account registration and support channels shown on the public website.",
        ],
      },
      {
        id: "access",
        heading: "Access based on role",
        paragraphs: [
          "MediFlow IQ uses roles and permissions to control what team members can see and change. Available pages and actions can differ according to the signed-in user's assigned access.",
          "If a feature isn't available, an account administrator or the MediFlow IQ support team can check the account role or setup with you.",
        ],
      },
    ],
    related: ["create-your-account", "set-up-your-pharmacy"],
  },
  {
    slug: "set-up-your-pharmacy",
    category: "getting-started",
    title: "Set Up Your Pharmacy",
    description:
      "A practical overview of the initial pharmacy setup steps after account approval.",
    order: 3,
    updatedAt: "2026-12-14",
    keywords: ["pharmacy setup", "opening stock", "products", "users", "branches"],
    sections: [
      {
        id: "initial-setup",
        heading: "Start with the account configuration",
        paragraphs: [
          "After approval, begin by reviewing the pharmacy details and account settings that apply to your organization.",
          "Set up team accounts and permissions with only the access each employee needs, then review the products, stock and branches that will be used in daily operations.",
        ],
      },
      {
        id: "opening-data",
        heading: "Prepare products and opening stock",
        paragraphs: [
          "Add the products and related inventory details your pharmacy will manage. Where applicable, include batches and expiry information so stock movements can be recorded accurately.",
          "Review initial stock and configuration carefully before using the system for live transactions. Ask the MediFlow IQ team for help if you are unsure how a workflow applies to your account.",
        ],
      },
    ],
    related: ["create-your-account", "sign-in-and-access"],
  },
  {
    slug: "about-mediflow-iq",
    category: "about-mediflow-iq",
    title: "About MediFlow IQ",
    description:
      "Learn what MediFlow IQ is, who it is designed for, and the pharmacy management problems it aims to help solve.",
    order: 1,
    updatedAt: "2026-12-14",
    keywords: ["about MediFlow IQ", "pharmacy software", "drug shop software", "what is MediFlow IQ"],
    sections: [
      {
        id: "what-is-mediflow-iq",
        heading: "What MediFlow IQ is",
        paragraphs: [
          "MediFlow IQ is a pharmacy and drug-shop management software built to help teams run daily operations from one connected system. It brings together sales at the counter, product and inventory records, purchasing and supplier tracking, cash and expense records, customer information where used, and business reporting.",
          "The product is used in a web browser and can also be installed as an app on supported devices. It is designed for practical day-to-day work in pharmacies and drug shops, including situations where internet connectivity is unreliable.",
        ],
      },
      {
        id: "who-it-is-for",
        heading: "Who it is designed for",
        paragraphs: [
          "MediFlow IQ is designed for pharmacy owners, pharmacists, managers, cashiers, inventory staff, accountants, and other team members who need clear operational records. What each person sees depends on their role and permissions set by the organization.",
          "It fits community pharmacies and drug shops that handle medicines and related products, track stock (including batches and expiry where applicable), record purchases, process sales, manage returns in supported workflows, and review performance through reports.",
        ],
      },
      {
        id: "problems-it-aims-to-address",
        heading: "Problems it aims to address",
        paragraphs: [
          "Many pharmacy businesses still rely on paper, spreadsheets, or disconnected tools. That can make it hard to know what is in stock, which batches are expiring, what was sold, what was purchased, and how cash and expenses relate to the business.",
          "MediFlow IQ aims to reduce that fragmentation by recording key activities in one place, helping teams work from consistent information, and making it easier to review history through reports and audit trails. It supports better day-to-day visibility, but it does not replace professional pharmacy judgment, regulatory advice, or legal requirements in your jurisdiction.",
        ],
      },
    ],
    related: ["meet-the-founder-ewo-bruno", "story-behind-mediflow-iq", "product-principles"],
  },
  {
    slug: "meet-the-founder-ewo-bruno",
    category: "about-mediflow-iq",
    title: "Meet the Founder: Ewo Bruno",
    description:
      "Learn about Ewo Bruno, founder and software engineer behind MediFlow IQ, and his role in designing and developing the platform.",
    order: 2,
    updatedAt: "2026-12-14",
    keywords: ["Ewo Bruno", "founder", "software engineer", "MediFlow IQ founder"],
    sections: [
      {
        id: "founder-introduction",
        heading: "Founder and software engineer",
        paragraphs: [
          "MediFlow IQ was created and developed by Ewo Bruno, who serves as the founder and software engineer behind the product.",
          "In that role, Ewo Bruno is responsible for designing and developing MediFlow IQ—shaping the product direction, building the software, and continuing to improve it based on real pharmacy operations needs.",
        ],
      },
      {
        id: "professional-presentation",
        heading: "Professional role",
        paragraphs: [
          "Ewo Bruno is presented here as the founder and software engineer of MediFlow IQ. This page does not list personal qualifications, educational background, years of experience, employment history, awards, or other biographical claims beyond what is confirmed.",
          "The focus is on the product and the role behind it: creating practical software to help pharmacies and drug shops manage operations more clearly and reliably.",
        ],
      },
    ],
    related: ["about-mediflow-iq", "story-behind-mediflow-iq", "vision-and-mission"],
  },
  {
    slug: "story-behind-mediflow-iq",
    category: "about-mediflow-iq",
    title: "The Story Behind MediFlow IQ",
    description:
      "Understand the purpose of MediFlow IQ, the role of technology in pharmacy management, and what is confirmed versus assumed.",
    order: 3,
    updatedAt: "2026-12-14",
    keywords: ["story", "purpose", "pharmacy technology", "MediFlow IQ story"],
    sections: [
      {
        id: "product-purpose",
        heading: "Purpose of the product",
        paragraphs: [
          "MediFlow IQ was built to help pharmacy and drug-shop teams manage important daily work in one place: selling to customers, tracking products and stock, recording purchases, handling supported returns, managing cash and expenses, and reviewing business performance.",
          "The goal is practical: make operational records clearer, reduce avoidable mistakes from disconnected tools, and support teams with software that fits how pharmacies actually run.",
        ],
      },
      {
        id: "importance-of-technology",
        heading: "Why technology matters in pharmacy management",
        paragraphs: [
          "Pharmacy operations involve time-sensitive products, inventory movement, pricing, payments, and accountability. Technology can help by keeping records consistent, improving visibility into stock and sales, supporting role-based access, and creating an audit trail for important changes.",
          "Good systems also help teams prepare for connectivity challenges. MediFlow IQ is built with offline-aware workflows so work can continue in supported situations and sync when the connection returns, while still treating the server as the source of truth for finalized records.",
        ],
      },
      {
        id: "confirmed-vs-assumptions",
        heading: "Confirmed facts and careful language",
        paragraphs: [
          "Confirmed: MediFlow IQ is created and developed by Ewo Bruno (founder and software engineer). The product is pharmacy and drug-shop management software focused on operational workflows described in this documentation.",
          "Any personal motivations, background stories, or biographical details beyond that are not stated here unless confirmed. This page avoids inventing personal achievements or circumstances.",
        ],
      },
    ],
    related: ["about-mediflow-iq", "meet-the-founder-ewo-bruno", "vision-and-mission"],
  },
  {
    slug: "vision-and-mission",
    category: "about-mediflow-iq",
    title: "Vision and Mission",
    description:
      "Proposed vision and mission statements for MediFlow IQ, based on the product’s actual purpose and presented clearly as proposed direction.",
    order: 4,
    updatedAt: "2026-12-14",
    keywords: ["vision", "mission", "MediFlow IQ vision", "MediFlow IQ mission"],
    sections: [
      {
        id: "how-to-read-these",
        heading: "How to read these statements",
        paragraphs: [
          "The statements below are proposed vision and mission statements developed from the product’s actual purpose (pharmacy and drug-shop management software). They are not presented as previously approved personal quotations from the founder.",
        ],
      },
      {
        id: "proposed-vision",
        heading: "Proposed vision",
        paragraphs: [
          "To be a trusted pharmacy operations platform that helps pharmacies and drug shops in Africa and beyond run with clarity, accuracy, and confidence—every day.",
        ],
      },
      {
        id: "proposed-mission",
        heading: "Proposed mission",
        paragraphs: [
          "To provide practical software that brings sales, inventory, purchasing, reporting, and team workflows together in one system, designed for real pharmacy conditions including offline work, while continuously improving based on how teams actually operate.",
        ],
      },
      {
        id: "grounded-in-the-product",
        heading: "Grounded in what the product does",
        paragraphs: [
          "These statements reflect capabilities and goals described throughout the documentation: operational record-keeping, inventory and sales workflows, purchasing and supplier records, reporting, role-based access, and resilient offline-aware behavior. They do not claim outcomes that the software alone cannot guarantee without proper use, training, and local compliance.",
        ],
      },
    ],
    related: ["story-behind-mediflow-iq", "product-principles", "about-mediflow-iq"],
  },
  {
    slug: "technology-and-innovation",
    category: "about-mediflow-iq",
    title: "Technology and Innovation",
    description:
      "A high-level look at the technologies and architecture used by MediFlow IQ, explained for non-technical readers without exposing sensitive details.",
    order: 5,
    updatedAt: "2026-12-14",
    keywords: ["technology", "architecture", "innovation", "MediFlow IQ tech stack"],
    sections: [
      {
        id: "overview",
        heading: "Technology overview (high level)",
        paragraphs: [
          "MediFlow IQ is built as a modern web application. The user interface is built with Next.js and React, using TypeScript for safer, more maintainable code. Styling uses Tailwind CSS for a consistent, responsive experience across desktop and mobile browsers.",
          "The application is designed to feel fast in day-to-day use and to support installation as a Progressive Web App (PWA) on supported devices, so teams can access it like an app while still working from the web.",
        ],
      },
      {
        id: "data-and-backend",
        heading: "Data, authentication, and backend services",
        paragraphs: [
          "MediFlow IQ uses Supabase for backend services, including authentication, database storage, and secure data access rules enforced on the server side. This helps keep organization data separated and access controlled according to roles and permissions.",
          "Business rules that affect inventory, sales, and other critical workflows are implemented carefully on the server/database side to reduce errors such as double-processing and to keep records consistent.",
        ],
      },
      {
        id: "offline-and-sync",
        heading: "Offline support and synchronization",
        paragraphs: [
          "To support pharmacies with unreliable internet, MediFlow IQ includes offline-aware behavior. When the connection is unavailable, certain actions can be queued locally and synchronized later. The system is designed to avoid duplicate submissions where possible and to treat the server as the final source of truth once data is synced.",
          "Users should still verify final status in the app after reconnecting, especially for sales and inventory changes, because some actions may require connectivity or may be rejected during sync if business rules are not satisfied.",
        ],
      },
      {
        id: "innovation-principles",
        heading: "Innovation approach",
        paragraphs: [
          "Innovation in MediFlow IQ focuses on practical improvements: reducing manual work, improving accuracy in stock and sales recording, supporting real-world constraints (like offline use), and continuously refining workflows based on feedback from pharmacy operations.",
          "This documentation does not expose sensitive implementation details (such as internal secrets, private endpoints beyond what is publicly documented, or security controls in detail). The goal here is to explain the approach at a level useful to non-technical readers.",
        ],
      },
    ],
    related: ["product-principles", "about-mediflow-iq"],
  },
  {
    slug: "product-principles",
    category: "about-mediflow-iq",
    title: "Product Principles",
    description:
      "Core principles behind MediFlow IQ: inventory accuracy, FEFO, reliable sales, data consistency, usability, and continuous improvement.",
    order: 6,
    updatedAt: "2026-12-14",
    keywords: ["principles", "inventory accuracy", "FEFO", "data consistency", "usability"],
    sections: [
      {
        id: "inventory-accuracy",
        heading: "Inventory accuracy",
        paragraphs: [
          "Accurate inventory records are essential for patient safety, cost control, and day-to-day operations. MediFlow IQ emphasizes recording stock movements clearly (purchases, sales, adjustments, transfers, and returns in supported workflows) so teams can understand what changed and why.",
        ],
      },
      {
        id: "fefo",
        heading: "FEFO inventory management",
        paragraphs: [
          "FEFO (First Expiry, First Out) helps reduce waste and supports safer dispensing by prioritizing items with earlier expiry dates where the workflow applies. MediFlow IQ includes inventory concepts and guides around batches and expiry to support FEFO-aware practices.",
        ],
      },
      {
        id: "reliable-sales",
        heading: "Reliable sales processing",
        paragraphs: [
          "Sales workflows are designed to be clear and auditable: items, quantities, prices, discounts (where allowed), payments, and receipts are recorded as part of the transaction flow. The system aims to reduce errors at the point of sale and to keep sales history available for review.",
        ],
      },
      {
        id: "data-consistency",
        heading: "Data consistency",
        paragraphs: [
          "Consistent data helps teams trust reports and make decisions. MediFlow IQ uses server-side rules and validation for critical operations to help prevent conflicts (for example, avoiding duplicate processing where protections exist) and to keep related records aligned.",
        ],
      },
      {
        id: "usability",
        heading: "Usability",
        paragraphs: [
          "The product is designed to be understandable for pharmacy teams, not only technical users. Clear navigation, practical workflows, and documentation help staff learn the system and use it confidently in daily operations.",
        ],
      },
      {
        id: "continuous-improvement",
        heading: "Continuous improvement",
        paragraphs: [
          "MediFlow IQ is improved over time based on real operational needs. Some features described in the product may evolve; documentation aims to reflect what is implemented and to be clear when something is planned or varies by configuration.",
        ],
      },
    ],
    related: ["about-mediflow-iq", "technology-and-innovation", "understanding-product-batches"],
  },

];

export function getDocCategory(slug: string): DocCategory | undefined {
  return DOC_CATEGORIES.find((category) => category.slug === slug);
}

export function getArticlesForCategory(categorySlug: string): DocArticle[] {
  return DOC_ARTICLES.filter((article) => article.category === categorySlug).sort(
    (a, b) => a.order - b.order,
  );
}

export function getDocArticle(
  categorySlug: string,
  articleSlug: string,
): DocArticle | undefined {
  return DOC_ARTICLES.find(
    (article) => article.category === categorySlug && article.slug === articleSlug,
  );
}

export function getAdjacentArticles(
  categorySlug: string,
  articleSlug: string,
): { previous?: DocArticle; next?: DocArticle } {
  const articles = getArticlesForCategory(categorySlug);
  const index = articles.findIndex((article) => article.slug === articleSlug);
  return {
    previous: index > 0 ? articles[index - 1] : undefined,
    next: index >= 0 && index < articles.length - 1 ? articles[index + 1] : undefined,
  };
}

export function getRelatedArticles(article: DocArticle): DocArticle[] {
  if (!article.related?.length) return [];
  return article.related
    .map((slug) => DOC_ARTICLES.find((candidate) => candidate.slug === slug))
    .filter((candidate): candidate is DocArticle => Boolean(candidate));
}

export interface DocSearchResult {
  type: "category" | "article";
  title: string;
  description: string;
  href: string;
  categoryTitle?: string;
}

interface SearchableEntry {
  entry: DocSearchResult;
  order: number;
  haystack: string;
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

// Lightweight in-memory search over the available documentation index. It never
// invents results: only categories and published articles can match, and the UI
// explains the empty state when an article has not been written yet.
export function searchDocs(query: string): DocSearchResult[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const entries: SearchableEntry[] = [
    ...DOC_CATEGORIES.map((category) => ({
      order: category.order,
      entry: {
        type: "category" as const,
        title: category.title,
        description: category.description,
        href: docsCategoryHref(category.slug),
      },
      haystack: [category.title, category.description, ...category.keywords]
        .join(" ")
        .toLowerCase(),
    })),
    ...DOC_ARTICLES.map((article) => {
      const category = getDocCategory(article.category);
      return {
        order: article.order,
        entry: {
          type: "article" as const,
          title: article.title,
          description: article.description,
          href: docsArticleHref(article.category, article.slug),
          categoryTitle: category?.title,
        },
        haystack: [
          article.title,
          article.description,
          ...(article.keywords ?? []),
          category?.title ?? "",
        ]
          .join(" ")
          .toLowerCase(),
      };
    }),
  ];

  return entries
    .map(({ entry, order, haystack }) => {
      const matches = tokens.filter((token) => haystack.includes(token)).length;
      return { entry, order, matches };
    })
    .filter(({ matches }) => matches > 0)
    .sort((a, b) => b.matches - a.matches || a.order - b.order)
    .map(({ entry }) => entry);
}
