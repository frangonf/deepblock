import { todayString } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';

import { getPlan } from '@/lib/api';

export function useDayPlan(date?: string, { active = false, enabled = true } = {}) {
  const day = date ?? todayString();
  return useQuery({
    queryKey: active ? ['plan', day, 'active'] : ['plan', day],
    enabled,
    queryFn: ({ signal }) => getPlan(date, signal, active),
  });
}
