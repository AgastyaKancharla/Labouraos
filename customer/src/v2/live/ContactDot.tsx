import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { fonts } from '@/theme';
import { Text } from '../words';

/** The red number on the Contact tab: answers of our team that were not read yet. Nothing while it is not known. */
export function ContactDot() {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const unread = useQuery({ queryKey: queryKeys.chatUnread, queryFn: () => api.chatUnread(), enabled: config.data?.chat === true, staleTime: 30_000, refetchInterval: 60_000, retry: false });
  if (!unread.data) return null;
  return (
    <View style={styles.dot} testID="contact-dot">
      <Text style={styles.words}>{unread.data > 9 ? '9+' : unread.data}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { position: 'absolute', top: -3, right: 2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#D8343B' },
  words: { fontFamily: fonts.body700, fontSize: 11, color: '#FFFFFF' },
});
