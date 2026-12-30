export type StudioCategoryId =
  | 'all'
  | 'sales_lead_gen'
  | 'freelancing_proposals'
  | 'digital_marketing'
  | 'website_development'
  | 'business_outreach'
  | 'follow_up'
  | 'customer_support'
  | 'ecommerce_shopping'
  | 'order_management'
  | 'shipping_delivery'
  | 'cart_recovery'
  | 'marketing_promotions'
  | 'payment_refund'
  | 'customer_engagement'
  | 'upsell_cross_sell'
  | 'product_inventory'
  | 'real_estate'
  | 'healthcare'
  | 'education'
  | 'recruitment_jobs'
  | 'appointments_booking'
  | 'business_partnerships'
  | 'events_invitations'
  | 'personal_occasions';

export type StudioDesignStyle =
  | 'proposal'
  | 'product_showcase'
  | 'promotional'
  | 'order_notification'
  | 'abandoned_cart'
  | 'shipping_delivery'
  | 'customer_engagement'
  | 'product_recommendation'
  | 'seasonal_festival'
  | 'minimalist';

export type StudioLanguage = 'en' | 'roman_ur' | 'ur' | 'ar';

export type StudioMessageType = 'media_text' | 'text_only' | 'interactive' | 'proposal' | 'notification';

export type StudioMediaFormat =
  | 'Image + Text'
  | 'Product Image + Description'
  | 'Promotional Banner + Text'
  | 'Multiple Product Cards'
  | 'Website Preview + Proposal'
  | 'Portfolio Image + Proposal'
  | 'Service Illustration + Text'
  | 'Order Summary + Image'
  | 'Delivery Tracking + Timeline'
  | 'Text Only'
  | 'Image Header + Message + Buttons';

export type StudioHeaderType = 'none' | 'text' | 'image' | 'video' | 'document';

export type StudioApiClassification = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';

export type StudioApiStatus =
  | 'not_submitted'
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'paused';

export type StudioMediaAssetKey =
  | 'web_proposal'
  | 'ecommerce_fashion'
  | 'electronics_product'
  | 'digital_marketing'
  | 'shipping_delivery'
  | 'seasonal_promo'
  | 'none';

export type StudioVisualVariant =
  | 'website_mockup'
  | 'before_after'
  | 'seo_card'
  | 'ads_card'
  | 'social_grid'
  | 'portfolio'
  | 'service_features'
  | 'agency_intro'
  | 'product_hero'
  | 'flash_sale'
  | 'seasonal_banner'
  | 'vip_offer'
  | 'limited_stock'
  | 'order_receipt'
  | 'cod_verify'
  | 'order_preparing'
  | 'shipping_transit'
  | 'out_for_delivery'
  | 'delivered_card'
  | 'delivery_failed'
  | 'order_cancelled'
  | 'abandoned_cart'
  | 'cart_coupon'
  | 'payment_recovery'
  | 'payment_received'
  | 'refund_initiated'
  | 'refund_completed'
  | 'review_stars'
  | 'loyalty_rewards'
  | 'multi_product'
  | 'bundle_pair'
  | 'reorder_card'
  | 'back_in_stock'
  | 'price_drop'
  | 'minimal_bubble';

export interface StudioLocalizedContent {
  headerText?: string;
  body: string;
  footer?: string;
  buttons?: StudioButton[];
}

export interface StudioButton {
  id: string;
  label: string;
  type: 'url' | 'quick_reply' | 'phone';
  value?: string;
}

export interface StudioTemplate {
  id: string;
  number?: number;
  name: string;
  slug: string;
  category: Exclude<StudioCategoryId, 'all'>;
  additionalCategories?: Array<Exclude<StudioCategoryId, 'all'>>;
  subcategory: string;
  description: string;
  defaultLanguage: StudioLanguage;
  language: StudioLanguage;
  variants: Partial<Record<StudioLanguage, StudioLocalizedContent>>;
  messageType: StudioMessageType;
  headerType: StudioHeaderType;
  mediaFormat: StudioMediaFormat;
  designStyle: StudioDesignStyle;
  visualVariant: StudioVisualVariant;
  mediaAssetKey: StudioMediaAssetKey;
  customMediaUrl?: string;
  visualMeta?: {
    eyebrow?: string;
    headline?: string;
    subline?: string;
    priceOriginal?: string;
    priceSale?: string;
    badgeText?: string;
    metricsLabel?: string;
    metrics?: Array<{ label: string; value: string }>;
  };
  variables: string[];
  sampleData: Record<string, string>;
  buttons: StudioButton[];
  tags: string[];
  isFavorite: boolean;
  usageCount: number;
  lastUsedAt?: string;
  createdAt: string;
  updatedAt: string;
  source: 'builtin' | 'user';
  isDraft?: boolean;
  isArchived?: boolean;
  apiClassification: StudioApiClassification;
  apiStatus: StudioApiStatus;
  apiRejectionReason?: string;
  whatsappTemplateId?: string;
}

export interface StudioCategoryMeta {
  id: StudioCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  iconName: string;
}
