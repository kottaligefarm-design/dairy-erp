'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Lang = 'kn' | 'en';

// NOTE: Kannada strings should be reviewed by a native speaker before go-live.
const dict = {
  app_name: { kn: 'ಡೈರಿ ಫಾರ್ಮ್ ERP', en: 'Dairy Farm ERP' },
  dashboard: { kn: 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್', en: 'Dashboard' },
  cows: { kn: 'ಹಸುಗಳು', en: 'Cows' },
  calves: { kn: 'ಕರುಗಳು', en: 'Calves' },
  milk: { kn: 'ಹಾಲು', en: 'Milk' },
  feed: { kn: 'ಆಹಾರ', en: 'Feed' },
  inventory: { kn: 'ದಾಸ್ತಾನು', en: 'Inventory' },
  expenses: { kn: 'ಖರ್ಚುಗಳು', en: 'Expenses' },
  sales: { kn: 'ಹಾಲು ಮಾರಾಟ', en: 'Milk sales' },
  logout: { kn: 'ಲಾಗ್‌ಔಟ್', en: 'Log out' },
  login: { kn: 'ಲಾಗಿನ್', en: 'Log in' },
  email: { kn: 'ಇಮೇಲ್', en: 'Email' },
  password: { kn: 'ಪಾಸ್‌ವರ್ಡ್', en: 'Password' },
  loading: { kn: 'ಲೋಡ್ ಆಗುತ್ತಿದೆ…', en: 'Loading…' },
  save: { kn: 'ಉಳಿಸಿ', en: 'Save' },
  add: { kn: 'ಸೇರಿಸಿ', en: 'Add' },
  cancel: { kn: 'ರದ್ದುಮಾಡಿ', en: 'Cancel' },
  archive: { kn: 'ಆರ್ಕೈವ್', en: 'Archive' },
  date: { kn: 'ದಿನಾಂಕ', en: 'Date' },
  name: { kn: 'ಹೆಸರು', en: 'Name' },
  breed: { kn: 'ತಳಿ', en: 'Breed' },
  status: { kn: 'ಸ್ಥಿತಿ', en: 'Status' },
  code: { kn: 'ಕೋಡ್', en: 'ID' },
  ear_tag: { kn: 'ಕಿವಿ ಟ್ಯಾಗ್', en: 'Ear tag' },
  notes: { kn: 'ಟಿಪ್ಪಣಿ', en: 'Notes' },
  morning: { kn: 'ಬೆಳಿಗ್ಗೆ', en: 'Morning' },
  evening: { kn: 'ಸಂಜೆ', en: 'Evening' },
  extra: { kn: 'ಹೆಚ್ಚುವರಿ', en: 'Extra' },
  total: { kn: 'ಒಟ್ಟು', en: 'Total' },
  litres: { kn: 'ಲೀಟರ್', en: 'Litres' },
  amount: { kn: 'ಮೊತ್ತ', en: 'Amount' },
  revenue: { kn: 'ಆದಾಯ', en: 'Revenue' },
  profit: { kn: 'ಲಾಭ', en: 'Operating profit' },
  today: { kn: 'ಇಂದು', en: 'Today' },
  last7: { kn: 'ಕಳೆದ 7 ದಿನಗಳು', en: 'Last 7 days' },
  milk_today: { kn: 'ಇಂದಿನ ಹಾಲು', en: "Today's milk" },
  active_cows: { kn: 'ಒಟ್ಟು ಹಸುಗಳು', en: 'Active cows' },
  lactating_cows: { kn: 'ಹಾಲು ಕೊಡುವ ಹಸುಗಳು', en: 'Lactating cows' },
  avg_per_cow: { kn: 'ಹಸುವಿಗೆ ಸರಾಸರಿ', en: 'Average per cow' },
  todays_expenses: { kn: 'ಇಂದಿನ ಖರ್ಚು', en: "Today's expenses" },
  todays_revenue: { kn: 'ಇಂದಿನ ಆದಾಯ', en: "Today's revenue" },
  cost_per_litre: { kn: 'ಲೀಟರ್‌ಗೆ ವೆಚ್ಚ', en: 'Cost per litre' },
  milk_trend: { kn: 'ದಿನದ ಹಾಲು ಉತ್ಪಾದನೆ', en: 'Daily milk production' },
  rev_vs_exp: { kn: 'ಆದಾಯ vs ಖರ್ಚು', en: 'Revenue vs expenses' },
  alerts: { kn: 'ಎಚ್ಚರಿಕೆಗಳು', en: 'Alerts' },
  no_alerts: { kn: 'ಯಾವುದೇ ಎಚ್ಚರಿಕೆ ಇಲ್ಲ', en: 'No alerts' },
  low_stock: { kn: 'ದಾಸ್ತಾನು ಕಡಿಮೆ', en: 'Low stock' },
  suggested_order: { kn: 'ಸೂಚಿತ ಆರ್ಡರ್', en: 'Suggested order' },
  days_left: { kn: 'ಉಳಿದ ದಿನಗಳು', en: 'Days left' },
  feed_cost: { kn: 'ಆಹಾರ ವೆಚ್ಚ', en: 'Feed cost' },
  other_expenses: { kn: 'ಇತರ ಖರ್ಚು', en: 'Other expenses' },
  no_data: { kn: 'ಮಾಹಿತಿ ಇಲ್ಲ', en: 'No data' },
  // statuses
  st_lactating: { kn: 'ಹಾಲು ಕೊಡುವ', en: 'Lactating' },
  st_dry: { kn: 'ಹಾಲು ನಿಲ್ಲಿಸಿದ', en: 'Dry' },
  st_pregnant: { kn: 'ಗರ್ಭಿಣಿ', en: 'Pregnant' },
  st_heifer: { kn: 'ಹರೆಯದ ಹಸು', en: 'Heifer' },
  st_calf: { kn: 'ಕರು', en: 'Calf' },
  st_sold: { kn: 'ಮಾರಾಟವಾಗಿದೆ', en: 'Sold' },
  st_deceased: { kn: 'ಮೃತ', en: 'Deceased' },
  st_inactive: { kn: 'ನಿಷ್ಕ್ರಿಯ', en: 'Inactive' },
  // cows / calves
  add_cow: { kn: 'ಹಸು ಸೇರಿಸಿ', en: 'Add cow' },
  dob: { kn: 'ಹುಟ್ಟಿದ ದಿನಾಂಕ', en: 'Date of birth' },
  lactation_no: { kn: 'ಹಾಲುಣಿಸುವ ಅವಧಿ ಸಂಖ್ಯೆ', en: 'Lactation no.' },
  mother: { kn: 'ತಾಯಿ ಹಸು', en: 'Mother cow' },
  gender: { kn: 'ಲಿಂಗ', en: 'Gender' },
  female: { kn: 'ಹೆಣ್ಣು', en: 'Female' },
  male: { kn: 'ಗಂಡು', en: 'Male' },
  add_calf: { kn: 'ಕರು ಸೇರಿಸಿ', en: 'Add calf' },
  promote: { kn: 'ಹಸುಗಳ ಪಟ್ಟಿಗೆ ವರ್ಗಾಯಿಸಿ', en: 'Move to cow register' },
  history: { kn: 'ಇತಿಹಾಸ', en: 'History' },
  last30: { kn: 'ಕಳೆದ 30 ದಿನಗಳು', en: 'Last 30 days' },
  // milk
  milk_entry: { kn: 'ಹಾಲಿನ ದಾಖಲೆ', en: 'Milk entry' },
  save_all: { kn: 'ಎಲ್ಲವನ್ನೂ ಉಳಿಸಿ', en: 'Save all' },
  saved: { kn: 'ಉಳಿಸಲಾಗಿದೆ', en: 'Saved' },
  farm_total: { kn: 'ಫಾರ್ಮ್ ಒಟ್ಟು', en: 'Farm total' },
  buyer: { kn: 'ಖರೀದಿದಾರ', en: 'Buyer' },
  price_per_litre: { kn: 'ಲೀಟರ್ ಬೆಲೆ', en: 'Price per litre' },
  transport: { kn: 'ಸಾಗಣೆ ಶುಲ್ಕ', en: 'Transport charges' },
  deductions: { kn: 'ಇತರ ಕಡಿತಗಳು', en: 'Other deductions' },
  net_amount: { kn: 'ನಿವ್ವಳ ಮೊತ್ತ', en: 'Net amount' },
  payment_status: { kn: 'ಪಾವತಿ ಸ್ಥಿತಿ', en: 'Payment status' },
  pending: { kn: 'ಬಾಕಿ', en: 'Pending' },
  partial: { kn: 'ಭಾಗಶಃ', en: 'Partial' },
  paid: { kn: 'ಪಾವತಿಸಲಾಗಿದೆ', en: 'Paid' },
  add_sale: { kn: 'ಮಾರಾಟ ಸೇರಿಸಿ', en: 'Add sale' },
  produced: { kn: 'ಉತ್ಪಾದನೆ', en: 'Produced' },
  sold: { kn: 'ಮಾರಾಟ', en: 'Sold' },
  unaccounted: { kn: 'ಲೆಕ್ಕವಿಲ್ಲದ ಹಾಲು', en: 'Unaccounted milk' },
  // feed / inventory
  feed_entry: { kn: 'ಆಹಾರ ಬಳಕೆ ದಾಖಲೆ', en: 'Feed consumption' },
  feed_item: { kn: 'ಆಹಾರ ವಸ್ತು', en: 'Feed item' },
  quantity: { kn: 'ಪ್ರಮಾಣ', en: 'Quantity' },
  unit: { kn: 'ಘಟಕ', en: 'Unit' },
  cow_group: { kn: 'ಹಸುಗಳ ಗುಂಪು', en: 'Cow group' },
  cows_served: { kn: 'ಹಸುಗಳ ಸಂಖ್ಯೆ', en: 'Cows served' },
  group_all: { kn: 'ಎಲ್ಲಾ ಹಸುಗಳು', en: 'All cows' },
  current_stock: { kn: 'ಲಭ್ಯ ದಾಸ್ತಾನು', en: 'Current stock' },
  min_stock: { kn: 'ಕನಿಷ್ಠ ದಾಸ್ತಾನು', en: 'Minimum stock' },
  reorder_qty: { kn: 'ಮರು ಆರ್ಡರ್ ಪ್ರಮಾಣ', en: 'Reorder quantity' },
  add_item: { kn: 'ವಸ್ತು ಸೇರಿಸಿ', en: 'Add item' },
  kind: { kn: 'ವಿಧ', en: 'Type' },
  feed_category: { kn: 'ಆಹಾರ ವರ್ಗ', en: 'Feed category' },
  adjust_stock: { kn: 'ದಾಸ್ತಾನು ಹೊಂದಾಣಿಕೆ', en: 'Adjust stock' },
  opening_stock: { kn: 'ಆರಂಭಿಕ ದಾಸ್ತಾನು', en: 'Opening stock' },
  reason: { kn: 'ಕಾರಣ', en: 'Reason' },
  ledger: { kn: 'ದಾಸ್ತಾನು ವಹಿ', en: 'Stock ledger' },
  // expenses
  add_expense: { kn: 'ಖರ್ಚು ಸೇರಿಸಿ', en: 'Add expense' },
  category: { kn: 'ವರ್ಗ', en: 'Category' },
  description: { kn: 'ವಿವರ', en: 'Description' },
  paid_to: { kn: 'ಯಾರಿಗೆ ಪಾವತಿ', en: 'Paid to' },
  payment_mode: { kn: 'ಪಾವತಿ ವಿಧಾನ', en: 'Payment mode' },
  duplicate_warning: {
    kn: 'ಇದೇ ದಿನ, ವರ್ಗ ಮತ್ತು ಮೊತ್ತದ ಖರ್ಚು ಈಗಾಗಲೇ ಇದೆ. ಆದರೂ ಉಳಿಸಬೇಕೇ?',
    en: 'An expense with the same date, category and amount already exists. Save anyway?',
  },
  inventory_linked_note: {
    kn: 'ಈ ವರ್ಗವು ದಾಸ್ತಾನಿಗೆ ಸಂಬಂಧಿಸಿದ್ದು. ಬಳಕೆಯಾದಾಗ ಮಾತ್ರ ಲಾಭ-ನಷ್ಟದಲ್ಲಿ ಲೆಕ್ಕ ಬರುತ್ತದೆ.',
    en: 'Inventory-linked category: cost is counted in profit when the stock is consumed, not here.',
  },
  error: { kn: 'ದೋಷ', en: 'Error' },
} as const;

export type TKey = keyof typeof dict;

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (k: TKey) => string };
const LangContext = createContext<Ctx>({ lang: 'kn', setLang: () => {}, t: k => dict[k].en });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('kn');
  useEffect(() => {
    const saved = localStorage.getItem('lang');
    if (saved === 'kn' || saved === 'en') setLangState(saved);
  }, []);
  const setLang = (l: Lang) => { setLangState(l); localStorage.setItem('lang', l); };
  const t = (k: TKey) => dict[k][lang];
  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>;
}

export const useT = () => useContext(LangContext);
