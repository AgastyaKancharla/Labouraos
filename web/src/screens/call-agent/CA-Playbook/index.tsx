import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { TextField } from '../../../components/fields';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';

interface Item {
  id: string;
  title: string;
  steps?: string[];
  answer?: string;
  never?: string[];
}
interface Section {
  id: string;
  title: string;
  intro?: string;
  items: Item[];
}
interface Question {
  id: string;
  question: string;
  options: string[];
  correct: number;
  why: string;
}
interface Playbook {
  sections: Section[];
  practice: Question[];
}

function matches(item: Item, q: string): boolean {
  if (!q) return true;
  const hay = [item.title, item.answer ?? '', ...(item.steps ?? []), ...(item.never ?? [])].join(' ').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => hay.includes(word));
}

/**
 * CA-Playbook (10 Dec 2026): what to say on each kind of call, answers to what people ask, what never to say, and a
 * practice quiz. Prices and days come from Settings (GET /playbook). The quiz is for practice: nothing is saved
 * and nobody is scored. It follows the call audit, so what is learned here is what is checked.
 */
export default function Playbook() {
  const [q, setQ] = useState('');
  const [practice, setPractice] = useState(false);
  const book = useQuery({ queryKey: ['playbook'], queryFn: () => api.get<Playbook>('/playbook') });
  return (
    <div className="lb-page">
      <TopBar eyebrow="Calls" title="Playbook" subtitle="What to say, what people ask, what never to say." showSearch={false} actions={<Button variant={practice ? 'secondary' : 'primary'} onClick={() => setPractice(!practice)}>{practice ? 'Back to the playbook' : 'Practice quiz'}</Button>} />
      {book.isPending && <Card>Loading…</Card>}
      {book.isError && <Card>The playbook did not load. Try again.</Card>}
      {book.data && practice && <Practice questions={book.data.practice} />}
      {book.data && !practice && (
        <>
          <Card>
            <TextField label="Search (for example: refund, screenshot, recorded)" value={q} onChange={setQ} />
          </Card>
          {book.data.sections.map((section) => {
            const items = section.items.filter((i) => matches(i, q));
            if (items.length === 0) return null;
            return (
              <Card key={section.id} title={section.title}>
                {section.intro && <p>{section.intro}</p>}
                {items.map((item) => (
                  <section key={item.id} aria-label={item.title}>
                    <h3>{item.title}</h3>
                    {item.answer && <p>{item.answer}</p>}
                    {item.steps && (
                      <ol>
                        {item.steps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                    )}
                    {item.never && (
                      <ul>
                        {item.never.map((s) => (
                          <li key={s}>
                            <b>Never:</b> {s}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
              </Card>
            );
          })}
        </>
      )}
    </div>
  );
}

function Practice({ questions }: { questions: Question[] }) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [right, setRight] = useState(0);
  const done = at >= questions.length;
  if (done) {
    return (
      <Card title="Practice finished">
        <p>
          You got {right} of {questions.length} right. {right === questions.length ? 'Well done.' : 'Read the playbook again for the ones you missed, then try once more.'}
        </p>
        <Button
          variant="primary"
          onClick={() => {
            setAt(0);
            setPicked(null);
            setRight(0);
          }}
        >
          Start again
        </Button>
      </Card>
    );
  }
  const question = questions[at]!;
  return (
    <Card title={`Question ${at + 1} of ${questions.length}`}>
      <p>{question.question}</p>
      <div style={{ display: 'grid', gap: 8 }}>
        {question.options.map((option, i) => (
          <Button
            key={option}
            variant={picked === null ? 'secondary' : i === question.correct ? 'success' : i === picked ? 'danger' : 'secondary'}
            disabled={picked !== null}
            onClick={() => {
              setPicked(i);
              if (i === question.correct) setRight((n) => n + 1);
            }}
          >
            {option}
          </Button>
        ))}
      </div>
      {picked !== null && (
        <>
          <p role="status">
            {picked === question.correct ? 'Right. ' : 'Not quite. '}
            {question.why}
          </p>
          <Button
            variant="primary"
            onClick={() => {
              setAt(at + 1);
              setPicked(null);
            }}
          >
            {at + 1 === questions.length ? 'See my result' : 'Next question'}
          </Button>
        </>
      )}
    </Card>
  );
}
