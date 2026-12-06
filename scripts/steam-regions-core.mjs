// Russian-region availability of a Steam game from IStoreBrowseService/GetItems answers.
// The RU answer says whether the store page is closed for the country and whether the game is sold there;
// the US answer tells «not sold in Russia» apart from «not sold anywhere yet».
export const regionDataRequest = {include_basic_info: true, include_all_purchase_options: true};

const purchasable = item => Boolean(item?.best_purchase_option);

/** Returns {access, purchase, price} with access/purchase in available|unavailable|unknown|not_applicable, or null. */
export function russianRegionObservation(ruItem, usItem, appId) {
  if (!ruItem || Number(ruItem.appid) !== Number(appId)) return null;
  if (ruItem.unvailable_for_country_restriction === true || ruItem.visible === false) {
    return {access: "unavailable", purchase: "unavailable", price: null};
  }
  if (ruItem.success !== 1) return null;
  const free = ruItem.is_free === true;
  const purchase = free ? "not_applicable"
    : purchasable(ruItem) ? "available"
    : usItem && Number(usItem.appid) === Number(appId) && purchasable(usItem) ? "unavailable"
    : "unknown";
  return {access: "available", purchase, price: ruItem.best_purchase_option?.formatted_final_price ?? null};
}
