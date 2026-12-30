import webProposalImg from '../assets/images/studio_web_proposal_1798510357346.jpg';
import ecommerceFashionImg from '../assets/images/studio_ecommerce_fashion_1798510357611.jpg';
import electronicsProductImg from '../assets/images/studio_electronics_product_1798510358649.jpg';
import digitalMarketingImg from '../assets/images/studio_digital_marketing_1798510359393.jpg';
import shippingDeliveryImg from '../assets/images/studio_shipping_delivery_1798510358146.jpg';
import seasonalPromoImg from '../assets/images/studio_seasonal_promo_1798510359142.jpg';
import type {
  StudioApiStatus,
  StudioCategoryMeta,
  StudioDesignStyle,
  StudioLanguage,
  StudioMediaAssetKey,
} from '../types/studioTemplate';

export const STUDIO_MEDIA_ASSETS: Record<
  Exclude<StudioMediaAssetKey, 'none'>,
  { src: string; label: string; alt: string }
> = {
  web_proposal: {
    src: webProposalImg,
    label: 'Website Mockup Desk',
    alt: 'Minimalist laptop displaying a modern corporate website layout on an agency desk',
  },
  ecommerce_fashion: {
    src: ecommerceFashionImg,
    label: 'Fashion Apparel Flatlay',
    alt: 'Folded neutral linen shirts and leather crossbody bag on pale travertine stone',
  },
  electronics_product: {
    src: electronicsProductImg,
    label: 'Electronics Studio Shot',
    alt: 'Matte black wireless headphones and smartwatch displayed on a concrete plinth',
  },
  digital_marketing: {
    src: digitalMarketingImg,
    label: 'Marketing Strategy Tablet',
    alt: 'Tablet displaying growth analytics charts alongside a strategy notebook on a wooden desk',
  },
  shipping_delivery: {
    src: shippingDeliveryImg,
    label: 'Parcel & Delivery Box',
    alt: 'Minimalist kraft shipping box sealed with matte green paper tape on concrete pedestal',
  },
  seasonal_promo: {
    src: seasonalPromoImg,
    label: 'Seasonal Gift Showcase',
    alt: 'Matte green gift box, amber glass bottle, and ceramic vessel on layered stone blocks',
  },
};

