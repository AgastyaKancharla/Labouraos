import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import { usePermissions, type Permission } from '../../data/usePermissions';
import { useSupport } from '../../data/useSupport';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { HOME } from '../../state/session';
import { Ask, Card, Hero, Li, Lift, Note, Screen, Switch, Tile, Txt, Wrong, Btn, type IconName } from '../../ui';
import { Cap, cardSet, EDIT_OF, Loaded, useMessageUs, useWho } from './parts';

const iconOf = (id: string): IconName => (/call|record/.test(id) ? 'phone' : /promo|offer/.test(id) ? 'gift' : /id|aadhaar|verif/.test(id) && !/provid/.test(id) ? 'id' : /shar|profile/.test(id) ? 'users' : 'search');

/**
 * H15: what is really allowed now, from the server, each with a switch. Before one goes off the server's own words say
 * what stops. A business stops one through our team.
 */
export default function H15Permissions() {
  const { role, profileId } = useWho();
  const seeker = role === 'job_seeker';
  const permissions = usePermissions(seeker ? profileId : '', 'job_seeker');
  const message = useMessageUs();
  const { company, email } = useSupport();
  const [stop, setStop] = useState<Permission | null>(null);
  const [proving, setProving] = useState<{ id: string; given: boolean } | null>(null);
  const [stopped, setStopped] = useState(false);
  const change = (id: string, given: boolean) => {
    if (permissions.needsProof) return setProving({ id, given });
    void permissions.set.run(id, given).then((x) => x.ok && setStopped(!given));
  };
  const list = permissions.data ?? [];
  const write = company?.grievanceOfficer.email ?? email;
  return (
    <Screen>
      <Hero title="My permissions" back="J49-Settings" right={{ n: 'help', label: 'Message us', to: 'H04-Chat' }} />
      <Lift gap={14}>
        <Card kind="up" row gap={16} style={{ padding: 18 }}>
          <Tile n="shield" shape="round" size={60} />
          <View style={{ flex: 1 }}>
            <Txt v="h2">You are in control</Txt>
            <Txt v="small">{seeker && permissions.canChange ? 'Switch any one off. It stops at once.' : 'See what you agreed to.'}</Txt>
          </View>
        </Card>
        {seeker ? (
          <Loaded of={[permissions]}>
            {list.length ? (
              <Card kind="set" style={cardSet}>
                {list.map((p, i) => (
                  <Li
                    key={p.id}
                    icon={iconOf(p.id)}
                    title={p.title}
                    sub={p.what}
                    raw
                    right={permissions.canChange ? <Switch label={p.title} on={p.given} disabled={permissions.set.pending} onChange={(on) => (on ? change(p.id, true) : setStop(p))} testID={`perm-${p.id}`} /> : null}
                    last={i === list.length - 1}
                  />
                ))}
              </Card>
            ) : (
              <Note icon="info">To see or stop a permission, message us.</Note>
            )}
            {!list.length || !permissions.canChange ? <Btn label="Message us" kind="ghost" onPress={() => message('stop')} testID="h15-message" /> : null}
          </Loaded>
        ) : (
          <>
            <Note icon="info">To see or stop a permission, message us.</Note>
            <Btn label="Message us" kind="ghost" onPress={() => message('stop')} testID="h15-message" />
          </>
        )}
        {stopped ? <Note tone="warn">It is switched off. You can switch it on again any time.</Note> : null}
        {permissions.set.error ? <Wrong raw>{say(permissions.set.error)}</Wrong> : null}
        <Cap>My details</Cap>
        <Card kind="set" style={cardSet}>
          <Li icon="doc" title="What Laboura has about me" to="H08-Privacy" testID="h15-about" />
          <Li icon="download" title="Get a copy of my details" onPress={() => message('copy')} testID="h15-copy" />
          {role ? <Li icon="edit" title="Correct my details" to={EDIT_OF[role]} testID="h15-correct" /> : null}
          <Li icon="trash" tone="bad" title="Delete my account" to="H11-DeleteAccount" testID="h15-delete" />
          <Li icon="warn" tone="warn" title="Complain about my data" sub={write ? `${write} · Data Protection Board of India` : 'Data Protection Board of India'} rawSub={Boolean(write)} to="H05-Complaint" params={{ about: 'data' }} last testID="h15-complain" />
        </Card>
        {role ? <Btn label="Done" kind="ghost" to={HOME[role]} /> : null}
      </Lift>
      <Ask
        open={stop !== null}
        title="Switch this off?"
        sub={stop?.stop ?? 'You can switch it on again any time.'}
        yes="Switch off"
        no="Keep it on"
        red
        onNo={() => setStop(null)}
        onYes={() => {
          if (stop) change(stop.id, false);
          setStop(null);
        }}
      />
      <ConfirmYou
        open={proving !== null}
        onClose={() => setProving(null)}
        purpose="permissions"
        run={(proof) => permissions.set.run(proving?.id ?? '', proving?.given ?? false, proof)}
        onDone={() => {
          setStopped(proving?.given === false);
          setProving(null);
        }}
      />
    </Screen>
  );
}
