import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  CreditCard,
  Globe,
  Image as ImageIcon,
  MessageSquare,
  Package,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Star,
  Tag,
  TrendingDown,
  TrendingUp,
  Truck,
  XCircle,
} from 'lucide-react';
import { STUDIO_MEDIA_ASSETS, interpolateStudioVariables } from '../../data/studioTemplatesMeta';
import type { StudioTemplate } from '../../types/studioTemplate';

interface TemplateVisualPreviewProps {
  template: StudioTemplate;
  sampleData?: Record<string, string>;
  compact?: boolean;
}

function SafePhoto({
  src,
  alt,
  className = '',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#edf2ef] text-[#607068] ${className}`}
      >
        <ImageIcon className="w-6 h-6 opacity-60" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function TemplateVisualPreview({
  template,
  sampleData,
  compact = true,
}: TemplateVisualPreviewProps) {
  const vars = sampleData || template.sampleData || {};
  const asset =
    template.mediaAssetKey && template.mediaAssetKey !== 'none'
      ? STUDIO_MEDIA_ASSETS[template.mediaAssetKey]
      : null;
  const imgSrc = template.customMediaUrl?.trim() || asset?.src || '';
  const imgAlt = asset?.alt || template.name;
  const meta = template.visualMeta || {};
  const headline = interpolateStudioVariables(meta.headline || template.name, vars);
  const subline = interpolateStudioVariables(meta.subline || '', vars);
  const badgeText = interpolateStudioVariables(meta.badgeText || '', vars);
  const priceSale = interpolateStudioVariables(meta.priceSale || vars.product_price || '$68', vars);
  const heightClass = compact ? 'h-[168px]' : 'h-[210px]';

  // 1. Before / After Website Redesign Comparison
  if (template.visualVariant === 'before_after') {
    return (
      <div className={`${heightClass} w-full bg-[#f1f5f3] relative overflow-hidden p-3 flex flex-col justify-between`}>
        <div className="flex items-center justify-between text-[10px] font-medium text-[#4e5d56]">
          <span>{meta.eyebrow || 'Website Redesign'}</span>
          <span className="font-mono text-[#0b5d44]">Illustrative preview</span>
        </div>
        <div className="grid grid-cols-11 gap-2 items-center flex-1 py-1.5">
          <div className="col-span-5 h-full rounded-lg bg-white/75 border border-[#d6ded9] p-2 flex flex-col justify-between">
            <div className="text-[9px] font-medium text-[#6c7c74]">Before</div>
            <div className="space-y-1">
              <div className="h-2 w-3/4 bg-[#cbd5d0] rounded-xs" />
              <div className="h-1.5 w-full bg-[#dde4e0] rounded-xs" />
              <div className="h-1.5 w-2/3 bg-[#dde4e0] rounded-xs" />
              <div className="h-5 w-full bg-[#e6ebe8] rounded-xs mt-1.5" />
            </div>
          </div>
          <div className="col-span-1 flex justify-center">
            <ArrowRight className="w-3.5 h-3.5 text-[#16a34a]" />
          </div>
          <div className="col-span-5 h-full rounded-lg overflow-hidden border border-[#b7e4c7] bg-white relative">
            <SafePhoto src={imgSrc || STUDIO_MEDIA_ASSETS.web_proposal.src} alt={imgAlt} className="w-full h-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-2 py-1 text-[9px] font-semibold text-white">
              After · Modern UX
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Website Browser + Mobile Mockup
  if (template.visualVariant === 'website_mockup' || template.visualVariant === 'portfolio') {
    return (
      <div className={`${heightClass} w-full bg-[#eef2f0] relative overflow-hidden p-3 flex items-end justify-center`}>
        <div className="w-full h-[132px] rounded-t-lg bg-white border border-[#d6ded9] overflow-hidden shadow-xs flex flex-col">
          <div className="h-4 px-2 bg-[#f5f7f6] border-b border-[#e2e8e4] flex items-center gap-1 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#cbd5d0]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#cbd5d0]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#cbd5d0]" />
            <span className="ml-2 text-[8px] font-mono text-[#6c7c74] truncate">
              {meta.eyebrow || 'Preview'}
            </span>
          </div>
          <div className="relative flex-1 overflow-hidden">
            <SafePhoto src={imgSrc || STUDIO_MEDIA_ASSETS.web_proposal.src} alt={imgAlt} className="w-full h-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent p-2.5">
              <div className="text-[11px] font-semibold text-white truncate">{headline}</div>
              {subline && <div className="text-[9.5px] text-white/85 truncate">{subline}</div>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. SEO / Ads Illustrative Performance Card
  if (template.visualVariant === 'seo_card' || template.visualVariant === 'ads_card') {
    const isSeo = template.visualVariant === 'seo_card';
    return (
      <div className={`${heightClass} w-full bg-[#f8faf9] p-3.5 flex flex-col justify-between border-b border-[#edf2ef]`}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#111816]">
            {isSeo ? (
              <TrendingUp className="w-3.5 h-3.5 text-[#16a34a]" />
            ) : (
              <Globe className="w-3.5 h-3.5 text-[#0b5d44]" />
            )}
            {meta.eyebrow || (isSeo ? 'SEO Growth' : 'Paid Campaigns')}
          </span>
          <span className="text-[9.5px] text-[#607068]">{meta.metricsLabel || 'Illustrative example'}</span>
        </div>
        <div className="flex items-end gap-1.5 h-16 px-1 pt-2">
          {[32, 44, 38, 56, 62, 74, 86, 94].map((h, i) => (
            <div
              key={i}
              className={`flex-1 rounded-t-xs ${
                i >= 6 ? 'bg-[#16a34a]' : i >= 4 ? 'bg-[#86efac]' : 'bg-[#d9e5de]'
              }`}
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-[#e2e8e4] text-[10px]">
          {(meta.metrics || [
            { label: 'Focus', value: isSeo ? 'Organic Search' : 'High-intent Ads' },
            { label: 'Cadence', value: 'Weekly Review' },
          ]).slice(0, 2).map((m) => (
            <div key={m.label}>
              <div className="text-[#6c7c74]">{m.label}</div>
              <div className="font-semibold text-[#111816] truncate">{m.value}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 4. Social Media Content Grid Mockup
  if (template.visualVariant === 'social_grid') {
    return (
      <div className={`${heightClass} w-full bg-[#f3f6f4] p-3 flex flex-col justify-between`}>
        <div className="flex items-center justify-between text-[10px] text-[#4e5d56] font-medium">
          <span>{meta.eyebrow || 'Content Grid'}</span>
          <span>{subline || 'Monthly plan'}</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 flex-1 mt-2">
          <div className="rounded-md overflow-hidden bg-white border border-[#e2e8e4]">
            <SafePhoto src={STUDIO_MEDIA_ASSETS.ecommerce_fashion.src} alt="Social post sample" className="w-full h-full object-cover" />
          </div>
          <div className="rounded-md overflow-hidden bg-[#111816] text-white p-2 flex flex-col justify-end">
            <span className="text-[9px] font-semibold leading-tight">Weekly Tips</span>
          </div>
          <div className="rounded-md overflow-hidden bg-white border border-[#e2e8e4]">
            <SafePhoto src={STUDIO_MEDIA_ASSETS.seasonal_promo.src} alt="Brand visual sample" className="w-full h-full object-cover" />
          </div>
        </div>
      </div>
    );
  }

  // 5. Service Feature Cards
  if (template.visualVariant === 'service_features') {
    return (
      <div className={`${heightClass} w-full bg-[#f8faf9] relative overflow-hidden p-3.5 flex flex-col justify-between`}>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[#0b5d44]">{meta.eyebrow || 'Proposal'}</span>
          <span className="text-[9.5px] text-[#607068]">{meta.metricsLabel || 'Included scope'}</span>
        </div>
        <div>
          <div className="text-sm font-semibold text-[#111816] leading-snug truncate">{headline}</div>
          <div className="grid grid-cols-2 gap-2 mt-2.5">
            {(meta.metrics || [
              { label: 'Delivery', value: 'Structured' },
              { label: 'Support', value: 'Direct chat' },
            ]).slice(0, 2).map((item) => (
              <div key={item.label} className="bg-white border border-[#e2e8e4] rounded-lg px-2.5 py-2">
                <div className="text-[9.5px] text-[#6c7c74]">{item.label}</div>
                <div className="text-[11px] font-semibold text-[#111816] truncate mt-0.5">{item.value}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="text-[10px] text-[#4e5d56] flex items-center gap-1">
          <Check className="w-3 h-3 text-[#16a34a]" />
          Ready to customize for each lead
        </div>
      </div>
    );
  }

  // 6. Agency / Minimal Introduction Cover
  if (template.visualVariant === 'agency_intro') {
    return (
      <div className={`${heightClass} w-full bg-[#111816] text-white p-4 flex flex-col justify-between`}>
        <div className="text-[10px] font-medium text-[#86efac]">{meta.eyebrow || 'Welcome'}</div>
        <div className="space-y-1.5">
          <div className="text-base font-semibold tracking-tight leading-snug line-clamp-2">
            {headline}
          </div>
          <div className="text-[11px] text-white/70 line-clamp-2">
            {template.description}
          </div>
        </div>
        <div className="flex items-center justify-between text-[10px] text-white/60 border-t border-white/10 pt-2">
          <span>{vars.business_name || 'Your Business'}</span>
          <MessageSquare className="w-3.5 h-3.5 text-[#86efac]" />
        </div>
      </div>
    );
  }

  // 7. Promotional / Flash / Seasonal / VIP / Price Drop Banners
  if (
    template.visualVariant === 'flash_sale' ||
    template.visualVariant === 'seasonal_banner' ||
    template.visualVariant === 'vip_offer' ||
    template.visualVariant === 'price_drop'
  ) {
    const isVip = template.visualVariant === 'vip_offer';
    return (
      <div className={`${heightClass} w-full relative overflow-hidden bg-[#111816]`}>
        <SafePhoto
          src={imgSrc || STUDIO_MEDIA_ASSETS.seasonal_promo.src}
          alt={imgAlt}
          className="w-full h-full object-cover opacity-85"
        />
        <div
          className={`absolute inset-0 ${
            isVip
              ? 'bg-gradient-to-t from-[#0b2e22]/90 via-[#0b2e22]/50 to-transparent'
              : 'bg-gradient-to-t from-black/80 via-black/35 to-transparent'
          }`}
        />
        <div className="absolute inset-0 p-3.5 flex flex-col justify-between text-white">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-medium text-white/90">{meta.eyebrow}</span>
            {badgeText && (
              <span className="px-2 py-0.5 rounded bg-[#16a34a] text-[10px] font-semibold text-white">
                {badgeText}
              </span>
            )}
          </div>
          <div>
            <div className="text-base font-semibold tracking-tight leading-tight flex items-center gap-1.5">
              {template.visualVariant === 'price_drop' && (
                <TrendingDown className="w-4 h-4 text-[#86efac] shrink-0" />
              )}
              <span className="truncate">{headline}</span>
            </div>
            <div className="flex items-center gap-2 mt-1 text-[11px] text-white/85 font-mono tabular-nums">
              {meta.priceOriginal && (
                <span className="line-through text-white/60">{meta.priceOriginal}</span>
              )}
              {meta.priceSale && <span className="font-semibold text-[#86efac]">{priceSale}</span>}
              {!meta.priceSale && vars.coupon_code && (
                <span>Code: {vars.coupon_code}</span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 8. Product Showcase / Restock / Limited Stock / Reorder
  if (
    template.visualVariant === 'product_hero' ||
    template.visualVariant === 'limited_stock' ||
    template.visualVariant === 'back_in_stock' ||
    template.visualVariant === 'reorder_card'
  ) {
    return (
      <div className={`${heightClass} w-full relative overflow-hidden bg-[#eef2ef]`}>
        <SafePhoto
          src={imgSrc || STUDIO_MEDIA_ASSETS.electronics_product.src}
          alt={imgAlt}
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-3 text-white flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] text-[#86efac] font-medium flex items-center gap-1">
              {template.visualVariant === 'reorder_card' ? (
                <RefreshCw className="w-3 h-3" />
              ) : (
                <ShoppingBag className="w-3 h-3" />
              )}
              {meta.eyebrow || 'Product'}
            </div>
            <div className="text-xs font-semibold truncate">{headline}</div>
          </div>
          <span className="text-xs font-mono font-semibold text-white shrink-0 tabular-nums">
            {priceSale}
          </span>
        </div>
      </div>
    );
  }

  // 9. Multi-Product Gallery & Bundle Pair
  if (template.visualVariant === 'multi_product' || template.visualVariant === 'bundle_pair') {
    return (
      <div className={`${heightClass} w-full bg-[#f5f7f6] p-3 flex flex-col justify-between`}>
        <div className="flex items-center justify-between text-[10px] text-[#4e5d56] font-medium">
          <span>{meta.eyebrow || 'Curated Picks'}</span>
          {badgeText && <span className="text-[#0b5d44] font-semibold">{badgeText}</span>}
        </div>
        <div className="grid grid-cols-2 gap-2 flex-1 mt-2">
          <div className="rounded-lg bg-white border border-[#e2e8e4] overflow-hidden flex flex-col">
            <div className="h-[74px] overflow-hidden">
              <SafePhoto src={STUDIO_MEDIA_ASSETS.ecommerce_fashion.src} alt="Curated fashion item" className="w-full h-full object-cover" />
            </div>
            <div className="px-2 py-1 text-[9.5px] font-medium text-[#111816] truncate">
              Linen Essentials
            </div>
          </div>
          <div className="rounded-lg bg-white border border-[#e2e8e4] overflow-hidden flex flex-col">
            <div className="h-[74px] overflow-hidden">
              <SafePhoto src={STUDIO_MEDIA_ASSETS.electronics_product.src} alt="Companion accessory" className="w-full h-full object-cover" />
            </div>
            <div className="px-2 py-1 text-[9.5px] font-medium text-[#111816] truncate">
              Audio & Watch
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 10. Order Receipt / COD Verification / Preparing / Payments / Refunds
  if (
    template.visualVariant === 'order_receipt' ||
    template.visualVariant === 'cod_verify' ||
    template.visualVariant === 'order_preparing' ||
    template.visualVariant === 'payment_received' ||
    template.visualVariant === 'payment_recovery' ||
    template.visualVariant === 'refund_initiated' ||
    template.visualVariant === 'refund_completed' ||
    template.visualVariant === 'order_cancelled'
  ) {
    const isWarning =
      template.visualVariant === 'payment_recovery' ||
      template.visualVariant === 'cod_verify';
    const isNeutral = template.visualVariant === 'order_cancelled';
    return (
      <div className={`${heightClass} w-full bg-[#f8faf9] p-3.5 flex flex-col justify-between`}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#111816]">
            {isNeutral ? (
              <XCircle className="w-3.5 h-3.5 text-slate-500" />
            ) : isWarning ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            ) : template.visualVariant.startsWith('payment') ||
              template.visualVariant.startsWith('refund') ? (
              <CreditCard className="w-3.5 h-3.5 text-[#16a34a]" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16a34a]" />
            )}
            {meta.eyebrow || 'Order Status'}
          </span>
          <span className="text-[10px] font-mono text-[#607068]">{vars.order_id || 'ORD-48291'}</span>
        </div>

        <div className="flex items-center gap-3 bg-white border border-[#e2e8e4] rounded-xl p-2.5">
          {imgSrc ? (
            <SafePhoto
              src={imgSrc}
              alt={imgAlt}
              className="w-12 h-12 rounded-lg object-cover shrink-0 border border-[#e2e8e4]"
            />
          ) : (
            <div className="w-12 h-12 rounded-lg bg-[#eefaf2] flex items-center justify-center shrink-0">
              <Package className="w-5 h-5 text-[#16a34a]" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[#111816] truncate">{headline}</div>
            <div className="text-[10.5px] text-[#607068] truncate font-mono tabular-nums mt-0.5">
              {subline || `${vars.product_name || 'Item'} · ${vars.total_amount || '$124.50'}`}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-[10px] text-[#4e5d56] pt-1 border-t border-[#e2e8e4]">
          <span>
            {template.visualVariant === 'cod_verify'
              ? 'Buttons: Confirm / Cancel'
              : vars.payment_status || 'Updated'}
          </span>
          <span className="font-mono tabular-nums text-[#111816] font-medium">
            {template.visualVariant.startsWith('refund')
              ? vars.refund_amount || '$42.00'
              : vars.total_amount || '$124.50'}
          </span>
        </div>
      </div>
    );
  }

  // 11. Shipping & Delivery Timeline
  if (
    template.visualVariant === 'shipping_transit' ||
    template.visualVariant === 'out_for_delivery' ||
    template.visualVariant === 'delivered_card' ||
    template.visualVariant === 'delivery_failed'
  ) {
    const activeStep =
      template.visualVariant === 'delivered_card'
        ? 4
        : template.visualVariant === 'out_for_delivery'
          ? 3
          : template.visualVariant === 'delivery_failed'
            ? 3
            : 2;
    const isFailed = template.visualVariant === 'delivery_failed';
    const steps = ['Packed', 'Shipped', 'Out', 'Delivered'];
    return (
      <div className={`${heightClass} w-full bg-[#f8faf9] p-3.5 flex flex-col justify-between`}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#111816]">
            <Truck className={`w-3.5 h-3.5 ${isFailed ? 'text-amber-600' : 'text-[#16a34a]'}`} />
            {meta.eyebrow || 'Tracking'}
          </span>
          <span className="text-[10px] font-mono text-[#607068]">
            {vars.tracking_number || 'TRK-90284'}
          </span>
        </div>

        <div className="space-y-2">
          <div className="grid grid-cols-4 gap-1 items-center">
            {steps.map((step, idx) => {
              const stepNum = idx + 1;
              const done = stepNum <= activeStep;
              return (
                <div key={step} className="space-y-1">
                  <div
                    className={`h-1.5 rounded-full ${
                      done ? (isFailed && stepNum === 3 ? 'bg-amber-500' : 'bg-[#16a34a]') : 'bg-[#dce4df]'
                    }`}
                  />
                  <div className={`text-[9.5px] ${done ? 'text-[#111816] font-medium' : 'text-[#6c7c74]'}`}>
                    {step}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="text-[11px] text-[#4e5d56] truncate">
            {subline || `ETA: ${vars.delivery_date || 'Dec 31, 2026'}`}
          </div>
        </div>

        <div className="flex items-center gap-2 text-[10px] text-[#607068] border-t border-[#e2e8e4] pt-1.5">
          {imgSrc && (
            <SafePhoto src={imgSrc} alt={imgAlt} className="w-6 h-6 rounded object-cover shrink-0" />
          )}
          <span className="truncate font-medium text-[#111816]">{headline}</span>
        </div>
      </div>
    );
  }

  // 12. Abandoned Cart & Cart Recovery Coupon
  if (template.visualVariant === 'abandoned_cart' || template.visualVariant === 'cart_coupon') {
    return (
      <div className={`${heightClass} w-full bg-[#f8faf9] p-3.5 flex flex-col justify-between`}>
        <div className="flex items-center justify-between text-[11px] font-semibold text-[#111816]">
          <span className="inline-flex items-center gap-1.5">
            <ShoppingCart className="w-3.5 h-3.5 text-[#16a34a]" />
            {meta.eyebrow || 'Saved Cart'}
          </span>
          {badgeText && (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#0b5d44]">
              <Tag className="w-3 h-3" />
              {badgeText}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 bg-white border border-[#e2e8e4] rounded-xl p-2.5">
          <SafePhoto
            src={imgSrc || STUDIO_MEDIA_ASSETS.ecommerce_fashion.src}
            alt={imgAlt}
            className="w-14 h-14 rounded-lg object-cover shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[#111816] truncate">{headline}</div>
            <div className="text-[10.5px] text-[#607068] font-mono tabular-nums mt-0.5">
              {subline || vars.product_price || '$68.00'}
            </div>
            <div className="text-[10px] font-medium text-[#16a34a] mt-1">
              Complete Your Order →
            </div>
          </div>
        </div>
        <div className="text-[10px] text-[#6c7c74]">Ready to recover abandoned checkouts</div>
      </div>
    );
  }

  // 13. Customer Engagement — Reviews & Loyalty
  if (template.visualVariant === 'review_stars' || template.visualVariant === 'loyalty_rewards') {
    const isStars = template.visualVariant === 'review_stars';
    return (
      <div className={`${heightClass} w-full bg-[#f1faf4] p-4 flex flex-col justify-between`}>
        <div className="flex items-center justify-between text-[11px] font-semibold text-[#0b5d44]">
          <span>{meta.eyebrow || (isStars ? 'Feedback' : 'Rewards')}</span>
          {!isStars && <Award className="w-4 h-4 text-[#16a34a]" />}
        </div>
        <div className="space-y-1.5">
          {isStars ? (
            <div className="flex items-center gap-1 text-amber-500">
              {[0, 1, 2, 3, 4].map((i) => (
                <Star key={i} className="w-4 h-4 fill-amber-400 text-amber-500" />
              ))}
            </div>
          ) : (
            <div className="text-lg font-semibold font-mono text-[#0b5d44]">
              {badgeText || vars.discount || 'Thank You'}
            </div>
          )}
          <div className="text-sm font-semibold text-[#111816] truncate">{headline}</div>
          {subline && <div className="text-[11px] text-[#4e5d56] truncate">{subline}</div>}
        </div>
        <div className="text-[10px] text-[#4e5d56] border-t border-[#cde8d6] pt-1.5">
          {vars.business_name || 'Your Business'}
        </div>
      </div>
    );
  }

  // 14. Modern Minimalist WhatsApp Bubble
  const snippet = template.variants.en?.body || '';
  return (
    <div className={`${heightClass} w-full bg-[#efeae2] p-3.5 flex flex-col justify-end`}>
      <div className="bg-white rounded-xl rounded-tl-xs px-3 py-2.5 shadow-xs border border-black/5 max-w-[92%]">
        <p className="text-[11.5px] text-[#111b21] line-clamp-4 leading-relaxed">
          {interpolateStudioVariables(snippet, vars)}
        </p>
        <div className="text-[9.5px] text-[#667781] text-right mt-1 font-mono">10:24</div>
      </div>
    </div>
  );
}
