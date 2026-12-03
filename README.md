# PostSearchLabs AI visibility audit: ads landing page (not indexed)

A single page for ad traffic, kept apart from postsearchlabs.com. It is served by GitHub Pages from this repo, so it lives on its own address, not on the main domain. The logo and footer link back to the main website.

Everything is in `index.html`. The page is `noindex`, so Google won't list it next to the main site.

## Settings to fill in

All settings are in the `CONFIG` block at the top of the `<script>` near the end of `index.html`:

| Setting | What to put |
|---|---|
| `VIDEO_URL` | Your 3–4 minute video: a YouTube link (unlisted is fine), a Vimeo link, or a direct `.mp4` link. The player loads only when someone presses play, so the page stays fast. |
| `VIDEO_POSTER` | Optional cover image. YouTube links get their thumbnail automatically. |
| `PAYMENT_URL` | Optional backup payment link, used only when Razorpay Checkout is not set up (see Payments). |
| `META_PIXEL_ID` | Meta (Facebook/Instagram) Pixel ID. |
| `GOOGLE_TAG_ID` | Google Ads `AW-…` or GA4 `G-…` ID. |
| `GOOGLE_ADS_LEAD_LABEL`, `GOOGLE_ADS_PURCHASE_LABEL` | Google Ads conversion labels for the form and the payment. |


## Payments (Razorpay Checkout)

The Razorpay payment window opens on this page: UPI QR on desktop, GPay / PhonePe / UPI apps on phones, cards and netbanking.

- The Supabase Edge Function `audit-checkout` (source in `supabase/functions/audit-checkout/index.ts`) saves the order, creates the Razorpay order, and checks Razorpay's signature after payment before marking the order `paid`.
- The Razorpay keys are Supabase secrets (Supabase → Edge Functions → Secrets): `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. Never put the key secret in `index.html`. Use test keys (`rzp_test_…`) first, then swap in live keys (`rzp_live_…`) after Razorpay activates the account.
- Optional backup: in Razorpay → Webhooks, add `https://jbthimqagqthsoraffyl.supabase.co/functions/v1/audit-checkout` with the events `payment.captured` and `order.paid`, and save its secret as `RAZORPAY_WEBHOOK_SECRET`. Then an order is marked paid even if the buyer closes the tab right after paying.
- Without the keys, the form still saves the order and tells the visitor you'll send the payment link on WhatsApp.

## Flow and tracking

1. Visitor enters their website (in the hero box or in step one of the form), then their details in step two → the order is saved to Supabase → `Lead` event. Reaching step two sends a `FormStep` event.
2. The Razorpay payment window opens → `InitiateCheckout` event.
3. Payment succeeds and is verified → order marked `paid` → thank-you message → `Purchase` event (once per visit).

UTM tags, `gclid` and `fbclid` from the ad link are saved with each order.

## Where orders go

Supabase project **agencyos** → Table editor → **audit_orders**. Each new order starts as `pending_payment` and becomes `paid` automatically after a verified Razorpay payment. Change it to `delivered` once the report is sent. New orders are also copied to the Google Sheet "PostSeachLabs Landing page Funnel Leads" (tab Leads) by a database trigger.

The key in `index.html` is Supabase's public publishable key. It can only add a new order; it cannot read, change or delete anything.

## Domain
The page is served at https://audit.postsearchlabs.com (the `CNAME` file in this repo, plus Settings > Pages > Custom domain). DNS lives at GoDaddy: a CNAME record `audit` pointing to `buildwithayanc-png.github.io`. The old github.io address redirects here.
