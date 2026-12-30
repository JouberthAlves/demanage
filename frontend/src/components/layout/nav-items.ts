import {
  BadgeDollarSign,
  CalendarDays,
  Landmark,
  LayoutDashboard,
  type LucideIcon,
  PiggyBank,
  Plug,
  Receipt,
  TrendingUp,
  UserRound,
} from 'lucide-react';

export type AppNavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
};

const profile = { to: '/perfil', label: 'Perfil', icon: UserRound };
const dashboard = {
  to: '/',
  label: 'Dashboard',
  icon: LayoutDashboard,
  end: true,
};
const calendar = { to: '/calendario', label: 'Calendário', icon: CalendarDays };
const expenses = { to: '/despesas', label: 'Despesas', icon: Receipt };
const income = { to: '/entradas', label: 'Entradas', icon: TrendingUp };
const piggy = { to: '/cofrinho', label: 'Cofrinho', icon: PiggyBank };
const currencies = { to: '/moedas', label: 'Moedas', icon: BadgeDollarSign };
const patrimony = { to: '/patrimonio', label: 'Patrimônio', icon: Landmark };
const integrations = { to: '/integracoes', label: 'Integrações', icon: Plug };

/** Desktop sidebar. */
export const APP_NAV_ITEMS: AppNavItem[] = [
  profile,
  dashboard,
  calendar,
  expenses,
  income,
  piggy,
  currencies,
  patrimony,
];

/** Phone bar, on each side of the "+" button. */
export const BOTTOM_NAV_START: AppNavItem[] = [
  { ...dashboard, label: 'Início' },
  calendar,
];
export const BOTTOM_NAV_END: AppNavItem[] = [expenses];

/** Phone pages behind "Mais". */
export const MORE_NAV_ITEMS: AppNavItem[] = [
  income,
  piggy,
  currencies,
  patrimony,
  profile,
  integrations,
];
