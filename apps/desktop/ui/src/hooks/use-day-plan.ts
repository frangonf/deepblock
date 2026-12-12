import { todayString } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';

import { getPlan } from '@/lib/api';

export function useDayPlan(date?: string) {
  return useQuery({
    queryKey: ['plan', date ?? todayString()],
    queryFn: ({ signal }) => getPlan(date, signal),
  });
}
