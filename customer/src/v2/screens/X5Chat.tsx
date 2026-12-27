import { isV2Connected } from '../connected';
import LiveX5Chat from '../live/LiveX5Chat';
import { Header, Note, Screen } from '../ui';

/** The Contact page's chat (owner, 27 Dec 2026): the assistant first, then a person of the team. The sample build has nobody to answer. */
export default function X5Chat() {
  if (isV2Connected()) return <LiveX5Chat />;
  return (
    <Screen testID="x5-chat-sample" header={<Header back title="Chat with Laboura" />}>
      <Note tone="info">Our team answers here.</Note>
    </Screen>
  );
}