export const STUDIO_CATEGORIES: StudioCategoryMeta[] = [
  { id: 'all', label: 'All Templates', shortLabel: 'All', description: 'Complete marketplace collection', iconName: 'LayoutGrid' },
  { id: 'sales_lead_gen', label: 'Sales & Lead Generation', shortLabel: 'Sales & Leads', description: 'Introductions, offers, and conversion pitches', iconName: 'Target' },
  { id: 'freelancing_proposals', label: 'Freelancing & Agency Proposals', shortLabel: 'Freelancing', description: 'Client outreach and service proposals', iconName: 'Briefcase' },
  { id: 'digital_marketing', label: 'Digital Marketing', shortLabel: 'Marketing', description: 'SEO, Meta Ads, Google Ads, and social retainers', iconName: 'TrendingUp' },
  { id: 'website_development', label: 'Website Development', shortLabel: 'Web Dev', description: 'Redesigns, WordPress, Shopify, and audits', iconName: 'Globe' },
  { id: 'business_outreach', label: 'Business Outreach', shortLabel: 'Outreach', description: 'Warm introductions and agency partnerships', iconName: 'Mail' },
  { id: 'follow_up', label: 'Follow-up Messages', shortLabel: 'Follow-ups', description: 'Polite nudges, reminders, and re-engagement', iconName: 'Clock' },
  { id: 'customer_support', label: 'Customer Support', shortLabel: 'Support', description: 'Thank-you notes, assistance, and issue updates', iconName: 'Headphones' },
  { id: 'ecommerce_shopping', label: 'E-commerce & Online Shopping', shortLabel: 'E-commerce', description: 'Storefronts, collections, and shopping flows', iconName: 'ShoppingBag' },
  { id: 'order_management', label: 'Order Management', shortLabel: 'Orders', description: 'Confirmations, COD checks, and status updates', iconName: 'Receipt' },
  { id: 'shipping_delivery', label: 'Shipping & Delivery', shortLabel: 'Shipping', description: 'Tracking, dispatch, and delivery notifications', iconName: 'Truck' },
  { id: 'cart_recovery', label: 'Cart Recovery', shortLabel: 'Cart Recovery', description: 'Abandoned cart and checkout reminders', iconName: 'ShoppingCart' },
  { id: 'marketing_promotions', label: 'Marketing & Promotions', shortLabel: 'Promotions', description: 'Flash sales, seasonal offers, and VIP perks', iconName: 'Megaphone' },
  { id: 'payment_refund', label: 'Payment & Refund', shortLabel: 'Payments', description: 'Receipts, payment recovery, and refund updates', iconName: 'CreditCard' },
  { id: 'customer_engagement', label: 'Customer Engagement', shortLabel: 'Engagement', description: 'Reviews, feedback, and loyalty programs', iconName: 'Heart' },
  { id: 'upsell_cross_sell', label: 'Upselling & Cross-selling', shortLabel: 'Upsell', description: 'Recommendations, bundles, and reorders', iconName: 'Sparkles' },
  { id: 'product_inventory', label: 'Product & Inventory Updates', shortLabel: 'Inventory', description: 'Low stock, restock alerts, and price drops', iconName: 'Package' },
  { id: 'real_estate', label: 'Real Estate', shortLabel: 'Real Estate', description: 'Listings, viewing requests, and broker outreach', iconName: 'Building2' },
  { id: 'healthcare', label: 'Healthcare', shortLabel: 'Healthcare', description: 'Clinic follow-ups and appointment care', iconName: 'Stethoscope' },
  { id: 'education', label: 'Education', shortLabel: 'Education', description: 'Enrollments, reminders, and course launches', iconName: 'GraduationCap' },
  { id: 'recruitment_jobs', label: 'Recruitment & Jobs', shortLabel: 'Recruitment', description: 'Candidate outreach and interview updates', iconName: 'UserPlus' },
  { id: 'appointments_booking', label: 'Appointments & Booking', shortLabel: 'Bookings', description: 'Scheduling reminders and confirmations', iconName: 'CalendarCheck' },
  { id: 'business_partnerships', label: 'Business Partnerships', shortLabel: 'Partnerships', description: 'B2B collaborations and referral alliances', iconName: 'Handshake' },
  { id: 'events_invitations', label: 'Events & Invitations', shortLabel: 'Events', description: 'Webinars, launches, and seasonal invites', iconName: 'CalendarDays' },
  { id: 'personal_occasions', label: 'Personal & Special Occasions', shortLabel: 'Occasions', description: 'Thank-you greetings and VIP milestones', iconName: 'Gift' },
];

export const STUDIO_LANGUAGES: Array<{
  id: StudioLanguage;
  label: string;
  shortLabel: string;
  metaCode: string;
  dir: 'ltr' | 'rtl';
}> = [
  { id: 'en', label: 'English', shortLabel: 'EN', metaCode: 'en_US', dir: 'ltr' },
  { id: 'roman_ur', label: 'Roman Urdu', shortLabel: 'Roman UR', metaCode: 'ur', dir: 'ltr' },
  { id: 'ur', label: 'Urdu (اردو)', shortLabel: 'اردو', metaCode: 'ur', dir: 'rtl' },
  { id: 'ar', label: 'Arabic (العربية)', shortLabel: 'العربية', metaCode: 'ar', dir: 'rtl' },
];

export const STUDIO_DESIGN_STYLES: Record<
  StudioDesignStyle,
  { label: string; description: string }
> = {
  proposal: { label: 'Business Proposal', description: 'Editorial layout with mockups & portfolio CTA' },
  product_showcase: { label: 'Product Showcase', description: 'Large product visual with pricing & highlights' },
  promotional: { label: 'Promotional Campaign', description: 'Bold offer banner with discount callout' },
  order_notification: { label: 'Order Notification', description: 'Receipt card with order ID & payment state' },
  abandoned_cart: { label: 'Cart Recovery', description: 'Item reminder card with coupon & checkout CTA' },
  shipping_delivery: { label: 'Shipping & Delivery', description: 'Parcel tracking timeline & ETA summary' },
  customer_engagement: { label: 'Customer Engagement', description: 'Feedback, star ratings, and loyalty cards' },
  product_recommendation: { label: 'Recommendations', description: 'Multi-product gallery & reorder cards' },
  seasonal_festival: { label: 'Seasonal & Festive', description: 'Editorial campaign banner & launch card' },
  minimalist: { label: 'Modern Minimalist', description: 'Clean WhatsApp bubble with sharp CTA' },
};

