import { allocateDiscountMinor } from './storePromotionPricing.js';
// Pure shared validation/pricing. No browser-supplied price or membership claim
// is accepted by the server callers of these functions.
export const promotionCodeError = (message) => {
  throw new Error(`Promotion code: ${message}`);
};
export const normalizePromotionCode = (value) =>
  typeof value === "string" ? value.trim().toUpperCase() : "";
export const malaysiaPromotionDay = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
export const validatePromotionCodeConfig = (config) => {
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(config?.code || ""))
    return "Use a code of 3–32 letters, numbers, underscores or hyphens.";
  if (
    typeof config.active !== "boolean" ||
    typeof config.membersOnly !== "boolean"
  )
    return "Choose active and membership settings.";
  if (
    (config.version !== 2 || config.discountType !== "fixed") && (!Number.isInteger(config.percentageBps) ||
    config.percentageBps < 1 ||
    config.percentageBps > 10000)
  )
    return "Percentage must be between 0.01 and 100.";
  if (
    !Number.isSafeInteger(config.capMinor) ||
    config.capMinor < 1 ||
    config.capMinor > 10000000
  )
    return "Enter a maximum discount between RM0.01 and RM100,000.";
  if (
    !Number.isInteger(config.dailyLimit) ||
    config.dailyLimit < 1 ||
    config.dailyLimit > 100
  )
    return "Daily member limit must be between 1 and 100.";
  if (
    config.totalLimit !== null &&
    (!Number.isSafeInteger(config.totalLimit) || config.totalLimit < 1)
  )
    return "Enter a positive total redemption limit or leave it blank.";
  if (
    !Number.isFinite(Date.parse(config.startsAt)) ||
    (config.endsAt !== null &&
      (!Number.isFinite(Date.parse(config.endsAt)) ||
        Date.parse(config.endsAt) <= Date.parse(config.startsAt)))
  )
    return "Choose valid start and expiry dates.";
  return config.version === 2 ? validateV2(config) : "";
};
export const assertPromotionCodeEligible = ({
  config,
  memberUid,
  now = new Date(),
  currency = "MYR",
}) => {
  if (
    !config ||
    validatePromotionCodeConfig(config) ||
    !config.active || config.deletedAt ||
    Date.parse(config.startsAt) > now.getTime() ||
    (config.endsAt && now.getTime() >= Date.parse(config.endsAt))
  )
    promotionCodeError(
      "This code is invalid, disabled or outside its validity dates.",
    );
  if (currency !== "MYR")
    promotionCodeError("This code is available for MYR Stores only.");
  if (config.membersOnly && !memberUid)
    promotionCodeError(
      "Sign in with a registered member account to use this code. Guest and anonymous checkout are not eligible.",
    );
};
const priceLegacyPromotionCode = ({
  items,
  pricing,
  config,
  memberUid,
  now,
  currency,
  groupOrder = false,
}) => {
  assertPromotionCodeEligible({ config, memberUid, now, currency });
  if (groupOrder) promotionCodeError("Codes cannot be used with Group Orders.");
  if (items.some((item) => item.weeklyPriceSnapshot?.discountAmount > 0))
    promotionCodeError(
      "This Weekly Full Set already has a Weekly Discount. The code cannot replace or stack with it (Option A). Remove the code to keep your Weekly Discount.",
    );
  if (
    items.some((item) => item.itemType === "set") ||
    pricing.discountTotal > 0
  )
    promotionCodeError(
      "This cart already contains a discounted item or Set. Codes cannot stack with other offers. Mixed-cart code eligibility is not supported; remove the code to keep existing offers.",
    );
  const lineMinor = items.map((item) => Math.round(item.lineTotal * 100));
  if (
    !lineMinor.length ||
    lineMinor.some((value) => !Number.isSafeInteger(value) || value < 0)
  )
    promotionCodeError("Review your cart prices.");
  const subtotal = lineMinor.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal < 1)
    promotionCodeError("Your eligible product subtotal must be positive.");
  const percentageMinor = Number(
    (BigInt(subtotal) * BigInt(config.percentageBps) + 5000n) / 10000n,
  );
  const discountMinor = Math.min(subtotal, config.capMinor, percentageMinor);
  if (discountMinor < 1)
    promotionCodeError("The eligible subtotal is too small for this code.");
  // Largest remainder allocation preserves exact cents for daily delivery pricing.
  const allocated = allocateDiscountMinor(lineMinor, discountMinor);
  const snapshot = {
    version: 1,
    codeId: config.id,
    code: config.code,
    percentageBps: config.percentageBps,
    percentage: config.percentageBps / 100,
    capMinor: config.capMinor,
    membersOnly: config.membersOnly,
    dailyLimit: config.dailyLimit,
    totalLimit: config.totalLimit,
    businessDate: malaysiaPromotionDay(now),
    resetTimeZone: "Asia/Kuala_Lumpur",
    conflictPolicy: "A",
    eligibleSubtotalMinor: subtotal,
    uncappedDiscountMinor: percentageMinor,
    discountMinor,
    capApplied: percentageMinor > config.capMinor,
    finalMerchandiseMinor: subtotal - discountMinor,
    currency: "MYR",
    configRevision: config.revision || 1,
    startsAt: config.startsAt,
    endsAt: config.endsAt,
  };
  return {
    ...pricing,
    discountTotal: discountMinor / 100,
    discountedMerchandiseTotal: (subtotal - discountMinor) / 100,
    promotionCodeSnapshot: snapshot,
    promotionSnapshot: {
      version: 1,
      appliedPromotions: [],
      lineAdjustments: allocated.map((row) => ({
        productId: items[row.index].productId,
        productName: items[row.index].productName,
        quantity: items[row.index].quantity,
        originalLineTotal: lineMinor[row.index] / 100,
        discountAmount: row.amount / 100,
        finalLineTotal: (lineMinor[row.index] - row.amount) / 100,
      })),
    },
  };
};

