import { ARTBOARDS, V2_PAGES } from '../artboards';
import { useNav } from '../nav';
import { useV2 } from '../store';
import { Btn, Card, Header, Li, List, Note, Screen, Txt } from '../ui';

/**
 * Sample build only: every screen of the design in one list, in the design's own order, so each one
 * can be opened and tried on a phone. Not part of the real app.
 */
export default function AllScreens() {
  const nav = useNav();
  const { reset } = useV2();
  return (
    <Screen header={<Header title="All screens" sub="Sample build · tap any screen to open it" />} testID="v2-all">
      <Note tone="warn">Sample data. Nothing here is sent, saved on a server or paid. The people, shops and amounts are made up.</Note>
      <Btn label="Start like a new person" onPress={() => { reset(); nav.go('S1Welcome'); }} testID="v2-all-start" />
      {V2_PAGES.map((page) => {
        const boards = ARTBOARDS.filter((b) => b.page === page.id);
        return (
          <Card key={page.id} variant="soft" gap={8}>
            <Txt v="h2">{page.name}</Txt>
            <List>
              {boards.map((b, i) => (
                <Li key={b.name} title={b.title} chevron last={i === boards.length - 1} onPress={() => nav.go(b.screen, b.params)} testID={`v2-all-${b.name}`} />
              ))}
            </List>
          </Card>
        );
      })}
    </Screen>
  );
}
