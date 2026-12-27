import { Pressable, StyleSheet } from 'react-native';
import { Pic } from '../pictures';
import { C, Col, Txt } from '../ui';

/** One area: a small picture of a place, its name, and the PIN code under it. */
export function AreaTile({ name, under, on = false, onPress, testID }: { name: string; under: string; on?: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.tile, on ? styles.tileOn : null]} testID={testID}>
      <Pic name="place" size={32} />
      <Col style={{ flex: 1 }}>
        <Txt v="small" w={600} size={14}>{name}</Txt>
        <Txt v="cap" muted>{under}</Txt>
      </Col>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 16, borderWidth: 2, borderColor: '#E3E9F5', backgroundColor: C.white },
  tileOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
});
