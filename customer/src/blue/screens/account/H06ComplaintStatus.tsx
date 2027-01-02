import { useEffect } from 'react';
import { replace } from '../../nav';
import { Waiting } from '../../ui';

/** H06: the server keeps no complaint numbers yet; what was sent and the answer are in the chat. */
export default function H06ComplaintStatus() {
  useEffect(() => replace('H04-Chat'), []);
  return <Waiting />;
}
