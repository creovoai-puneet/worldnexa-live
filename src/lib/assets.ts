export const ASSETS = {
  heroGlobalTrade: '/src/assets/images/hero_global_trade_1798202968766.jpg',
  productCncTurbine: '/src/assets/images/product_cnc_turbine_1798202966658.jpg',
  productSolarModule: '/src/assets/images/product_solar_module_1798202966802.jpg',
  productLabSensor: '/src/assets/images/product_lab_sensor_1798202967436.jpg',
  serviceGlobalAdvisory: '/src/assets/images/service_global_advisory_1798202969151.jpg',
  partnershipCargoHub: '/src/assets/images/partnership_cargo_hub_1798202970055.jpg',
} as const;

export const IMAGE_KEY_OPTIONS = [
  { key: 'cnc', label: 'CNC Precision Hardware', src: ASSETS.productCncTurbine },
  { key: 'solar', label: 'Solar & Renewable Energy', src: ASSETS.productSolarModule },
  { key: 'lab', label: 'Diagnostic & Lab Systems', src: ASSETS.productLabSensor },
  { key: 'advisory', label: 'Corporate & Advisory Services', src: ASSETS.serviceGlobalAdvisory },
  { key: 'cargo', label: 'Global Logistics & Trade', src: ASSETS.partnershipCargoHub },
  { key: 'skyline', label: 'International Enterprise', src: ASSETS.heroGlobalTrade },
] as const;

export function resolveImageSrc(imageKey?: string): string {
  if (!imageKey) return ASSETS.heroGlobalTrade;
  if (imageKey.startsWith('/src/assets/images/') || imageKey.startsWith('https://')) {
    return imageKey;
  }
  const found = IMAGE_KEY_OPTIONS.find((item) => item.key === imageKey);
  return found ? found.src : ASSETS.heroGlobalTrade;
}
