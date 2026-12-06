export const FREE_PLAN_KEY = 'free';
export const STARTER_PLAN_KEY = 'starter';
export const PROFESSIONAL_PLAN_KEY = 'professional';

export const ENTITLEMENTS = {
  ADVANCED_ANALYTICS: 'ADVANCED_ANALYTICS',
} as const;

export type Entitlement = (typeof ENTITLEMENTS)[keyof typeof ENTITLEMENTS];

export interface PlanDefinition {
  key: string;
  name: string;
  priceCents: number;
  currency: string;
  seatLimit: number | null;
  projectLimit: number | null;
  apiRequestLimit: number;
  entitlements: string[];
  sortOrder: number;
}

export const PLAN_DEFINITIONS: PlanDefinition[] = [
  {
    key: FREE_PLAN_KEY,
    name: 'Free',
    priceCents: 0,
    currency: 'INR',
    seatLimit: 3,
    projectLimit: 2,
    apiRequestLimit: 1_000,
    entitlements: [],
    sortOrder: 0,
  },
  {
    key: STARTER_PLAN_KEY,
    name: 'Starter',
    priceCents: 49_900,
    currency: 'INR',
    seatLimit: 10,
    projectLimit: 20,
    apiRequestLimit: 10_000,
    entitlements: [],
    sortOrder: 1,
  },
  {
    key: PROFESSIONAL_PLAN_KEY,
    name: 'Professional',
    priceCents: 99_900,
    currency: 'INR',
    seatLimit: 50,
    projectLimit: null,
    apiRequestLimit: 100_000,
    entitlements: [ENTITLEMENTS.ADVANCED_ANALYTICS],
    sortOrder: 2,
  },
];

export const PUBLIC_PLAN_KEYS = PLAN_DEFINITIONS.map((plan) => plan.key);
