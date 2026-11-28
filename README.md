# PostSearchLabs ₹99 AI Visibility Audit: ads landing page

A single page for ad traffic, kept apart from postsearchlabs.com. It is served by GitHub Pages from this repo, so it lives on its own address, not on the main domain. The logo and footer link back to the main website.

Everything is in `index.html`. The page is `noindex`, so Google won't list it next to the main site.

## Settings to fill in

All settings are in the `CONFIG` block at the top of the `<script>` near the end of `index.html`:

| Setting | What to put |
|---|---|
| `VIDEO_URL` | Your 3–4 minute video: a YouTube link (unlisted is fine), a Vimeo link, or a direct `.mp4` link. The player loads only when someone presses play, so the page stays fast. |
| `VIDEO_POSTER` | Optional cover image. YouTube links get their thumbnail automatically. |
| `PAYMENT_URL` | Your ₹99 payment link (Razorpay Payment Page, Cashfree, Instamojo…). In the gateway, set the redirect after a successful payment to `https://audit.postsearchlabs.com/?paid=1`. |
| `META_PIXEL_ID` | Meta (Facebook/Instagram) Pixel ID. |
| `GOOGLE_TAG_ID` | Google Ads `AW-…` or GA4 `G-…` ID. |
| `GOOGLE_ADS_LEAD_LABEL`, `GOOGLE_ADS_PURCHASE_LABEL` | Google Ads conversion labels for the form and the payment. |

While `PAYMENT_URL` is empty, the form still saves the order and tells the visitor you'll send the payment link on WhatsApp.

## Flow and tracking

1. Visitor fills the form → the order is saved to Supabase → `Lead` event.
2. Page sends them to `PAYMENT_URL` → `InitiateCheckout` event.
3. Gateway sends them back to `…?paid=1` → thank-you message → `Purchase` event (₹99, once per visit).

UTM tags, `gclid` and `fbclid` from the ad link are saved with each order.

## Where orders go

Supabase project **agencyos** → Table editor → **audit_orders**. Each new order has `status = pending_payment`. Check the payment in your gateway dashboard (match on email or phone), then change the status to `paid`, and to `delivered` once the report is sent.

The key in `index.html` is Supabase's public publishable key. It can only add a new order; it cannot read, change or delete anything.

## Domain
The page is served at https://audit.postsearchlabs.com (the `CNAME` file in this repo, plus Settings > Pages > Custom domain). DNS lives at GoDaddy: a CNAME record `audit` pointing to `buildwithayanc-png.github.io`. The old github.io address redirects here.
