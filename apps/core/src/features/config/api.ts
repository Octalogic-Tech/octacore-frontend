import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { coreApi, unwrap } from '@/lib/core-api';
import { configSchema, type ConfigFormValues } from './schema';

export const configKey = ['config'] as const;

export function useConfig() {
  return useQuery({
    queryKey: configKey,
    queryFn: async () =>
      unwrap((await coreApi.get('/config')).data, configSchema),
  });
}

/** Sends every value in the form; the service changes the ones sent. Its answer is the row as saved. */
export function useUpdateConfig() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (values: ConfigFormValues) =>
      unwrap((await coreApi.patch('/config', values)).data, configSchema),
    onSuccess: (saved) => client.setQueryData(configKey, saved),
  });
}
