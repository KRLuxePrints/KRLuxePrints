// Settings for the whole website, the client dashboard and the admin page. Everything here is safe to be public.
// Steps for each setting are in SETUP.md.
window.PORTAL = {
  brand: "KRWebWorks",

  // Supabase (Project settings → API). The anon key can only do what the database's row-level security allows.
  // While these are empty, the dashboard, quote, onboarding and review pages show examples, and forms don't save.
  supabaseUrl: "",      // e.g. "https://abcd1234.supabase.co"
  supabaseAnonKey: "",  // the "anon public" key

  // Where appointment requests go if Supabase isn't set up yet (opens the visitor's email app).
  studioEmail: "support@krwebwork.com",

  // Optional: your Cal.com or Calendly link, e.g. "https://cal.com/krwebwork/discovery".
  // When set, visitors can book straight into your calendar with real availability.
  bookingUrl: "",

  // The times offered in the built-in time picker, in your own time zone. Visitors see them in theirs.
  booking: { timezone: "America/New_York", days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", minutes: 30, noticeHours: 24, weeksAhead: 3 },

  // Reviews to show on the website, besides the ones clients send through review.html that you approve in admin.
  // Only add real reviews, with the client's permission. Format: { name: "Sam Lee", role: "Founder, Vyal", body: "…", rating: 5 }
  reviews: [],

  // Optional analytics. Nothing loads until a visitor accepts the cookie banner.
  ga4Id: "",        // Google Analytics 4 measurement ID, e.g. "G-ABC123XYZ"
  metaPixelId: "",  // Meta (Facebook and Instagram) Pixel ID, e.g. "123456789012345"
};