export const STUDIO_API_STATUS_LABELS: Record<
  StudioApiStatus,
  { label: string; className: string }
> = {
  not_submitted: { label: 'Not Submitted', className: 'text-slate-600' },
  draft: { label: 'Draft', className: 'text-sky-700' },
  pending: { label: 'Pending Approval', className: 'text-amber-700' },
  approved: { label: 'Approved', className: 'text-[#0b5d44]' },
  rejected: { label: 'Rejected', className: 'text-red-700' },
  paused: { label: 'Paused', className: 'text-slate-600' },
};

export const STUDIO_VARIABLES: Array<{
  key: string;
  label: string;
  sample: string;
  crmField: string;
}> = [
  { key: 'customer_name', label: 'Customer Name', sample: 'Sarah Khan', crmField: 'contact.name' },
  { key: 'business_name', label: 'Business Name', sample: 'Northstar Studio', crmField: 'account.wabaName' },
  { key: 'company_name', label: 'Company Name', sample: 'Cedar & Loom', crmField: 'lead.company' },
  { key: 'product_name', label: 'Product Name', sample: 'Everyday Linen Shirt', crmField: 'product.title' },
  { key: 'product_image', label: 'Product Image URL', sample: 'product-linen.jpg', crmField: 'product.image' },
  { key: 'product_price', label: 'Product Price', sample: '$68.00', crmField: 'product.price' },
  { key: 'discount', label: 'Discount', sample: '25%', crmField: 'offer.discount' },
  { key: 'order_id', label: 'Order ID', sample: 'ORD-48291', crmField: 'order.id' },
  { key: 'order_date', label: 'Order Date', sample: 'Dec 28, 2026', crmField: 'order.date' },
  { key: 'tracking_number', label: 'Tracking Number', sample: 'TRK-9028417', crmField: 'shipment.tracking' },
  { key: 'delivery_date', label: 'Delivery Date', sample: 'Dec 31, 2026', crmField: 'shipment.eta' },
  { key: 'total_amount', label: 'Total Amount', sample: '$124.50', crmField: 'order.total' },
  { key: 'payment_status', label: 'Payment Status', sample: 'Paid', crmField: 'order.paymentStatus' },
  { key: 'refund_amount', label: 'Refund Amount', sample: '$42.00', crmField: 'refund.amount' },
  { key: 'website_url', label: 'Website URL', sample: 'cedarandloom.com', crmField: 'lead.website' },
  { key: 'portfolio_url', label: 'Portfolio URL', sample: 'northstar.studio/work', crmField: 'agency.portfolio' },
  { key: 'service_name', label: 'Service Name', sample: 'Website Redesign', crmField: 'proposal.service' },
  { key: 'coupon_code', label: 'Coupon Code', sample: 'SAVE25', crmField: 'offer.coupon' },
  { key: 'checkout_link', label: 'Checkout Link', sample: 'shop.example/c/482', crmField: 'cart.url' },
  { key: 'support_number', label: 'Support Number', sample: '+1 415 555 0199', crmField: 'account.phone' },
];

export const DEFAULT_SAMPLE_DATA: Record<string, string> = Object.fromEntries(
  STUDIO_VARIABLES.map((v) => [v.key, v.sample]),
);

export function interpolateStudioVariables(
  text: string,
  values: Record<string, string>,
): string {
  if (!text) return '';
  return text.replace(/\{\{([a-z0-9_]+)\}\}/gi, (match, key: string) => {
    const val = values[key];
    return val && val.trim().length > 0 ? val : match;
  });
}

export function extractStudioVariables(text: string): string[] {
  const matches = text.match(/\{\{([a-z0-9_]+)\}\}/gi) || [];
  return Array.from(new Set(matches.map((m) => m.replace(/[{}]/g, '').trim())));
}

export function getLanguageDir(lang: StudioLanguage): 'ltr' | 'rtl' {
  return lang === 'ur' || lang === 'ar' ? 'rtl' : 'ltr';
}
