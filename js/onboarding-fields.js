/* The questions on the onboarding form (onboarding.html). The admin page uses the same list to show the answers.
   Types: text, area (long text), select, date, file (uploads, with a "kind" to group them). Edit freely. */
window.ONBOARDING = [
  { title: "Your business", fields: [
    { k: "biz_name", label: "Business name", type: "text" },
    { k: "sells", label: "What do you sell?", type: "area" },
    { k: "customers", label: "Who are your customers?", type: "area", hint: "Age, where they live, what they care about, how they find you now." },
    { k: "different", label: "What makes you different from your competitors?", type: "area" },
    { k: "likes", label: "Sites you like, and what you like about them", type: "area", hint: "Links to competitors or any site whose look or feel you like." },
  ] },
  { title: "Your brand", fields: [
    { k: "logo", label: "Do you have a logo?", type: "select", options: ["Yes, I'll upload it below", "Yes, but it needs a refresh", "No, please create one"] },
    { k: "logo_files", label: "Logo and brand files", type: "file", kind: "logo", hint: "PNG, PDF or a zip of your brand kit. Up to 25 MB each." },
    { k: "colours", label: "Brand colours", type: "text", hint: "Hex codes if you have them, like #0E1013." },
    { k: "fonts", label: "Fonts you use, if any", type: "text" },
    { k: "feel", label: "Three words for how your brand should feel", type: "text", hint: "For example: premium, calm, scientific." },
  ] },
  { title: "Your products", fields: [
    { k: "product_count", label: "Roughly how many products?", type: "text" },
    { k: "product_files", label: "Product list", type: "file", kind: "products", hint: "A spreadsheet (CSV or Excel) or an export from your current store: names, prices, sizes, descriptions." },
    { k: "photos", label: "Product photos", type: "select", options: ["I have photos ready", "I need photos made (AI images or a photo shoot)", "Some of each"] },
    { k: "photo_files", label: "Product photos", type: "file", kind: "photos", hint: "Upload a few here, or share a link below for larger sets." },
    { k: "photo_link", label: "Link to more photos", type: "text", hint: "Google Drive, Dropbox or WeTransfer." },
  ] },
  { title: "Pages and content", fields: [
    { k: "pages", label: "Pages you need", type: "area", hint: "For example: About, FAQ, Wholesale, Contact, Blog." },
    { k: "copy", label: "Who's writing the text?", type: "select", options: ["I'll write it", "Please write it for me", "A mix"] },
    { k: "policies", label: "Shipping, returns and privacy policies", type: "select", options: ["I have them", "I need help with them"] },
  ] },
  { title: "Accounts", note: "Please don't put any passwords here. We'll send you simple steps to add us as a staff member or collaborator on each account, so you never have to share a password.", fields: [
    { k: "domain", label: "Your domain name, and where it's registered", type: "text", hint: "For example: yourbrand.com at GoDaddy. Leave empty if you need one." },
    { k: "platform", label: "Do you already have a Shopify (or other store) account?", type: "select", options: ["Yes", "No, please help me set one up", "Not sure"] },
    { k: "tools", label: "Other tools you use", type: "area", hint: "Email marketing, shipping apps, 3PL or warehouse, accounting, reviews." },
  ] },
  { title: "Launch", fields: [
    { k: "launch_date", label: "Ideal launch date", type: "date" },
    { k: "launch_why", label: "Is anything driving that date?", type: "text", hint: "A product launch, an event, a sale…" },
    { k: "other", label: "Anything else we should know?", type: "area" },
  ] },
];
