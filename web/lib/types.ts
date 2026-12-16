export const COW_STATUSES = ['lactating', 'dry', 'pregnant', 'heifer', 'calf', 'sold', 'deceased', 'inactive'] as const;
export type CowStatus = (typeof COW_STATUSES)[number];

export type Cow = {
  id: string; farm_id: string; cow_code: string; name: string | null; breed: string | null;
  ear_tag: string | null; status: CowStatus; date_of_birth: string | null; lactation_no: number; notes: string | null;
};
