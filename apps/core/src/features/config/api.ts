import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { coreApi, unwrap } from '@/lib/core-api';
import { configSchema, toConfigBody, type ConfigFormValues } from './schema';

export const configKey = ['config'] as const;

export function useConfig() {
  return useQuery({
    queryKey: configKey,
    queryFn: async () =>
      unwrap((await coreApi.get('/config')).data, configSchema),
  });
}

/**
 * Sends only the values the person changed: the service changes just the ones sent, so a value someone else saved in
 * the meantime is never written back. Its answer is the row as saved.
 */
export function useUpdateConfig() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (values: Partial<ConfigFormValues>) =>
      unwrap(
        (await coreApi.patch('/config', toConfigBody(values))).data,
        configSchema
      ),
    onSuccess: (saved) => client.setQueryData(configKey, saved),
  });
}
