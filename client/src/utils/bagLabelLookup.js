export const normalizeBagLabel=value=>String(value||'').trim().toUpperCase().replace(/^BAG_/,'BAG-');

export function isStandardBagLabel(value){
  const code=normalizeBagLabel(value);
  return code.length<=160 && /^BAG-[A-Z]?\d{4,}$/.test(code) && /[1-9]/.test(code);
}

export function matchingBagLabels(bags,value){
  const code=normalizeBagLabel(value);
  return bags.filter(b=>normalizeBagLabel(b.bagId)===code);
}