const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day+'T12:00:00Z')) && new Date(day+'T12:00:00Z').toISOString().slice(0,10) === day;
const validateV2 = c => {
  if (!['fixed','percentage'].includes(c.discountType)) return 'Choose percentage or fixed amount.';
  if (c.discountType === 'fixed' && (!Number.isSafeInteger(c.fixedMinor) || c.fixedMinor < 1 || c.fixedMinor > 10000000)) return 'Enter a positive fixed discount in cents.';
  if (!Number.isSafeInteger(c.minimumSubtotalMinor) || c.minimumSubtotalMinor < 0 || c.minimumSubtotalMinor > 100000000 || !Number.isInteger(c.minimumQuantity) || c.minimumQuantity < 1 || c.minimumQuantity > 10000) return 'Enter valid eligible spend and quantity minimums.';
  for (const key of ['productIds','categories','requiredDates']) {
    if (!Array.isArray(c[key]) || c[key].length > (key === 'requiredDates' ? 31 : 100) || new Set(c[key]).size !== c[key].length || c[key].some(v=>typeof v !== 'string' || !v.trim() || v.length>150)) return 'Choose valid unique products, categories and dates.';
  }
  if (c.requiredDates.some(d=>!validDay(d))) return 'Choose valid required fulfilment dates.';
  if (['repeatPerBundle','allowAutomaticStacking','excludeAddOns'].some(k=>typeof c[k] !== 'boolean')) return 'Choose bundle, add-on and stacking settings.';
  return '';
};
// Called only with server-built purchased items, canonical allocations and catalogue.
// Allocation identifies the discounted meals without duplicating financial lines.
const priceV2 = ({items,pricing,config:c,memberUid,now,currency,groupOrder=false,fulfilments,products=[],sets=[],weeklyPlanSnapshot}) => {
  assertPromotionCodeEligible({config:c,memberUid,now,currency});
  if (groupOrder) promotionCodeError('Codes cannot be used with Group Orders.');
  if (items.some(i=>i.weeklyPriceSnapshot?.discountAmount>0)) promotionCodeError('This cart has a Weekly Discount. Remove the code to keep it.');
  if ((pricing.manualDiscountTotal || 0)>0) promotionCodeError('Remove the manual discount before applying a code.');
  if (pricing.discountTotal>0 && !c.allowAutomaticStacking) promotionCodeError('This code cannot stack with automatic promotions.');
  const lines=items.map(i=>Math.round(i.lineTotal*100));
  if (!lines.length || lines.some(n=>!Number.isSafeInteger(n)||n<0)) promotionCodeError('Review your cart prices.');
  const remaining=lines.map((n,index)=>Math.round((pricing.promotionSnapshot?.lineAdjustments?.[index]?.finalLineTotal ?? n/100)*100));
  if(remaining.some((n,i)=>!Number.isSafeInteger(n)||n<0||n>lines[i])) promotionCodeError('Review the saved promotional pricing.');
  const drinkIds=new Set(sets.flatMap(s=>(s.groups||[]).flatMap(g=>/drink/i.test(g.name)?(g.options||[]).map(o=>o.productId):[])));
  const rows=[];
  const add=(itemIndex,quantity,date,componentDay)=>{
    const item=items[itemIndex];if(!item||item.itemType==='set')return;
    const meal=componentDay?(item.weeklyPlanSnapshot || (itemIndex===0?weeklyPlanSnapshot:null))?.meals?.find(m=>m.day===componentDay):null;
    if(componentDay&&!meal)promotionCodeError('Review the saved daily meal snapshot.');
    const productId=meal?.productId||item.productId;
    const product=products.find(p=>p.id===productId);
    if(c.productIds.length&&!c.productIds.includes(productId))return;
    if(c.categories.length&&!c.categories.includes(product?.category ?? (drinkIds.has(productId)?'Drinks':'Main')))return;
    if(c.requiredDates.length&&!c.requiredDates.includes(date))return;
    const unit=Math.round((c.excludeAddOns?(meal?.price ?? item.basePrice):(meal?.price ?? item.unitPrice ?? item.basePrice))*100);
    if(!Number.isSafeInteger(unit)||unit<0||!Number.isInteger(quantity)||quantity<1)promotionCodeError('Review eligible meal quantities and base prices.');
    rows.push({itemIndex,quantity,date,unit});
  };
  if(fulfilments?.length){for(const day of fulfilments)for(const a of day.allocations||[])add(a.itemIndex,a.quantity,day.date,a.componentDay);}
  else items.forEach((item,index)=>add(index,item.quantity,item.healthyLunchSnapshot?.date||item.serviceDate||''));
  // Repeated allocations are valid only for separate weekly components; never
  // let a duplicate ordinary allocation multiply eligibility or its discount.
  for(let i=0;i<items.length;i++)if(!items[i].weeklyPlanSnapshot && rows.filter(r=>r.itemIndex===i).reduce((n,r)=>n+r.quantity,0)>items[i].quantity)promotionCodeError('Review duplicate fulfilment allocations.');
  const quantity=rows.reduce((n,r)=>n+r.quantity,0),subtotal=rows.reduce((n,r)=>n+r.unit*r.quantity,0);
  if(!Number.isSafeInteger(subtotal)||quantity<c.minimumQuantity||subtotal<c.minimumSubtotalMinor)promotionCodeError('The eligible meals do not meet this code’s minimum spend or quantity.');
  let bundles=c.repeatPerBundle?Math.floor(quantity/Math.max(c.minimumQuantity,c.requiredDates.length||1)):1;
  if(c.requiredDates.length)bundles=Math.min(bundles,...c.requiredDates.map(d=>rows.filter(r=>r.date===d).reduce((n,r)=>n+r.quantity,0)));
  const select=count=>{
    if(!c.requiredDates.length)return c.repeatPerBundle?take(rows,count*c.minimumQuantity):rows;
    return c.requiredDates.flatMap(d=>take(rows.filter(r=>r.date===d),count));
  };
  const take=(entries,count)=>{const selected=[];for(const row of [...entries].sort((a,b)=>b.unit-a.unit||a.itemIndex-b.itemIndex)){const q=Math.min(row.quantity,count);if(q)selected.push({...row,quantity:q});count-=q;if(!count)break;}return selected;};
  let selected=select(bundles),eligible=selected.reduce((n,r)=>n+r.unit*r.quantity,0);
  while(bundles>0 && eligible<c.minimumSubtotalMinor*(c.repeatPerBundle?bundles:1)){bundles--;selected=select(bundles);eligible=selected.reduce((n,r)=>n+r.unit*r.quantity,0);}
  if(bundles<1||eligible<1)promotionCodeError('Choose a complete eligible bundle with a meal on every required date.');
  const weights=lines.map(()=>0);for(const row of selected)weights[row.itemIndex]+=row.unit*row.quantity;
  for(let i=0;i<weights.length;i++)weights[i]=Math.min(weights[i],remaining[i]);
  const available=weights.reduce((a,b)=>a+b,0);
  const raw=c.discountType==='fixed'?c.fixedMinor*bundles:Number((BigInt(available)*BigInt(c.percentageBps)+5000n)/10000n);
  if(!Number.isSafeInteger(raw))promotionCodeError('Discount amount is unsafe.');
  const discount=Math.min(available,c.capMinor,raw);
  if(discount<1)promotionCodeError('The eligible subtotal is too small for this code.');
  const allocated=allocateDiscountMinor(weights,discount),original=lines.reduce((a,b)=>a+b,0),prior=remaining.reduce((a,b)=>a+b,0);
  return {...pricing,discountTotal:(original-prior+discount)/100,discountedMerchandiseTotal:(prior-discount)/100,
    promotionCodeSnapshot:{version:2,codeId:c.id,code:c.code,discountType:c.discountType,fixedMinor:c.fixedMinor||0,percentageBps:c.percentageBps,percentage:c.percentageBps/100,capMinor:c.capMinor,membersOnly:c.membersOnly,dailyLimit:c.dailyLimit,totalLimit:c.totalLimit,businessDate:malaysiaPromotionDay(now),resetTimeZone:'Asia/Kuala_Lumpur',conflictPolicy:'configured',merchandiseSubtotalMinor:original,eligibleSubtotalMinor:available,eligibleQuantity:selected.reduce((n,r)=>n+r.quantity,0),bundleCount:bundles,requiredDates:[...c.requiredDates],uncappedDiscountMinor:raw,discountMinor:discount,capApplied:raw>c.capMinor,finalMerchandiseMinor:prior-discount,currency:'MYR',configRevision:c.revision||1,startsAt:c.startsAt,endsAt:c.endsAt},
    promotionSnapshot:{...pricing.promotionSnapshot,version:1,appliedPromotions:pricing.promotionSnapshot?.appliedPromotions||[],lineAdjustments:allocated.map(r=>({productId:items[r.index].productId,productName:items[r.index].productName,quantity:items[r.index].quantity,originalLineTotal:lines[r.index]/100,discountAmount:(lines[r.index]-remaining[r.index]+r.amount)/100,finalLineTotal:(remaining[r.index]-r.amount)/100}))}};
};
export const pricePromotionCode = args => args.config?.version === 2 ? priceV2(args) : priceLegacyPromotionCode(args);
