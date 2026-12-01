/**
 * Field Sales → Catalogue (send the product catalogue PDF on WhatsApp). On unless the shop
 * turned it off in Settings → Sale → Field Sales catalogue (sale_settings.field_sales_catalogue).
 */
export function isFieldSalesCatalogueOn(saleSettings: Record<string, unknown> | null | undefined): boolean {
  return saleSettings?.field_sales_catalogue !== false;
}

/**
 * Field Sales → Product photos: salesmen take or pick product photos on the phone. Off unless
 * the shop turned it on in Settings → Sale (sale_settings.field_sales_photo_upload): a photo
 * replaces the one every app, catalogue and website shows.
 */
export function isFieldSalesPhotoUploadOn(saleSettings: Record<string, unknown> | null | undefined): boolean {
  return saleSettings?.field_sales_photo_upload === true;
}
